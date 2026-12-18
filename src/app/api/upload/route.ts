import { NextRequest, NextResponse } from "next/server";
import checkAuth from "@/common/utils/check-auth";
import { createUpload, MAX_TOTAL_BYTES } from "@/common/lib/storage";
import { uploadRequiresLogin } from "@/common/utils/upload-policy";

export const runtime = "nodejs";

// Starts an upload: returns a server-generated key the client then sends chunks to.
export async function POST(request: NextRequest) {
  const session = await checkAuth();
  if (uploadRequiresLogin() && !session) {
    return NextResponse.json({ error: "Please sign in to upload files." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name : "";
  const size = Number(body?.size);

  if (!name || !Number.isSafeInteger(size) || size <= 0) {
    return NextResponse.json({ error: "Invalid file." }, { status: 400 });
  }
  if (size > MAX_TOTAL_BYTES) {
    return NextResponse.json({ error: "File too large." }, { status: 413 });
  }

  const key = await createUpload(session?.user?.id ?? null, name, size);
  return NextResponse.json({ key });
}
