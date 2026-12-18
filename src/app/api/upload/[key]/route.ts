import { NextRequest, NextResponse } from "next/server";
import { createWriteStream } from "fs";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { truncate } from "fs/promises";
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
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    return NextResponse.json({ error: "Chunk too large." }, { status: 413 });
  }

  // Bytes beyond the limit are drained and discarded rather than aborting the
  // stream (aborting a request body mid-way trips an uncaught error in Next).
  let received = 0;
  let tooLarge = false;
  const guard = new Transform({
    transform(chunk, _enc, cb) {
      if (tooLarge) return cb();
      if (received + chunk.length > limit) {
        tooLarge = true;
        return cb();
      }
      received += chunk.length;
      cb(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(request.body as import("stream/web").ReadableStream),
      guard,
      createWriteStream(partPath(key), { flags: "a" }),
    );
  } catch {
    tooLarge = false;
    await truncate(partPath(key), have).catch(() => {});
    return NextResponse.json({ error: "Upload failed." }, { status: 500 });
  }

  if (tooLarge) {
    // Roll the file back to the last good offset so the client can retry.
    await truncate(partPath(key), have).catch(() => {});
    return NextResponse.json({ error: "Chunk too large." }, { status: 413 });
  }

  return NextResponse.json({ received: have + received, size: meta.size });
}
