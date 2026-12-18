import { NextRequest, NextResponse } from "next/server";
import { promises as fsp } from "fs";
import { randomBytes } from "crypto";
import checkAuth from "@/common/utils/check-auth";
import { AVATARS_DIR, avatarPath, ensureDirs } from "@/common/lib/storage";

export const runtime = "nodejs";

const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Checks the real file signature, not just the declared type.
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

// Uploads a profile picture and returns its public URL (the profile form then saves it).
export async function POST(request: NextRequest) {
  const session = await checkAuth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const upload = form?.get("file");
  if (!(upload instanceof File)) return NextResponse.json({ error: "No file." }, { status: 400 });
  if (upload.size > MAX_AVATAR_BYTES) return NextResponse.json({ error: "Image must be 4MB or less." }, { status: 413 });

  const buf = Buffer.from(await upload.arrayBuffer());
  const ext = sniff(buf);
  if (!ext || TYPES[upload.type] !== ext) {
    return NextResponse.json({ error: "Only PNG, JPEG or WebP images are allowed." }, { status: 415 });
  }

  await ensureDirs();
  const userPrefix = session.user.id.replace(/[^A-Za-z0-9_-]/g, "");
  const name = `${userPrefix}-${randomBytes(6).toString("hex")}.${ext}`;
  await fsp.writeFile(avatarPath(name), buf);

  // Remove this user's previous pictures.
  for (const old of await fsp.readdir(AVATARS_DIR)) {
    if (old.startsWith(`${userPrefix}-`) && old !== name) await fsp.rm(avatarPath(old), { force: true });
  }

  const base = process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin;
  return NextResponse.json({ url: `${base}/api/avatar/${name}` });
}
