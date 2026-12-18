import { NextRequest, NextResponse } from 'next/server';
import { devLogger } from "@/common/utils/dev-logger";
import { promises as fsp } from 'fs';
import path from 'path';
import { deleteStoredFile, FILES_DIR, INCOMING_DIR, isValidKey } from '@/common/lib/storage';
import {
  file_download_tracking,
  FileExpirationType,
  file_share_link,
  file,
} from '@/drizzle/schema';
import db from '@/common/lib/db';
import { inArray, sql, eq, lt } from 'drizzle-orm';
import { file_access_token, otp_password } from '@/drizzle/schema';

const BATCH_SIZE = 500;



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
  devLogger.info("Starting cron job for expired file cleanup...");

  const authHeader = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    devLogger.warn("Unauthorized access attempt to cron job cleanup.");
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const now = new Date();
  const stats = {
    timeExpired: 0,
    downloadLimitExpired: 0,
    oneTimeDownloadExpired: 0,
    databaseRowsDeleted: 0,
    uploadthingFilesDeleted: 0,
    errors: 0,
  };


  try {
    const timeExpiredFiles = await db
      .select({
        id: file.id,
        fileShareLinkId: file.file_share_link_id,
        uploadThingKey: file.uploadThingKey,
        expirationType: file.file_expiration_type,
      })
      .from(file)
      .where(
        sql`${file.file_expiration_type} = ${FileExpirationType.TIME}
            AND ${file.created_at} + INTERVAL '1 hour' * ${file.expiration_value} <= ${now}`
      );


    const downloadExpiredFiles = await db
      .select({
        id: file.id,
        fileShareLinkId: file.file_share_link_id,
        uploadThingKey: file.uploadThingKey,
        expirationType: file.file_expiration_type,
        expirationValue: file.expiration_value,
      })
      .from(file)
      .where(
        sql`${file.file_expiration_type} IN (${FileExpirationType.DOWNLOAD_LIMIT}, ${FileExpirationType.ONE_TIME_DOWNLOAD})`
      );

    const downloadBasedExpired = [];

    for (const fileRecord of downloadExpiredFiles) {
      const downloadTracking = await db
        .select({
          totalDownloads: sql<number>`COALESCE(SUM(${file_download_tracking.download_count}), 0)`.as('total_downloads'),
        })
        .from(file_download_tracking)
        .where(eq(file_download_tracking.file_share_link_id, fileRecord.fileShareLinkId));

      const totalDownloads = downloadTracking[0]?.totalDownloads || 0;

      const isExpired =
        (fileRecord.expirationType === FileExpirationType.ONE_TIME_DOWNLOAD && totalDownloads > 0) ||
        (fileRecord.expirationType === FileExpirationType.DOWNLOAD_LIMIT && totalDownloads >= fileRecord.expirationValue);

      if (isExpired) {
        downloadBasedExpired.push(fileRecord);
      }
    }


    const allExpiredFiles = [...timeExpiredFiles, ...downloadBasedExpired];

    const sweep = await sweepStorage();
    Object.assign(stats, sweep);

    if (allExpiredFiles.length === 0) {
      devLogger.info("No expired files found.");
      return new NextResponse(JSON.stringify({
        message: 'No expired files found',
        ...stats
      }), { status: 200 });
    }


    const expiredShareLinkIds = allExpiredFiles.map(f => f.fileShareLinkId).filter(Boolean) as string[];
    const uploadThingKeys = allExpiredFiles.map(f => f.uploadThingKey).filter(Boolean) as string[];


    allExpiredFiles.forEach(f => {
      if (f.expirationType === FileExpirationType.TIME) stats.timeExpired++;
      else if (f.expirationType === FileExpirationType.DOWNLOAD_LIMIT) stats.downloadLimitExpired++;
      else if (f.expirationType === FileExpirationType.ONE_TIME_DOWNLOAD) stats.oneTimeDownloadExpired++;
    });


    devLogger.info(`Found ${allExpiredFiles.length} expired files to cleanup`);


    for (const key of uploadThingKeys) {
      try {
        await deleteStoredFile(key);
        stats.uploadthingFilesDeleted++;
      } catch (error) {
        stats.errors++;
        devLogger.error(`Error deleting stored file ${key}:`, error);
      }
    }


    if (expiredShareLinkIds.length > 0) {
      for (let i = 0; i < expiredShareLinkIds.length; i += BATCH_SIZE) {
        const batch = expiredShareLinkIds.slice(i, i + BATCH_SIZE);
        try {
          const result = await db
            .delete(file_share_link)
            .where(inArray(file_share_link.id, batch));

          const deletedCount = result.rowCount || 0;
          stats.databaseRowsDeleted += deletedCount;
          devLogger.info(`Deleted ${deletedCount} share link records and related data`);
        } catch (error) {
          stats.errors++;
          devLogger.error(`Error deleting database batch:`, error);
        }
      }
    }


    devLogger.info("Cron job completed successfully with stats:", stats);


    return new NextResponse(JSON.stringify({
      message: 'Cron job completed successfully',
      totalFilesProcessed: allExpiredFiles.length,
      ...stats
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  } catch (error) {
    stats.errors++;
    devLogger.error('Cron job failed with error:', error);

    return new NextResponse(JSON.stringify({
      message: 'Cron job failed',
      error: error instanceof Error ? error.message : String(error),
      ...stats
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
}
