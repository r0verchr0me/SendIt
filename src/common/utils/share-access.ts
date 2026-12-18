import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { scryptSync, randomBytes, timingSafeEqual } from "crypto";
import db from "@/common/lib/db";
import { file_access_token, file_download_tracking, FileProtectionType } from "@/drizzle/schema";
import { getFileAccessCookie } from "./cookie-utils";
import checkAuth from "./check-auth";

/**
 * Decides whether the current request may read the files of a share link.
 *  - public   : anyone
 *  - email    : signed-in user whose email is in authorized_emails
 *  - password : valid file-access cookie for THIS share link (set after the password check)
 *  - otp      : valid file-access cookie for THIS share link (set after the OTP check)
 */
export async function canAccessShare(
  shareLinkId: string,
  protectionType: string,
  authorizedEmails: string[] | null,
): Promise<boolean> {
  if (protectionType === FileProtectionType.PUBLIC) return true;

  if (protectionType === FileProtectionType.EMAIL) {
    const session = await checkAuth();
    const email = session?.user?.email?.toLowerCase();
    if (!email) return false;
    return (authorizedEmails ?? []).some((e) => e?.toLowerCase() === email);
  }

  const cookie = await getFileAccessCookie();
  if (!cookie?.value) return false;

  const token = await db.query.file_access_token.findFirst({
    where: and(
      eq(file_access_token.token, cookie.value),
      eq(file_access_token.file_share_link_id, shareLinkId),
      gt(file_access_token.expires_at, new Date()),
    ),
    columns: { id: true },
  });
  return !!token;
}

/** Counts one download of a share link for the given client IP. */
export async function recordDownload(shareLinkId: string, ipAddress: string, userAgent: string) {
  await db.insert(file_download_tracking).values({
    file_share_link_id: shareLinkId,
    download_count: 1,
    visit_count: 0,
    ip_address: ipAddress,
    user_agent: userAgent,
    created_at: new Date(),
    updated_at: new Date(),
  }).onConflictDoUpdate({
    target: [file_download_tracking.file_share_link_id, file_download_tracking.ip_address],
    set: {
      download_count: sql`${file_download_tracking.download_count} + 1`,
      updated_at: new Date(),
    },
  });
}

export function clientIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "N/A";
}

/* File passwords are stored as scrypt hashes ("scrypt$<salt>$<hash>"). */
export function hashFilePassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyFilePassword(password: string, stored: string) {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}
