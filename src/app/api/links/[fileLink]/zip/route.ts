import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "fs";
import { Readable } from "stream";
import { eq } from "drizzle-orm";
import JSZip from "jszip";
import db from "@/common/lib/db";
import { file, file_share_link } from "@/drizzle/schema";
import { contentDisposition, currentSize, filePath } from "@/common/lib/storage";
import { isFileLinkExpired } from "@/common/utils/is-filelink-expired";
import { canAccessShare, clientIp, recordDownload } from "@/common/utils/share-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Streams every file of a share link as one ZIP (counts as a single download).
export async function GET(request: NextRequest, { params }: { params: Promise<{ fileLink: string }> }) {
  const { fileLink } = await params;
  const link = fileLink.toLowerCase();

  const share = await db.query.file_share_link.findFirst({ where: eq(file_share_link.file_share_link, link) });
  if (!share) return new NextResponse("Not found", { status: 404 });

  const files = await db.query.file.findMany({ where: eq(file.file_share_link_id, share.id) });
  if (files.length === 0) return new NextResponse("Not found", { status: 404 });

  const expired = await isFileLinkExpired(link).catch(() => true);
  if (expired) return new NextResponse("This link has expired.", { status: 410 });

  const first = files[0];
  const allowed = await canAccessShare(share.id, first.file_protection_type, first.authorized_emails);
  if (!allowed) return new NextResponse("Forbidden", { status: 403 });

  const zip = new JSZip();
  const used = new Set<string>();
  for (const f of files) {
    if ((await currentSize(filePath(f.uploadThingKey))) === null) continue;
    let name = f.name;
    for (let i = 1; used.has(name.toLowerCase()); i++) {
      const dot = f.name.lastIndexOf(".");
      name = dot > 0 ? `${f.name.slice(0, dot)} (${i})${f.name.slice(dot)}` : `${f.name} (${i})`;
    }
    used.add(name.toLowerCase());
    zip.file(name, createReadStream(filePath(f.uploadThingKey)), { binary: true });
  }

  await recordDownload(share.id, clientIp(request.headers), request.headers.get("user-agent") || "N/A");

  const nodeStream = zip.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "STORE" });
  return new NextResponse(Readable.toWeb(nodeStream as Readable) as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDisposition("attachment", `sendit-${link}.zip`),
      "Cache-Control": "private, no-store",
    },
  });
}
