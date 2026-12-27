import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Loader2,
  RotateCcw,
  Trash2,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { FileCategory, type FileEntry } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { Button } from "../../common/components/ui/Button";

export type PreviewKind =
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "text"
  | "unsupported";

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024; // 2 MB

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "srt",
  "vtt",
  "ass",
  "ssa",
  "nfo",
  "csv",
  "xml",
  "log",
  "yaml",
  "yml",
  "ini",
  "conf",
  "toml",
  "m3u",
  "m3u8",
]);

export function resolvePreviewKind(entry: FileEntry): PreviewKind {
  const ext = (entry.extension ?? "").toLowerCase();
  const mime = (entry.mimeType ?? "").toLowerCase();

  if (entry.category === FileCategory.IMAGE || mime.startsWith("image/")) {
    return "image";
  }
  if (entry.category === FileCategory.VIDEO || mime.startsWith("video/")) {
    return "video";
  }
  if (entry.category === FileCategory.AUDIO || mime.startsWith("audio/")) {
    return "audio";
  }
  if (ext === "pdf" || mime === "application/pdf") {
    return "pdf";
  }
  if (
    TEXT_EXTENSIONS.has(ext) ||
    mime.startsWith("text/") ||
    mime.startsWith("application/json")
  ) {
    return "text";
  }
  return "unsupported";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function renderCategoryIcon(entry: FileEntry, className = "h-5 w-5") {
  switch (entry.category) {
    case FileCategory.VIDEO:
      return <FileVideo className={`${className} text-info`} />;
    case FileCategory.IMAGE:
      return <FileImage className={`${className} text-success`} />;
    case FileCategory.AUDIO:
      return <FileAudio className={`${className} text-warning`} />;
    case FileCategory.ARCHIVE:
      return <Archive className={`${className} text-accent`} />;
    case FileCategory.DOCUMENT:
      return <FileText className={`${className} text-content-secondary`} />;
    default:
      return <File className={`${className} text-content-muted`} />;
  }
}

interface UnsupportedCardProps {
  entry: FileEntry;
  inlineUrl: string;
  downloadUrl: string;
  reason?: string;
}

const UnsupportedCard: React.FC<UnsupportedCardProps> = ({
  entry,
  inlineUrl,
  downloadUrl,
  reason,
}) => (
  <div
    className="w-full max-w-md rounded-3xl border border-border-default bg-elevated p-7 text-center shadow-2xl space-y-5"
    onClick={(e) => e.stopPropagation()}
  >
    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-border-subtle bg-surface">
      {renderCategoryIcon(entry, "h-8 w-8")}
    </div>
    <div className="space-y-1.5">
      <h3 className="text-base font-semibold text-content-primary break-all">
        {entry.name}
      </h3>
      <p className="text-xs text-content-muted">
        {reason ?? "Preview is not available for this file type."}
      </p>
      <p className="text-[11px] text-content-subtle">
        {formatBytes(entry.sizeBytes)}
        {entry.mimeType ? ` · ${entry.mimeType}` : ""}
      </p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
      <a href={downloadUrl} download={entry.name}>
        <Button size="sm" variant="primary">
          <Download className="h-4 w-4" />
          <span>Download</span>
        </Button>
      </a>
      <a href={inlineUrl} target="_blank" rel="noopener noreferrer">
        <Button size="sm" variant="secondary">
          <ExternalLink className="h-4 w-4" />
          <span>Open in New Tab</span>
        </Button>
      </a>
    </div>
  </div>
);

interface ImagePreviewStageProps {
  entry: FileEntry;
  inlineUrl: string;
  downloadUrl: string;
  suspendKeyboard: boolean;
  onZoomChange: (zoomed: boolean) => void;
}

const ImagePreviewStage: React.FC<ImagePreviewStageProps> = ({
  entry,
  inlineUrl,
  downloadUrl,
  suspendKeyboard,
  onZoomChange,
}) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const applyScale = useCallback(
    (nextScale: number) => {
      const clamped = Math.max(0.5, Math.min(4, Number(nextScale.toFixed(2))));
      setScale(clamped);
      if (clamped <= 1) {
        setOffset({ x: 0, y: 0 });
      }
      onZoomChange(clamped > 1);
    },
    [onZoomChange],
  );

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    onZoomChange(false);
  }, [onZoomChange]);

  useEffect(() => {
    return () => onZoomChange(false);
  }, [onZoomChange]);

  useEffect(() => {
    if (suspendKeyboard || failed) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        applyScale(scale + 0.25);
      } else if (e.key === "-") {
        e.preventDefault();
        applyScale(scale - 0.25);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [applyScale, failed, resetZoom, scale, suspendKeyboard]);

  if (failed) {
    return (
      <UnsupportedCard
        entry={entry}
        inlineUrl={inlineUrl}
        downloadUrl={downloadUrl}
        reason="This image format cannot be rendered directly by your browser."
      />
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-content-muted" />
        </div>
      )}

      <img
        src={inlineUrl}
        alt={entry.name}
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(true);
          setFailed(true);
        }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (scale > 1) resetZoom();
          else applyScale(2);
        }}
        onWheel={(e) => {
          e.stopPropagation();
          const delta = e.deltaY < 0 ? 0.2 : -0.2;
          applyScale(scale + delta);
        }}
        onPointerDown={(e) => {
          if (scale <= 1) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          dragStartRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            originX: offset.x,
            originY: offset.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragging || !dragStartRef.current) return;
          const dx = e.clientX - dragStartRef.current.clientX;
          const dy = e.clientY - dragStartRef.current.clientY;
          setOffset({
            x: dragStartRef.current.originX + dx,
            y: dragStartRef.current.originY + dy,
          });
        }}
        onPointerUp={(e) => {
          if (!dragging) return;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          setDragging(false);
          dragStartRef.current = null;
        }}
        onPointerCancel={() => {
          setDragging(false);
          dragStartRef.current = null;
        }}
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          transition: dragging ? "none" : "transform 140ms ease-out",
        }}
        className={`max-h-full max-w-full select-none object-contain rounded-lg shadow-2xl ${
          loaded ? "opacity-100" : "opacity-0"
        } ${scale > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"}`}
      />

      {/* Floating Zoom Toolbar */}
      <div
        className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full border border-border-default bg-elevated/90 px-2.5 py-1.5 shadow-xl backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => applyScale(scale - 0.25)}
          disabled={scale <= 0.5}
          className="rounded-full p-1.5 text-content-secondary hover:bg-surface-hover hover:text-content-primary disabled:opacity-40 cursor-pointer"
          title="Zoom out (-)"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          className="min-w-12 rounded-full px-2 py-1 text-xs font-medium tabular-nums text-content-primary hover:bg-surface-hover cursor-pointer"
          title="Reset zoom (0)"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={() => applyScale(scale + 0.25)}
          disabled={scale >= 4}
          className="rounded-full p-1.5 text-content-secondary hover:bg-surface-hover hover:text-content-primary disabled:opacity-40 cursor-pointer"
          title="Zoom in (+)"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        {scale !== 1 && (
          <button
            type="button"
            onClick={resetZoom}
            className="rounded-full p-1.5 text-content-secondary hover:bg-surface-hover hover:text-content-primary cursor-pointer"
            title="Reset zoom (0)"
            aria-label="Reset zoom"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

interface VideoPreviewStageProps {
  entry: FileEntry;
  inlineUrl: string;
  downloadUrl: string;
}

const VideoPreviewStage: React.FC<VideoPreviewStageProps> = ({
  entry,
  inlineUrl,
  downloadUrl,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <UnsupportedCard
        entry={entry}
        inlineUrl={inlineUrl}
        downloadUrl={downloadUrl}
        reason="Your browser cannot decode this video container or codec inline."
      />
    );
  }

  return (
    <div
      className="flex h-full w-full items-center justify-center"
      onClick={(e) => e.stopPropagation()}
    >
      <video
        src={inlineUrl}
        poster={api.files.getThumbnailUrl(entry.path, 640)}
        controls
        autoPlay
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className="max-h-full max-w-full rounded-2xl border border-border-subtle bg-surface shadow-2xl outline-none"
      />
    </div>
  );
};

interface AudioPreviewStageProps {
  entry: FileEntry;
  inlineUrl: string;
  downloadUrl: string;
}

const AudioPreviewStage: React.FC<AudioPreviewStageProps> = ({
  entry,
  inlineUrl,
  downloadUrl,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <UnsupportedCard
        entry={entry}
        inlineUrl={inlineUrl}
        downloadUrl={downloadUrl}
        reason="Your browser cannot play this audio format inline."
      />
    );
  }

  return (
    <div
      className="w-full max-w-lg rounded-3xl border border-border-default bg-elevated p-7 shadow-2xl space-y-6"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-border-subtle bg-surface">
          <FileAudio className="h-7 w-7 text-warning" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-content-primary break-all">
            {entry.name}
          </h3>
          <p className="mt-0.5 text-xs text-content-muted">
            {formatBytes(entry.sizeBytes)} · {formatDate(entry.modifiedAt)}
          </p>
        </div>
      </div>

      <audio
        src={inlineUrl}
        controls
        autoPlay
        preload="metadata"
        onError={() => setFailed(true)}
        className="w-full"
      />
    </div>
  );
};

