"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import toast from "react-hot-toast";
import Icons from "@/common/icons/icons";
import cn from "@/common/utils/cn";
import FileViewer from "@/common/components/file-viewer";
import { formatFileSize, getFileIcon, getFileType } from "@/common/utils/file-utils";
import { previewKind } from "@/common/utils/preview";
import deleteShareAction from "@/app/actions/files/delete-share.action";

export type ShareSummary = {
  id: string;
  slug: string;
  createdAt: number;
  expirationType: string;
  protection: string;
  expiresAt: number | null;
  downloadLimit: number | null;
  downloads: number;
  visits: number;
  expired: boolean;
  purgeAt: number | null;
  files: { name: string; size: number; url: string }[];
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2d 4h", "3h 12m", "8m" — rounded, never negative. */
function formatDuration(ms: number) {
  if (ms <= 0) return "0m";
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.floor((ms % HOUR) / MINUTE);
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${Math.max(1, m)}m`;
}

const PROTECTION_LABEL: Record<string, string> = {
  public: "Public",
  password: "Password",
  email: "Email only",
  otp: "One-time code",
};


export default function MyFilesList({ shares, now: serverNow, totalBytes, retentionDays, siteUrl }: {
  shares: ShareSummary[];
  now: number;
  totalBytes: number;
  retentionDays: number;
  siteUrl: string;
}) {
  // Start from the server's clock (no hydration mismatch), then tick every minute.
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(id);
  }, []);

  const [viewer, setViewer] = useState<{ name: string; url: string; kind: string } | null>(null);

  const active = shares.filter((s) => !s.expired).length;
  const fileCount = shares.reduce((n, s) => n + s.files.length, 0);

  if (shares.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 mt-10 text-center">
        <p className="text-muted-text font-semibold">You have no files on the server.</p>
        <Link href="/upload" className="button-accent">Upload files</Link>
      </div>
    );
  }

  return (
    <>
      <p className="text-sm text-muted-text mt-3 mb-8 text-center">
        {fileCount} file{fileCount > 1 ? "s" : ""} · {formatFileSize(totalBytes)} on the server ·{" "}
        {active} active link{active > 1 ? "s" : ""}, {shares.length - active} expired
        <br />
        Expired links stay here {retentionDays === 0 ? "until the next cleanup" : `${retentionDays} day${retentionDays > 1 ? "s" : ""}`}, then their files are deleted.
      </p>

      <div className="flex flex-col gap-4 w-full max-w-3xl">
        {shares.map((share) => (
          <ShareCard key={share.id} share={share} now={now} siteUrl={siteUrl} onPreview={setViewer} />
        ))}
      </div>

      {viewer && (
        <FileViewer
          name={viewer.name}
          fileType={viewer.kind}
          src={`${viewer.url}?inline=1`}
          downloadUrl={viewer.url}
          onClose={() => setViewer(null)}
        />
      )}
    </>
  );
}


function ShareCard({ share, now, siteUrl, onPreview }: {
  share: ShareSummary;
  now: number;
  siteUrl: string;
  onPreview: (v: { name: string; url: string; kind: string }) => void;
}) {
  const [isDeleting, startDelete] = useTransition();
  const shareUrl = `${siteUrl}/f/${share.slug}`;
  const size = share.files.reduce((a, f) => a + f.size, 0);

  let remaining: string;
  if (share.expired) {
    remaining = share.purgeAt !== null && share.purgeAt > now
      ? `Expired · deleted from the server in ${formatDuration(share.purgeAt - now)}`
      : "Expired · deleted at the next cleanup";
  } else if (share.expiresAt !== null) {
    remaining = `Expires in ${formatDuration(share.expiresAt - now)}`;
  } else {
    const left = Math.max(0, (share.downloadLimit ?? 0) - share.downloads);
    remaining = `${left} of ${share.downloadLimit} download${share.downloadLimit === 1 ? "" : "s"} left`;
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Link copied!");
    } catch {
      toast.error("Could not copy the link");
    }
  };

  const remove = () => {
    if (!confirm(`Delete this link and its ${share.files.length} file(s) from the server now?`)) return;
    startDelete(async () => {
      const res = await deleteShareAction(share.id);
      if (res.ok) toast.success("Deleted.");
      else toast.error(res.error ?? "Could not delete.");
    });
  };

  return (
    <section className={cn("rounded-lg border border-border bg-secondary p-4 text-left", share.expired && "opacity-75", isDeleting && "opacity-40 pointer-events-none")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn(
          "text-xs font-bold px-2 py-0.5 rounded",
          share.expired ? "bg-danger/15 text-danger" : "bg-success/15 text-success",
        )}>
          {share.expired ? "Expired" : "Active"}
        </span>
        <span className="text-sm font-semibold">{remaining}</span>
        <span className="ml-auto text-xs text-muted-text">
          Uploaded {formatDuration(now - share.createdAt)} ago
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-text">
        <span>{PROTECTION_LABEL[share.protection] ?? share.protection}</span>
        <span>{share.downloads} download{share.downloads === 1 ? "" : "s"}</span>
        <span>{share.visits} visit{share.visits === 1 ? "" : "s"}</span>
        <span>{formatFileSize(size)}</span>
      </div>

      <ul className="mt-3 rounded border border-border divide-y divide-border">
        {share.files.map((f) => {
          const kind = previewKind(f.name);
          const Icon = getFileIcon(kind ?? getFileType(undefined, f.name));
          return (
            <li key={f.url} className="flex items-center gap-3 p-2">
              <Icon className="size-4 flex-shrink-0 text-muted-text" />
              <span className="flex-1 min-w-0 truncate text-sm" title={f.name}>{f.name}</span>
              <span className="text-xs text-muted-text flex-shrink-0">{formatFileSize(f.size)}</span>
              {kind && (
                <button
                  type="button"
                  onClick={() => onPreview({ name: f.name, url: f.url, kind })}
                  className="size-6 rounded flex items-center justify-center hover:bg-muted-text/20 flex-shrink-0"
                  title={`Preview ${f.name}`}
                >
                  <Icons.Eye className="size-4" />
                </button>
              )}
              <a
                href={f.url}
                download={f.name}
                className="size-6 rounded flex items-center justify-center hover:bg-muted-text/20 flex-shrink-0"
                title={`Download ${f.name}`}
              >
                <Icons.Download className="size-4" />
              </a>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!share.expired && (
          <>
            <button type="button" onClick={copy} className="button text-sm flex items-center gap-1.5">
              <Icons.Copy className="size-4" /> Copy link
            </button>
            <Link href={`/files/share/${share.slug}`} className="button text-sm">QR code</Link>
          </>
        )}
        <span className="text-xs text-muted-text truncate max-w-full" title={shareUrl}>/f/{share.slug}</span>
        <button type="button" onClick={remove} className="ml-auto text-sm font-semibold text-danger hover:underline">
          Delete now
        </button>
      </div>
    </section>
  );
}
