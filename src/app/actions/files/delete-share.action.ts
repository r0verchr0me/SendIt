"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import db from "@/common/lib/db";
import { deleteStoredFile } from "@/common/lib/storage";
import checkAuth from "@/common/utils/check-auth";
import { file, file_share_link } from "@/drizzle/schema";

/** Deletes one of the signed-in user's share links: its files on disk and its database rows. */
export default async function deleteShareAction(shareLinkId: string): Promise<{ ok: boolean; error?: string }> {
  const session = await checkAuth();
  if (!session) return { ok: false, error: "Not signed in." };
  if (!/^[0-9a-f-]{36}$/i.test(shareLinkId)) return { ok: false, error: "Invalid link." };

  const files = await db
    .select({ key: file.uploadThingKey, userId: file.user_id })
    .from(file)
    .where(eq(file.file_share_link_id, shareLinkId));

  if (files.length === 0 || files.some((f) => f.userId !== session.user.id)) {
    return { ok: false, error: "Link not found." };
  }

  for (const f of files) await deleteStoredFile(f.key);
  await db.delete(file_share_link).where(and(eq(file_share_link.id, shareLinkId)));

  revalidatePath("/my-files");
  return { ok: true };
}
