import { NextRequest, NextResponse } from 'next/server';
import { devLogger } from "@/common/utils/dev-logger";
import { promises as fsp } from 'fs';
import path from 'path';
import { deleteStoredFile, FILES_DIR, INCOMING_DIR, isValidKey } from '@/common/lib/storage';
import { file_share_link, file, FileExpirationType } from '@/drizzle/schema';
import db from '@/common/lib/db';
import { and, inArray, isNotNull, lte, sql, lt } from 'drizzle-orm';
import { file_access_token, otp_password } from '@/drizzle/schema';
import { expiredRetentionDays } from '@/common/utils/retention';



const DAY = 24 * 60 * 60 * 1000;

// Removes abandoned uploads, files no longer referenced by the database
// (e.g. deleted accounts), and expired access tokens / OTPs.
async function sweepStorage() {
  const result = { abandonedUploadsDeleted: 0, orphanFilesDeleted: 0 };
  const now = Date.now();

  for (const name of await fsp.readdir(INCOMING_DIR).catch(() => [] as string[])) {
    const p = path.join(INCOMING_DIR, name);
    const st = await fsp.stat(p).catch(() => null);
    if (st && now - st.mtimeMs > DAY) {
      await fsp.rm(p, { force: true });
      result.abandonedUploadsDeleted++;
    }
  }

  const onDisk = (await fsp.readdir(FILES_DIR).catch(() => [] as string[])).filter(isValidKey);
  if (onDisk.length > 0) {
    const known = new Set(
      (await db.select({ key: file.uploadThingKey }).from(file)).map((r) => r.key)
    );
    for (const key of onDisk) {
      if (known.has(key)) continue;
      const st = await fsp.stat(path.join(FILES_DIR, key)).catch(() => null);
      if (st && now - st.mtimeMs > 60 * 60 * 1000) {
        await deleteStoredFile(key);
        result.orphanFilesDeleted++;
      }
    }
  }

  await db.delete(file_access_token).where(lt(file_access_token.expires_at, new Date()));
  await db.delete(otp_password).where(lt(otp_password.expires_at, new Date()));
  return result;
}


export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    devLogger.warn("Unauthorized access attempt to cron job cleanup.");
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const now = new Date();
  const retentionDays = expiredRetentionDays();
  const stats = {
    retentionDays,
    newlyExpired: 0,
    shareLinksPurged: 0,
    storedFilesDeleted: 0,
    abandonedUploadsDeleted: 0,
    orphanFilesDeleted: 0,
    errors: 0,
  };

  try {
    // 1. Mark expired links (kept, not deleted, until the retention period is over).
    //    Time-based links expire at created_at + N hours.
    const timeMarked = await db.execute(sql`
      UPDATE ${file_share_link} AS l
      SET expired_at = f.created_at + INTERVAL '1 hour' * f.expiration_value
      FROM (
        SELECT DISTINCT ON (file_share_link_id) file_share_link_id, created_at, expiration_value
        FROM ${file}
        WHERE file_expiration_type = ${FileExpirationType.TIME}
        ORDER BY file_share_link_id
      ) AS f
      WHERE f.file_share_link_id = l.id
        AND l.expired_at IS NULL
        AND f.created_at + INTERVAL '1 hour' * f.expiration_value <= ${now}
    `);

    //    Download-based links expire once their download limit is reached.
    const downloadMarked = await db.execute(sql`
      UPDATE ${file_share_link} AS l
      SET expired_at = ${now}
      FROM (
        SELECT DISTINCT ON (file_share_link_id) file_share_link_id, file_expiration_type, expiration_value
        FROM ${file}
        WHERE file_expiration_type IN (${FileExpirationType.DOWNLOAD_LIMIT}, ${FileExpirationType.ONE_TIME_DOWNLOAD})
        ORDER BY file_share_link_id
      ) AS f
      WHERE f.file_share_link_id = l.id
        AND l.expired_at IS NULL
        AND (SELECT COALESCE(SUM(t.download_count), 0) FROM file_download_tracking t WHERE t.file_share_link_id = l.id)
            >= CASE WHEN f.file_expiration_type = ${FileExpirationType.ONE_TIME_DOWNLOAD} THEN 1 ELSE f.expiration_value END
    `);
    stats.newlyExpired = (timeMarked.rowCount ?? 0) + (downloadMarked.rowCount ?? 0);

    // 2. Purge links that have been expired for longer than the retention period.
    const cutoff = new Date(now.getTime() - retentionDays * DAY);
    const toPurge = await db
      .select({ id: file_share_link.id })
      .from(file_share_link)
      .where(and(isNotNull(file_share_link.expired_at), lte(file_share_link.expired_at, cutoff)));

    if (toPurge.length > 0) {
      const ids = toPurge.map((r) => r.id);
      const keys = await db.select({ key: file.uploadThingKey }).from(file).where(inArray(file.file_share_link_id, ids));
      for (const { key } of keys) {
        try {
          await deleteStoredFile(key);
          stats.storedFilesDeleted++;
        } catch (error) {
          stats.errors++;
          devLogger.error(`Error deleting stored file ${key}:`, error);
        }
      }
      // Cascades to file, file_download_tracking, tokens and OTPs.
      const res = await db.delete(file_share_link).where(inArray(file_share_link.id, ids));
      stats.shareLinksPurged = res.rowCount ?? 0;
    }

    // 3. Abandoned uploads, orphan files, stale tokens.
    Object.assign(stats, await sweepStorage());

    devLogger.info("Cleanup completed:", stats);
    return NextResponse.json({ message: "Cleanup completed", ...stats });
  } catch (error) {
    stats.errors++;
    console.error("Cleanup failed:", error);
    return NextResponse.json({ message: "Cleanup failed", ...stats }, { status: 500 });
  }
}
