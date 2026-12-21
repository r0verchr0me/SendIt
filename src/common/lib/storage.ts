import "server-only";
import { promises as fsp } from "fs";
import path from "path";
import { randomUUID } from "crypto";

/**
 * Local-disk file storage (self-hosted replacement for UploadThing).
 *
 *   STORAGE_DIR/incoming/<key>.part   upload in progress (chunks appended)
 *   STORAGE_DIR/incoming/<key>.json   upload metadata (owner, name, size)
 *   STORAGE_DIR/files/<key>           finalized file, referenced by the DB
 *   STORAGE_DIR/avatars/<name>        profile pictures
 *
 * <key> is always a server-generated UUID, never a user-supplied path.
 */

export const STORAGE_DIR = process.env.STORAGE_DIR || path.join(process.cwd(), ".data");
export const INCOMING_DIR = path.join(STORAGE_DIR, "incoming");
export const FILES_DIR = path.join(STORAGE_DIR, "files");
export const AVATARS_DIR = path.join(STORAGE_DIR, "avatars");

export const MAX_TOTAL_BYTES = Number(process.env.NEXT_PUBLIC_MAX_FILE_SIZE_MB || 128) * 1024 * 1024;
export const MAX_CHUNK_BYTES = 16 * 1024 * 1024;

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AVATAR_RE = /^[A-Za-z0-9_-]+\.(png|jpg|webp)$/;

export const isValidKey = (key: string) => KEY_RE.test(key);
export const isValidAvatarName = (name: string) => AVATAR_RE.test(name);

export const partPath = (key: string) => path.join(INCOMING_DIR, `${key}.part`);
export const metaPath = (key: string) => path.join(INCOMING_DIR, `${key}.json`);
export const filePath = (key: string) => path.join(FILES_DIR, key);
export const avatarPath = (name: string) => path.join(AVATARS_DIR, name);

export const fileUrl = (key: string) => `/api/files/${key}`;

export type UploadMeta = {
  owner: string | null;
  name: string;
  size: number;
  createdAt: string;
};

export async function ensureDirs() {
  await Promise.all([INCOMING_DIR, FILES_DIR, AVATARS_DIR].map((d) => fsp.mkdir(d, { recursive: true })));
}

export function sanitizeFileName(name: string) {
  const base = String(name ?? "").split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 200);
  return cleaned || "file";
}

export async function createUpload(owner: string | null, name: string, size: number) {
  await ensureDirs();
  const key = randomUUID();
  const meta: UploadMeta = { owner, name: sanitizeFileName(name), size, createdAt: new Date().toISOString() };
  await fsp.writeFile(metaPath(key), JSON.stringify(meta), { flag: "wx" });
  await fsp.writeFile(partPath(key), "", { flag: "wx" });
  return key;
}

export async function readMeta(key: string): Promise<UploadMeta | null> {
  if (!isValidKey(key)) return null;
  try {
    return JSON.parse(await fsp.readFile(metaPath(key), "utf8")) as UploadMeta;
  } catch {
    return null;
  }
}

export async function currentSize(p: string): Promise<number | null> {
  try {
    return (await fsp.stat(p)).size;
  } catch {
    return null;
  }
}

/** Moves a completed upload into FILES_DIR. Returns its final size. */
export async function finalizeUpload(key: string): Promise<number> {
  await fsp.rename(partPath(key), filePath(key));
  await fsp.rm(metaPath(key), { force: true });
  return (await fsp.stat(filePath(key))).size;
}

export async function deleteStoredFile(key: string) {
  if (!isValidKey(key)) return;
  await fsp.rm(filePath(key), { force: true });
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", bmp: "image/bmp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", ogv: "video/ogg",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", m4a: "audio/mp4",
  aac: "audio/aac", flac: "audio/flac", opus: "audio/ogg",
  pdf: "application/pdf", zip: "application/zip", txt: "text/plain",
};

export function mimeFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

/** Only these types may be shown inline (preview). Never SVG/HTML. */
export function isInlineSafe(mime: string) {
  return /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/(mp4|webm|quicktime|ogg)|audio\/(mpeg|wav|ogg|mp4|aac|flac)|application\/pdf)$/.test(mime);
}

export function contentDisposition(type: "inline" | "attachment", name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
