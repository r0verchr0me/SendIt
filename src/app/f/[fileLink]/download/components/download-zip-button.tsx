"use client";

interface DownloadZipButtonProps {
  fileLink: string;
  count: number;
}

// The server streams the ZIP directly (no need to load every file in the browser).
export default function DownloadZipButton({ fileLink, count }: DownloadZipButtonProps) {
  return (
    <a
      href={`/api/links/${encodeURIComponent(fileLink)}/zip`}
      className="button-accent my-7 mb-10 w-full block"
      download
    >
      {`Download ZIP (${count} files)`}
    </a>
  );
}
