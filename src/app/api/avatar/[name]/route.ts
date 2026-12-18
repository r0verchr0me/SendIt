import { NextRequest, NextResponse } from "next/server";
import { promises as fsp } from "fs";
import { avatarPath, isValidAvatarName } from "@/common/lib/storage";

export const runtime = "nodejs";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!isValidAvatarName(name)) return new NextResponse("Not found", { status: 404 });
  try {
    const buf = await fsp.readFile(avatarPath(name));
    return new NextResponse(buf, {
      headers: {
        "Content-Type": MIME[name.split(".").pop()!],
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
