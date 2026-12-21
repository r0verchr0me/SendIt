import { toNextJsHandler } from "better-auth/next-js";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/common/lib/auth";
import { signupAllowed } from "@/common/utils/signup-policy";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

export async function POST(request: NextRequest) {
  if (!signupAllowed() && request.nextUrl.pathname.includes("/sign-up")) {
    return NextResponse.json({ message: "Registrations are closed." }, { status: 403 });
  }
  return handler.POST(request);
}