interface PdfPreviewStageProps {
  entry: FileEntry;
  inlineUrl: string;
}

const PdfPreviewStage: React.FC<PdfPreviewStageProps> = ({
  entry,
  inlineUrl,
}) => (
  <div
    className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-default bg-elevated shadow-2xl"
    onClick={(e) => e.stopPropagation()}
  >
    <iframe
      src={inlineUrl}
      title={entry.name}
      className="h-full w-full flex-1 border-0 bg-surface"
    />
  </div>
);

interface TextPreviewStageProps {
  entry: FileEntry;
  inlineUrl: string;
  downloadUrl: string;
}

const TextPreviewStage: React.FC<TextPreviewStageProps> = ({
  entry,
  inlineUrl,
  downloadUrl,
}) => {
  const isTooLarge = entry.sizeBytes > MAX_TEXT_PREVIEW_BYTES;
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wrapLines, setWrapLines] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isTooLarge) return;

    const controller = new AbortController();
    fetch(inlineUrl, {
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.text();
        if (
          (entry.extension ?? "").toLowerCase() === "json" &&
          raw.length <= 512 * 1024
        ) {
          try {
            return JSON.stringify(JSON.parse(raw), null, 2);
          } catch {
            return raw;
          }
        }
        return raw;
      })
      .then((text) => {
        setContent(text);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load file contents",
        );
      });

    return () => controller.abort();
  }, [entry.extension, inlineUrl, isTooLarge]);

  if (isTooLarge) {
    return (
      <UnsupportedCard
        entry={entry}
        inlineUrl={inlineUrl}
        downloadUrl={downloadUrl}
        reason={`File is too large for inline text preview (${formatBytes(entry.sizeBytes)}).`}
      />
    );
  }

  if (error) {
    return (
      <UnsupportedCard
        entry={entry}
        inlineUrl={inlineUrl}
        downloadUrl={downloadUrl}
        reason={`Could not load text preview: ${error}`}
      />
    );
  }

  const lineCount = content !== null ? content.split(/\r?\n/).length : 0;

  const handleCopy = async () => {
    if (content === null) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable on non-HTTPS origins
    }
  };

  return (
    <div
      className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-default bg-elevated shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-4 py-2.5">
        <span className="text-xs text-content-muted tabular-nums">
          {content === null
            ? "Loading text..."
            : `${lineCount.toLocaleString()} lines · ${formatBytes(entry.sizeBytes)}`}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWrapLines((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              wrapLines
                ? "bg-accent-subtle text-accent border border-accent-border"
                : "text-content-muted hover:bg-surface-hover hover:text-content-primary"
            }`}
            title="Toggle line wrap"
          >
            <WrapText className="h-3.5 w-3.5" />
            <span>Wrap</span>
          </button>
          <button
            type="button"
            disabled={content === null}
            onClick={() => void handleCopy()}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-content-secondary hover:bg-surface-hover hover:text-content-primary disabled:opacity-40 cursor-pointer"
            title="Copy contents"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-success" />
                <span className="text-success">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-canvas/60 p-4 sm:p-5">
        {content === null ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-content-muted" />
          </div>
        ) : (
          <pre
            className={`font-mono text-xs leading-relaxed text-content-primary ${
              wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre"
            }`}
          >
            {content || "(Empty file)"}
          </pre>
        )}
      </div>
    </div>
  );
};

export interface FilePreviewLightboxProps {
  files: FileEntry[];
  activePath: string | null;
  onClose: () => void;
  onNavigate: (nextPath: string) => void;
  onDelete?: (entry: FileEntry) => void;
  suspendKeyboard?: boolean;
}

export const FilePreviewLightbox: React.FC<FilePreviewLightboxProps> = ({
  files,
  activePath,
  onClose,
  onNavigate,
  onDelete,
  suspendKeyboard = false,
}) => {
  const activeIndex = useMemo(
    () => (activePath ? files.findIndex((f) => f.path === activePath) : -1),
    [activePath, files],
  );
  const activeEntry = activeIndex >= 0 ? files[activeIndex] : null;
  const isOpen = activeEntry !== null;

  const [imageZoomed, setImageZoomed] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < files.length - 1;

  const goPrev = useCallback(() => {
    if (hasPrev) {
      onNavigate(files[activeIndex - 1].path);
    }
  }, [activeIndex, files, hasPrev, onNavigate]);

  const goNext = useCallback(() => {
    if (hasNext) {
      onNavigate(files[activeIndex + 1].path);
    }
  }, [activeIndex, files, hasNext, onNavigate]);

  // Lock body scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen || suspendKeyboard) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goPrev, isOpen, onClose, suspendKeyboard]);

  // Preload adjacent images for smoother stepping
  useEffect(() => {
    if (!isOpen) return;
    const neighbors = [files[activeIndex - 1], files[activeIndex + 1]].filter(
      (f): f is FileEntry =>
        Boolean(f) && resolvePreviewKind(f) === "image",
    );
    const preloaders = neighbors.map((neighbor) => {
      const img = new Image();
      img.src = api.files.getDownloadUrl(neighbor.path, true);
      return img;
    });
    return () => {
      for (const img of preloaders) {
        img.src = "";
      }
    };
  }, [activeIndex, files, isOpen]);

  if (!activeEntry) return null;

  const previewKind = resolvePreviewKind(activeEntry);
  const inlineUrl = api.files.getDownloadUrl(activeEntry.path, true);
  const downloadUrl = api.files.getDownloadUrl(activeEntry.path, false);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${activeEntry.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-canvas/95 backdrop-blur-md animate-in fade-in duration-150"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3 border-b border-border-subtle bg-surface/90 px-4 py-3 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-elevated">
            {renderCategoryIcon(activeEntry, "h-4.5 w-4.5")}
          </span>
          <div className="min-w-0">
            <h2
              className="truncate text-sm font-semibold text-content-primary"
              title={activeEntry.name}
            >
              {activeEntry.name}
            </h2>
            <p className="truncate text-xs text-content-muted tabular-nums">
              {activeIndex + 1} / {files.length} ·{" "}
              {formatBytes(activeEntry.sizeBytes)} ·{" "}
              {formatDate(activeEntry.modifiedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={downloadUrl}
            download={activeEntry.name}
            className="rounded-xl p-2 text-content-secondary hover:bg-surface-hover hover:text-content-primary transition-colors"
            title="Download"
            aria-label="Download"
          >
            <Download className="h-4.5 w-4.5" />
          </a>

          <a
            href={inlineUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl p-2 text-content-secondary hover:bg-surface-hover hover:text-content-primary transition-colors"
            title="Open in new tab"
            aria-label="Open in new tab"
          >
            <ExternalLink className="h-4.5 w-4.5" />
          </a>

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(activeEntry)}
              className="rounded-xl p-2 text-content-secondary hover:bg-danger-subtle hover:text-danger transition-colors cursor-pointer"
              title="Delete file"
              aria-label="Delete file"
            >
              <Trash2 className="h-4.5 w-4.5" />
            </button>
          )}

          <div className="mx-1 h-5 w-px bg-border-subtle" />

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-content-secondary hover:bg-surface-hover hover:text-content-primary transition-colors cursor-pointer"
            title="Close (Esc)"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Preview Stage */}
      <div
        className="relative flex flex-1 min-h-0 items-center justify-center p-4 sm:p-8 select-none"
        onClick={onClose}
        onTouchStart={(e) => {
          if (imageZoomed || e.touches.length !== 1) {
            touchStartRef.current = null;
            return;
          }
          touchStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
          };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current || imageZoomed) return;
          const touch = e.changedTouches[0];
          const dx = touch.clientX - touchStartRef.current.x;
          const dy = touch.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx > 0) goPrev();
            else goNext();
          }
        }}
      >
        {files.length > 1 && (
          <>
            <button
              type="button"
              disabled={!hasPrev}
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-border-default bg-elevated/90 text-content-primary shadow-xl backdrop-blur-md transition-all hover:bg-surface-hover disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
              title="Previous (←)"
              aria-label="Previous file"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              disabled={!hasNext}
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-border-default bg-elevated/90 text-content-primary shadow-xl backdrop-blur-md transition-all hover:bg-surface-hover disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
              title="Next (→)"
              aria-label="Next file"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {previewKind === "image" && (
          <ImagePreviewStage
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
            downloadUrl={downloadUrl}
            suspendKeyboard={suspendKeyboard}
            onZoomChange={setImageZoomed}
          />
        )}

        {previewKind === "video" && (
          <VideoPreviewStage
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
            downloadUrl={downloadUrl}
          />
        )}

        {previewKind === "audio" && (
          <AudioPreviewStage
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
            downloadUrl={downloadUrl}
          />
        )}

        {previewKind === "pdf" && (
          <PdfPreviewStage
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
          />
        )}

        {previewKind === "text" && (
          <TextPreviewStage
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
            downloadUrl={downloadUrl}
          />
        )}

        {previewKind === "unsupported" && (
          <UnsupportedCard
            key={activeEntry.path}
            entry={activeEntry}
            inlineUrl={inlineUrl}
            downloadUrl={downloadUrl}
          />
        )}
      </div>
    </div>,
    document.body,
  );
};
