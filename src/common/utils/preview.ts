/**
 * Extensions the server will serve inline (see isInlineSafe/mimeFor in lib/storage.ts).
 * Keep both lists in sync: a file shown as previewable here but refused by the
 * server would be served as a download (and counted as one).
 */
const PREVIEW_EXT: Record<string, "image" | "video" | "audio" | "pdf"> = {
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", bmp: "image",
  mp4: "video", webm: "video", mov: "video", m4v: "video", ogv: "video",
  mp3: "audio", wav: "audio", ogg: "audio", oga: "audio", m4a: "audio", aac: "audio", flac: "audio", opus: "audio",
  pdf: "pdf",
};

export function previewKind(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return PREVIEW_EXT[ext] ?? null;
}
