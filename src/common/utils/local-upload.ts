"use client";

// Uploads files to the app's own server in 8 MB chunks (stays well under
// Cloudflare's 100 MB request limit). Returns the server keys, in order.
const CHUNK = 8 * 1024 * 1024;

async function errorMessage(res: Response) {
  const data = await res.json().catch(() => null);
  return data?.error || `Upload failed (${res.status})`;
}

export async function uploadFilesLocally(
  files: File[],
  onProgress?: (uploaded: number, total: number) => void,
): Promise<{ key: string }[]> {
  const total = files.reduce((s, f) => s + f.size, 0);
  let done = 0;
  const results: { key: string }[] = [];

  for (const file of files) {
    const init = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name, size: file.size }),
    });
    if (!init.ok) throw new Error(await errorMessage(init));
    const { key } = (await init.json()) as { key: string };

    for (let offset = 0; offset < file.size; offset += CHUNK) {
      const chunk = file.slice(offset, Math.min(offset + CHUNK, file.size));
      let attempt = 0;
      for (;;) {
        const res = await fetch(`/api/upload/${key}?offset=${offset}`, {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream" },
          body: chunk,
        });
        if (res.ok) break;
        if (++attempt >= 3 || res.status < 500) throw new Error(await errorMessage(res));
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
      done += chunk.size;
      onProgress?.(done, total);
    }
    results.push({ key });
  }
  return results;
}
