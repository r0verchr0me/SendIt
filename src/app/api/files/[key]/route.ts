import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "fs";
import { Readable } from "stream";
import { eq } from "drizzle-orm";
import db from "@/common/lib/db";
import { file } from "@/drizzle/schema";
import { contentDisposition, currentSize, filePath, isInlineSafe, isValidKey, mimeFor } from "@/common/lib/storage";
import { isFileLinkExpired } from "@/common/utils/is-filelink-expired";
import { canAccessShare, clientIp, recordDownload } from "@/common/utils/share-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Serves one shared file after checking expiry and protection.
// ?inline=1 is for thumbnails (images/videos only) and does not count as a download.
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isValidKey(key)) return new NextResponse("Not found", { status: 404 });

  const record = await db.query.file.findFirst({ where: eq(file.uploadThingKey, key) });
  if (!record) return new NextResponse("Not found", { status: 404 });

  const expired = await isFileLinkExpired(record.file_link).catch(() => true);
  if (expired) return new NextResponse("This link has expired.", { status: 410 });

  const allowed = await canAccessShare(record.file_share_link_id, record.file_protection_type, record.authorized_emails);
  if (!allowed) return new NextResponse("Forbidden", { status: 403 });

  const size = await currentSize(filePath(key));
  if (size === null) return new NextResponse("File missing", { status: 404 });

  const mime = mimeFor(record.name);
  const inline = request.nextUrl.searchParams.get("inline") === "1" && isInlineSafe(mime);

  if (!inline) {
    await recordDownload(record.file_share_link_id, clientIp(request.headers), request.headers.get("user-agent") || "N/A");
  }

  const stream = Readable.toWeb(createReadStream(filePath(key))) as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      "Content-Type": inline ? mime : "application/octet-stream",
      "Content-Length": String(size),
      "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", record.name),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
