import { redirect } from "next/navigation";
import { eq, inArray, sql } from "drizzle-orm";
import db from "@/common/lib/db";
import checkAuth from "@/common/utils/check-auth";
import { file, file_download_tracking, file_share_link, FileExpirationType } from "@/drizzle/schema";
import { expiredRetentionDays } from "@/common/utils/retention";
import MyFilesList, { type ShareSummary } from "./components/my-files-list";

export const dynamic = "force-dynamic";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;


export default async function MyFilesPage() {
  const session = await checkAuth();
  if (!session) redirect("/login");

  const rows = await db
    .select({
      file,
      linkSlug: file_share_link.file_share_link,
      expiredAt: file_share_link.expired_at,
    })
    .from(file)
    .innerJoin(file_share_link, eq(file.file_share_link_id, file_share_link.id))
    .where(eq(file.user_id, session.user.id))
    .orderBy(sql`${file.created_at} DESC`, file.name);

  const linkIds = [...new Set(rows.map((r) => r.file.file_share_link_id))];
  const counts = linkIds.length === 0 ? [] : await db
    .select({
      id: file_download_tracking.file_share_link_id,
      downloads: sql<number>`COALESCE(SUM(${file_download_tracking.download_count}), 0)::int`,
      visits: sql<number>`COALESCE(SUM(${file_download_tracking.visit_count}), 0)::int`,
    })
    .from(file_download_tracking)
    .where(inArray(file_download_tracking.file_share_link_id, linkIds))
    .groupBy(file_download_tracking.file_share_link_id);
  const countById = new Map(counts.map((c) => [c.id, c]));

  const now = Date.now();
  const retentionDays = expiredRetentionDays();
  const shares = new Map<string, ShareSummary>();

  for (const { file: f, linkSlug, expiredAt } of rows) {
    let share = shares.get(f.file_share_link_id);
    if (!share) {
      const downloads = countById.get(f.file_share_link_id)?.downloads ?? 0;
      const visits = countById.get(f.file_share_link_id)?.visits ?? 0;
      const createdAt = new Date(f.created_at).getTime();

      let expiresAt: number | null = null;
      let downloadLimit: number | null = null;
      let expired: boolean;
      if (f.file_expiration_type === FileExpirationType.TIME) {
        expiresAt = createdAt + f.expiration_value * HOUR;
        expired = now >= expiresAt;
      } else {
        downloadLimit = f.file_expiration_type === FileExpirationType.ONE_TIME_DOWNLOAD ? 1 : f.expiration_value;
        expired = downloads >= downloadLimit;
      }

      // When it expired: recorded by the cleanup job, otherwise estimated.
      const expiredAtMs = !expired ? null
        : expiredAt ? new Date(expiredAt).getTime()
        : expiresAt ?? now;

      share = {
        id: f.file_share_link_id,
        slug: linkSlug,
        createdAt,
        expirationType: f.file_expiration_type,
        protection: f.file_protection_type,
        expiresAt,
        downloadLimit,
        downloads,
        visits,
        expired,
        purgeAt: expiredAtMs === null ? null : expiredAtMs + retentionDays * DAY,
        files: [],
      };
      shares.set(f.file_share_link_id, share);
    }
    share.files.push({ name: f.name, size: Number(f.size) || 0, url: f.uploadThingUrl });
  }

  const list = [...shares.values()];
  const totalBytes = list.reduce((sum, s) => sum + s.files.reduce((a, f) => a + f.size, 0), 0);

  return (
    <div id="my-files" className="flex flex-col items-center w-full mt-28 px-4 mb-16">
      <h1 className="sm:text-5xl text-3xl font-black italic">My Files</h1>
      <MyFilesList
        shares={list}
        now={now}
        totalBytes={totalBytes}
        retentionDays={retentionDays}
        siteUrl={process.env.NEXT_PUBLIC_SITE_URL ?? ""}
      />
    </div>
  );
}
