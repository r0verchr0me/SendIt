import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "fs";
import { Readable } from "stream";
import { eq } from "drizzle-orm";
import db from "@/common/lib/db";
import { file } from "@/drizzle/schema";
import { contentDisposition, currentSize, filePath, isInlineSafe, isValidKey, mimeFor } from "@/common/lib/storage";
import { isFileLinkExpired } from "@/common/utils/is-filelink-expired";
import { canAccessShare, clientIp, recordDownload } from "@/common/utils/share-access";
import checkAuth from "@/common/utils/check-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Parses a single "bytes=a-b" range. Returns null when absent/unsupported, "invalid" when unsatisfiable. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number, end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

// Serves one shared file after checking expiry and protection.
// The owner bypasses both checks (see below).
// ?inline=1 is the in-browser preview (images, videos, audio, PDF only) and does not count as a download.
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isValidKey(key)) return new NextResponse("Not found", { status: 404 });

  const record = await db.query.file.findFirst({ where: eq(file.uploadThingKey, key) });
  if (!record) return new NextResponse("Not found", { status: 404 });

  // The uploader can always open their own files (also after the link expired,
  // until the retention purge) and their downloads are not counted.
  const session = record.user_id ? await checkAuth().catch(() => null) : null;
  const isOwner = !!session && session.user.id === record.user_id;

  if (!isOwner) {
    const expired = await isFileLinkExpired(record.file_link).catch(() => true);
    if (expired) return new NextResponse("This link has expired.", { status: 410 });

    const allowed = await canAccessShare(record.file_share_link_id, record.file_protection_type, record.authorized_emails);
    if (!allowed) return new NextResponse("Forbidden", { status: 403 });
  }

  const size = await currentSize(filePath(key));
  if (size === null) return new NextResponse("File missing", { status: 404 });

  const mime = mimeFor(record.name);
  const inline = request.nextUrl.searchParams.get("inline") === "1" && isInlineSafe(mime);

  const headers: Record<string, string> = {
    "Content-Type": inline ? mime : "application/octet-stream",
    "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", record.name),
    "X-Content-Type-Options": "nosniff",
    // Browsers refuse to render PDFs in a sandboxed document, so PDFs only get frame-ancestors.
    "Content-Security-Policy": inline && mime === "application/pdf"
      ? "frame-ancestors 'self'"
      : "default-src 'none'; sandbox; frame-ancestors 'self'",
    "Cache-Control": "private, no-store",
  };

  if (!inline) {
    if (!isOwner) await recordDownload(record.file_share_link_id, clientIp(request.headers), request.headers.get("user-agent") || "N/A");
    headers["Content-Length"] = String(size);
    const stream = Readable.toWeb(createReadStream(filePath(key))) as ReadableStream;
    return new NextResponse(stream, { headers });
  }

  // Preview: support byte ranges so videos can seek (Safari requires it).
  headers["Accept-Ranges"] = "bytes";
  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  if (range) {
    headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    headers["Content-Length"] = String(range.end - range.start + 1);
    const stream = Readable.toWeb(createReadStream(filePath(key), { start: range.start, end: range.end })) as ReadableStream;
    return new NextResponse(stream, { status: 206, headers });
  }
  headers["Content-Length"] = String(size);
  const stream = Readable.toWeb(createReadStream(filePath(key))) as ReadableStream;
  return new NextResponse(stream, { headers });
}
