import { NextRequest, NextResponse } from "next/server";
import { createWriteStream } from "fs";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import checkAuth from "@/common/utils/check-auth";
import { currentSize, isValidKey, MAX_CHUNK_BYTES, partPath, readMeta } from "@/common/lib/storage";

export const runtime = "nodejs";

// Appends one chunk to an upload. ?offset= must equal the bytes already received,
// so chunks are written strictly in order and a file can never exceed its declared size.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isValidKey(key)) return NextResponse.json({ error: "Invalid key." }, { status: 400 });

  const meta = await readMeta(key);
  if (!meta) return NextResponse.json({ error: "Upload not found." }, { status: 404 });

  const session = await checkAuth();
  if ((session?.user?.id ?? null) !== meta.owner) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const offset = Number(request.nextUrl.searchParams.get("offset"));
  const have = await currentSize(partPath(key));
  if (have === null) return NextResponse.json({ error: "Upload already finished." }, { status: 409 });
  if (!Number.isSafeInteger(offset) || offset !== have) {
    return NextResponse.json({ error: "Wrong offset.", offset: have }, { status: 409 });
  }
  if (!request.body) return NextResponse.json({ error: "Empty chunk." }, { status: 400 });

  const limit = Math.min(MAX_CHUNK_BYTES, meta.size - have);
  let received = 0;
  const guard = new Transform({
    transform(chunk, _enc, cb) {
      received += chunk.length;
      if (received > limit) cb(new Error("CHUNK_TOO_LARGE"));
      else cb(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(request.body as import("stream/web").ReadableStream),
      guard,
      createWriteStream(partPath(key), { flags: "a" }),
    );
  } catch (error) {
    // Roll the file back to the last good offset so the client can retry this chunk.
    const { truncate } = await import("fs/promises");
    await truncate(partPath(key), have).catch(() => {});
    const tooLarge = error instanceof Error && error.message === "CHUNK_TOO_LARGE";
    return NextResponse.json({ error: tooLarge ? "Chunk too large." : "Upload failed." }, { status: tooLarge ? 413 : 500 });
  }

  return NextResponse.json({ received: have + received, size: meta.size });
}
