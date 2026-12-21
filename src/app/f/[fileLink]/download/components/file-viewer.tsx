"use client";
import { useEffect } from "react";
import Icons from "@/common/icons/icons";

interface FileViewerProps {
  name: string;
  fileType: string;
  src: string;
  downloadUrl: string;
  onClose: () => void;
}

/** Full-screen in-browser viewer for images, videos, audio and PDF. */
export default function FileViewer({ name, fileType, src, downloadUrl, onClose }: FileViewerProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${name}`}
      onClick={onClose}
    >
      <div className="flex items-center gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <p className="flex-1 truncate text-sm font-medium" title={name}>{name}</p>
        <a
          href={downloadUrl}
          download={name}
          className="flex items-center gap-1.5 rounded px-2 py-1 text-sm hover:bg-white/15"
          title={`Download ${name}`}
        >
          <Icons.Download className="size-4" />
          <span className="hidden sm:inline">Download</span>
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 hover:bg-white/15"
          aria-label="Close preview"
          title="Close (Esc)"
        >
          <Icons.X className="size-5" />
        </button>
      </div>

      <div className="flex flex-1 min-h-0 items-center justify-center p-2 sm:p-6">
        <div className="flex max-h-full max-w-full items-center justify-center" onClick={(e) => e.stopPropagation()}>
          {fileType === "image" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={name} className="max-h-[calc(100vh-6rem)] max-w-full object-contain" />
          )}
          {fileType === "video" && (
            <video src={src} controls autoPlay playsInline className="max-h-[calc(100vh-6rem)] max-w-full" />
          )}
          {fileType === "audio" && (
            <audio src={src} controls autoPlay className="w-[min(32rem,90vw)]" />
          )}
        </div>
        {fileType === "pdf" && (
          <iframe
            src={src}
            title={name}
            className="h-full w-full max-w-5xl rounded bg-white"
            onClick={(e) => e.stopPropagation()}
          />
        )}
      </div>
    </div>
  );
}
