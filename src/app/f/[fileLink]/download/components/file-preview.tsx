/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";
import Icons from "@/common/icons/icons";
import { formatFileSize, getFileType } from "@/common/utils/file-utils";
import { useCallback, useEffect, useState } from "react";
import RenderFileThumbnail from "./render-file-thumbnail";
import FileViewer from "@/common/components/file-viewer";
import { previewKind } from "@/common/utils/preview";


interface FilePreviewProps {
  file: any;
  fileUrl: string;
}



export default function FilePreview({
  file,
  fileUrl
}: FilePreviewProps) {
  const [fileType, setFileType] = useState<string>("other");
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  useEffect(() => {
    setFileType(previewKind(file.name) ?? getFileType(file.type, file.name));
  }, [file]);


  const canPreview = previewKind(file.name) !== null;
  const openViewer = () => setIsViewerOpen(true);
  const closeViewer = useCallback(() => setIsViewerOpen(false), []);

  return (
    <>
      <div className="flex items-center gap-3 p-2 hover:bg-tertiary transition-colors w-full [&:not(:last-child)]:mb-0.5">
        {canPreview ? (
          <button type="button" onClick={openViewer} className="flex-shrink-0 cursor-zoom-in" title={`Preview ${file.name}`}>
            <RenderFileThumbnail file={file} fileType={fileType} fileUrl={fileUrl} />
          </button>
        ) : (
          <RenderFileThumbnail file={file} fileType={fileType} fileUrl={fileUrl} />
        )}

        <div className="flex-1 overflow-hidden min-w-0 text-left">
          <p className="text-sm truncate" title={file.name}>
            {file.name}
          </p>

          <p className="text-xs text-muted-text truncate">
            {formatFileSize(file.size)}
          </p>
        </div>

        {canPreview && (
          <button
            type="button"
            onClick={openViewer}
            className="size-6 rounded flex items-center justify-center transition-colors flex-shrink-0 hover:bg-muted-text/20"
            title={`Preview ${file.name}`}
          >
            <Icons.Eye className="size-4" />
            <span className="sr-only">Preview file</span>
          </button>
        )}

        <a
          href={fileUrl}
          download={file.name}
          className="size-6 rounded flex items-center justify-center transition-colors flex-shrink-0 hover:bg-muted-text/20"
          title={`Download ${file.name}`}
        >
          <Icons.Download className="size-4" />
          <span className="sr-only">Download file</span>
        </a>
      </div>

      {isViewerOpen && (
        <FileViewer
          name={file.name}
          fileType={fileType}
          src={`${fileUrl}?inline=1`}
          downloadUrl={fileUrl}
          onClose={closeViewer}
        />
      )}
    </>
  );
}
