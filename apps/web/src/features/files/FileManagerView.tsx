import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Archive,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Download,
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  FileCategory,
  FileEntryKind,
  FileSortOption,
  MoveConflictStrategy,
  SseEventType,
  type FileBrowseResponse,
  type FileEntry,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { SearchInput } from "../../common/components/ui/SearchInput";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { FilePreviewLightbox } from "./FilePreviewLightbox";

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

function renderEntryIcon(entry: FileEntry, className = "h-5 w-5") {
  if (entry.kind === FileEntryKind.DIRECTORY) {
    return <Folder className={`${className} text-accent`} />;
  }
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

function isPreviewableMedia(entry: FileEntry): boolean {
  return (
    entry.kind === FileEntryKind.FILE &&
    (entry.category === FileCategory.IMAGE ||
      entry.category === FileCategory.VIDEO)
  );
}

const MediaThumbnail: React.FC<{
  entry: FileEntry;
  variant: "list" | "grid";
}> = ({ entry, variant }) => {
  const [failed, setFailed] = useState(false);

  if (!isPreviewableMedia(entry) || failed) {
    if (variant === "grid") {
      return (
        <div className="h-28 w-full rounded-xl bg-surface flex items-center justify-center">
          {renderEntryIcon(entry, "h-8 w-8")}
        </div>
      );
    }
    return (
      <span className="h-9 w-9 rounded-lg bg-surface flex items-center justify-center shrink-0">
        {renderEntryIcon(entry, "h-4.5 w-4.5")}
      </span>
    );
  }

  const isVideo = entry.category === FileCategory.VIDEO;
  const thumbSize = variant === "grid" ? 320 : 128;

  if (variant === "grid") {
    return (
      <div className="relative h-28 w-full rounded-xl bg-surface overflow-hidden">
        <img
          src={api.files.getThumbnailUrl(entry.path, thumbSize)}
          alt={entry.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
        {isVideo && (
          <span className="absolute bottom-1.5 right-1.5 h-6 w-6 rounded-full bg-canvas/80 text-content-primary flex items-center justify-center shadow-xs">
            <Play className="h-3 w-3 fill-current" />
          </span>
        )}
      </div>
    );
  }

  return (
    <span className="relative h-9 w-9 rounded-lg bg-surface overflow-hidden shrink-0 block">
      <img
        src={api.files.getThumbnailUrl(entry.path, thumbSize)}
        alt={entry.name}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      {isVideo && (
        <span className="absolute inset-0 bg-canvas/40 text-content-primary flex items-center justify-center">
          <Play className="h-3 w-3 fill-current" />
        </span>
      )}
    </span>
  );
};

export const FileManagerView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const currentPath = searchParams.get("path") ?? "";
  const [sort, setSort] = useState<FileSortOption>(FileSortOption.NAME_ASC);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  const [data, setData] = useState<FileBrowseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  // Modals
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");

  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const [transferMode, setTransferMode] = useState<"move" | "copy" | null>(null);
  const [transferTargetPath, setTransferTargetPath] = useState("");
  const [transferPickerData, setTransferPickerData] =
    useState<FileBrowseResponse | null>(null);

  const [deleteConfirmPaths, setDeleteConfirmPaths] = useState<string[] | null>(
    null,
  );
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDirectory = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.files.browse({
          path: currentPath,
          sort,
          q: searchQuery.trim() || undefined,
        });
        setData(res);
      } catch (err: unknown) {
        if (!silent) {
          toast.error(
            err instanceof Error ? err.message : "Failed to load directory",
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [currentPath, sort, searchQuery, toast],
  );

  useEffect(() => {
    setSelectedPaths(new Set());
    void loadDirectory(false);
  }, [loadDirectory]);

  const sseHandlers = useMemo(
    () => ({
      [SseEventType.FILES_CHANGED]: () => {
        void loadDirectory(true);
      },
    }),
    [loadDirectory],
  );
  useSSE({ onEvent: sseHandlers });

  const allEntries = useMemo(
    () => [...(data?.directories ?? []), ...(data?.files ?? [])],
    [data],
  );

  const navigateToPath = (nextPath: string) => {
    setPreviewPath(null);
    if (nextPath) {
      setSearchParams({ path: nextPath });
    } else {
      setSearchParams({});
    }
  };

  const toggleSelect = (entryPath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(entryPath)) next.delete(entryPath);
      else next.add(entryPath);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedPaths.size === allEntries.length && allEntries.length > 0) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(allEntries.map((e) => e.path)));
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    try {
      await api.files.mkdir({
        parentPath: currentPath,
        name: newFolderName.trim(),
      });
      toast.success(`Folder "${newFolderName.trim()}" created`);
      setNewFolderName("");
      setMkdirOpen(false);
      void loadDirectory(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create folder");
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    try {
      const res = await api.files.rename({
        path: renameTarget.path,
        newName: renameValue.trim(),
      });
      toast.success("Renamed successfully");
      if (previewPath === renameTarget.path) {
        setPreviewPath(res.newPath);
      }
      setRenameTarget(null);
      setSelectedPaths(new Set());
      void loadDirectory(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Rename failed");
    } finally {
      setBusy(false);
    }
  };

  const openTransferModal = async (mode: "move" | "copy") => {
    setTransferMode(mode);
    setTransferTargetPath(currentPath);
    try {
      const res = await api.files.browse({ path: currentPath });
      setTransferPickerData(res);
    } catch {
      setTransferPickerData(null);
    }
  };

  const browseTransferPicker = async (path: string) => {
    setTransferTargetPath(path);
    try {
      const res = await api.files.browse({ path });
      setTransferPickerData(res);
    } catch {
      toast.error("Cannot open folder");
    }
  };

  const handleTransferConfirm = async () => {
    if (!transferMode || selectedPaths.size === 0) return;
    setBusy(true);
    try {
      const payload = {
        paths: Array.from(selectedPaths),
        targetPath: transferTargetPath,
        conflictStrategy: MoveConflictStrategy.RENAME,
      };
      const res =
        transferMode === "move"
          ? await api.files.move(payload)
          : await api.files.copy(payload);
      const count = transferMode === "move" ? res.movedCount : res.copiedCount;
      toast.success(
        `${transferMode === "move" ? "Moved" : "Copied"} ${count} item(s)`,
      );
      setTransferMode(null);
      setSelectedPaths(new Set());
      void loadDirectory(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmPaths || deleteConfirmPaths.length === 0) return;
    setBusy(true);
    try {
      const pathsToDelete = deleteConfirmPaths;
      const res = await api.files.delete({ paths: pathsToDelete });
      toast.success(`Deleted ${res.deletedCount} item(s)`);
      if (previewPath && pathsToDelete.includes(previewPath)) {
        const currentFiles = data?.files ?? [];
        const deletedSet = new Set(pathsToDelete);
        const currentIdx = currentFiles.findIndex((f) => f.path === previewPath);
        const remaining = currentFiles.filter((f) => !deletedSet.has(f.path));
        if (remaining.length === 0) {
          setPreviewPath(null);
        } else {
          const nextEntry =
            remaining[Math.min(Math.max(currentIdx, 0), remaining.length - 1)];
          setPreviewPath(nextEntry.path);
        }
      }
      setDeleteConfirmPaths(null);
      setSelectedPaths(new Set());
      void loadDirectory(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const selectedArray = Array.from(selectedPaths);
  const singleSelectedEntry =
    selectedArray.length === 1
      ? allEntries.find((e) => e.path === selectedArray[0]) ?? null
      : null;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-content-primary">
            File Manager
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            {data
              ? `${data.totalDirectories} folders · ${data.totalFiles} files · ${formatBytes(data.totalSizeBytes)}`
              : "Your personal download directory"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setNewFolderName("");
              setMkdirOpen(true);
            }}
          >
            <FolderPlus className="h-4 w-4" />
            <span>New Folder</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadDirectory(false)}
            title="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Breadcrumbs + Controls */}
      <Card className="p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {data?.parentPath !== null && data?.parentPath !== undefined && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigateToPath(data.parentPath ?? "")}
                title="Parent folder"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
            )}

            <nav className="flex items-center flex-wrap gap-1 text-sm">
              {(data?.breadcrumbs ?? [{ name: "Downloads", path: "" }]).map(
                (crumb, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  return (
                    <React.Fragment key={crumb.path || "root"}>
                      {idx > 0 && (
                        <ChevronRight className="h-4 w-4 text-content-subtle shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={() => navigateToPath(crumb.path)}
                        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                          isLast
                            ? "font-semibold text-content-primary bg-muted"
                            : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                },
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              onClear={() => setSearchQuery("")}
              placeholder="Filter current folder..."
              wrapperClassName="w-48 sm:w-56"
            />

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as FileSortOption)}
              className="h-9 rounded-xl border border-border-default bg-surface px-2.5 text-xs text-content-primary focus:outline-none focus:border-accent"
            >
              <option value={FileSortOption.NAME_ASC}>Name (A–Z)</option>
              <option value={FileSortOption.NAME_DESC}>Name (Z–A)</option>
              <option value={FileSortOption.MODIFIED_DESC}>Newest</option>
              <option value={FileSortOption.MODIFIED_ASC}>Oldest</option>
              <option value={FileSortOption.SIZE_DESC}>Largest</option>
              <option value={FileSortOption.SIZE_ASC}>Smallest</option>
            </select>

            <div className="flex items-center rounded-xl border border-border-default bg-surface p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === "list"
                    ? "bg-accent-subtle text-accent"
                    : "text-content-muted hover:text-content-primary"
                }`}
                title="List view"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-accent-subtle text-accent"
                    : "text-content-muted hover:text-content-primary"
                }`}
                title="Grid view"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Content */}
      {loading && !data ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : allEntries.length === 0 ? (
        <EmptyState
          icon={<Folder className="h-6 w-6" />}
          title={searchQuery ? "No matching files" : "This folder is empty"}
          description={
            searchQuery
              ? "Try a different search filter."
              : "Downloaded files from yt-dlp and gallery-dl will appear here, or create a folder to organize them."
          }
        />
      ) : viewMode === "list" ? (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-2.5 border-b border-border-subtle bg-surface text-xs font-semibold uppercase tracking-wider text-content-muted">
            <button
              type="button"
              onClick={toggleSelectAll}
              className={`h-4.5 w-4.5 rounded border flex items-center justify-center cursor-pointer ${
                selectedPaths.size === allEntries.length && allEntries.length > 0
                  ? "bg-accent border-accent text-accent-foreground"
                  : "border-border-strong bg-canvas"
              }`}
              aria-label="Select all"
            >
              {selectedPaths.size === allEntries.length &&
                allEntries.length > 0 && <Check className="h-3 w-3" />}
            </button>
            <span className="flex-1">Name</span>
            <span className="hidden sm:block w-24 text-right">Size</span>
            <span className="hidden md:block w-40 text-right">Modified</span>
            <span className="w-24 text-right">Actions</span>
          </div>

          <div className="divide-y divide-border-subtle">
            {allEntries.map((entry) => {
              const selected = selectedPaths.has(entry.path);
              const isDir = entry.kind === FileEntryKind.DIRECTORY;
              return (
                <div
                  key={entry.path}
                  className={`flex items-center gap-3 px-4 py-3 transition-colors ${
                    selected ? "bg-accent-subtle/40" : "hover:bg-surface-hover"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelect(entry.path)}
                    className={`h-4.5 w-4.5 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                      selected
                        ? "bg-accent border-accent text-accent-foreground"
                        : "border-border-strong bg-canvas"
                    }`}
                    aria-label={`Select ${entry.name}`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isDir) {
                        navigateToPath(entry.path);
                      } else {
                        setPreviewPath(entry.path);
                      }
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <MediaThumbnail entry={entry} variant="list" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-content-primary truncate">
                        {entry.name}
                      </span>
                      <span className="block text-xs text-content-muted sm:hidden">
                        {isDir
                          ? `${entry.childCount ?? 0} items`
                          : formatBytes(entry.sizeBytes)}
                      </span>
                    </span>
                  </button>

                  <span className="hidden sm:block w-24 text-right text-xs text-content-muted tabular-nums">
                    {isDir
                      ? `${entry.childCount ?? 0} items`
                      : formatBytes(entry.sizeBytes)}
                  </span>

                  <span className="hidden md:block w-40 text-right text-xs text-content-muted">
                    {formatDate(entry.modifiedAt)}
                  </span>

                  <div className="w-24 flex items-center justify-end gap-1">
                    {!isDir && (
                      <a
                        href={api.files.getDownloadUrl(entry.path, false)}
                        download={entry.name}
                        className="p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-muted transition-colors"
                        title="Download"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenameTarget(entry);
                        setRenameValue(entry.name);
                      }}
                      className="p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                      title="Rename"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmPaths([entry.path])}
                      className="p-1.5 rounded-lg text-content-muted hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {allEntries.map((entry) => {
            const selected = selectedPaths.has(entry.path);
            const isDir = entry.kind === FileEntryKind.DIRECTORY;
            return (
              <Card
                key={entry.path}
                className={`p-3.5 relative flex flex-col gap-3 transition-all ${
                  selected
                    ? "border-accent bg-accent-subtle/30"
                    : "hover:border-border-hover"
                }`}
              >
                <div className="flex items-start justify-between">
                  <button
                    type="button"
                    onClick={() => toggleSelect(entry.path)}
                    className={`h-5 w-5 rounded-md border flex items-center justify-center cursor-pointer ${
                      selected
                        ? "bg-accent border-accent text-accent-foreground"
                        : "border-border-strong bg-canvas"
                    }`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                  </button>
                  {!isDir && (
                    <a
                      href={api.files.getDownloadUrl(entry.path, false)}
                      download={entry.name}
                      className="p-1 rounded-lg text-content-muted hover:text-content-primary hover:bg-surface-hover"
                      title="Download"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (isDir) {
                      navigateToPath(entry.path);
                    } else {
                      setPreviewPath(entry.path);
                    }
                  }}
                  className="flex flex-col items-center text-center gap-2 cursor-pointer w-full"
                >
                  <MediaThumbnail entry={entry} variant="grid" />
                  <span className="text-xs font-medium text-content-primary line-clamp-2 break-all">
                    {entry.name}
                  </span>
                  <span className="text-[11px] text-content-muted">
                    {isDir
                      ? `${entry.childCount ?? 0} items`
                      : formatBytes(entry.sizeBytes)}
                  </span>
                </button>
              </Card>
            );
          })}
        </div>
      )}

      {/* Floating Selection Bar */}
      {selectedPaths.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-2xl border border-border-default bg-elevated px-4 py-2.5 shadow-2xl max-w-[95vw] overflow-x-auto">
          <span className="text-xs font-semibold text-content-primary whitespace-nowrap pr-2 border-r border-border-subtle">
            {selectedPaths.size} selected
          </span>

          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              api.files.triggerZipDownload({
                paths: selectedArray,
                archiveName: currentPath
                  ? currentPath.split("/").pop()
                  : "privatedl-files",
              })
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>ZIP</span>
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => void openTransferModal("move")}
          >
            <FolderInput className="h-3.5 w-3.5" />
            <span>Move</span>
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => void openTransferModal("copy")}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy</span>
          </Button>

          {singleSelectedEntry && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setRenameTarget(singleSelectedEntry);
                setRenameValue(singleSelectedEntry.name);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Rename</span>
            </Button>
          )}

          <Button
            size="sm"
            variant="danger"
            onClick={() => setDeleteConfirmPaths(selectedArray)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </Button>

          <button
            type="button"
            onClick={() => setSelectedPaths(new Set())}
            className="p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-surface-hover cursor-pointer"
            title="Clear selection"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* New Folder Modal */}
      <Modal
        isOpen={mkdirOpen}
        onClose={() => setMkdirOpen(false)}
        title="Create New Folder"
      >
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <Input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setMkdirOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !newFolderName.trim()}>
              Create
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title={`Rename ${renameTarget?.kind === FileEntryKind.DIRECTORY ? "Folder" : "File"}`}
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="New name"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !renameValue.trim()}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {/* Move / Copy Modal */}
      <Modal
        isOpen={Boolean(transferMode)}
        onClose={() => setTransferMode(null)}
        title={
          transferMode === "move"
            ? `Move ${selectedPaths.size} item(s)`
            : `Copy ${selectedPaths.size} item(s)`
        }
      >
        <div className="space-y-4">
          <div className="text-xs text-content-muted">
            Destination:{" "}
            <span className="font-mono text-content-primary">
              /{transferTargetPath || ""}
            </span>
          </div>

          <div className="rounded-xl border border-border-default bg-surface max-h-60 overflow-y-auto divide-y divide-border-subtle">
            {transferPickerData?.parentPath !== null &&
              transferPickerData?.parentPath !== undefined && (
                <button
                  type="button"
                  onClick={() =>
                    void browseTransferPicker(transferPickerData.parentPath ?? "")
                  }
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-content-secondary hover:bg-surface-hover cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                  <span>.. (Parent Folder)</span>
                </button>
              )}

            {(transferPickerData?.directories ?? []).map((dir) => (
              <button
                key={dir.path}
                type="button"
                onClick={() => void browseTransferPicker(dir.path)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm text-content-primary hover:bg-surface-hover cursor-pointer"
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Folder className="h-4 w-4 text-accent shrink-0" />
                  <span className="truncate">{dir.name}</span>
                </span>
                <ChevronRight className="h-4 w-4 text-content-subtle shrink-0" />
              </button>
            ))}

            {(transferPickerData?.directories.length ?? 0) === 0 && (
              <div className="px-3 py-4 text-xs text-content-muted text-center">
                No subfolders here
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setTransferMode(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void handleTransferConfirm()}
            >
              {transferMode === "move" ? "Move Here" : "Copy Here"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* File Preview Lightbox */}
      <FilePreviewLightbox
        files={data?.files ?? []}
        activePath={previewPath}
        onClose={() => setPreviewPath(null)}
        onNavigate={(nextPath) => setPreviewPath(nextPath)}
        onDelete={(entry) => setDeleteConfirmPaths([entry.path])}
        suspendKeyboard={Boolean(
          deleteConfirmPaths || renameTarget || transferMode || mkdirOpen,
        )}
      />

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteConfirmPaths)}
        onClose={() => setDeleteConfirmPaths(null)}
        onConfirm={() => void handleDeleteConfirm()}
        title="Delete Permanently?"
        description={`This will permanently delete ${deleteConfirmPaths?.length ?? 0} selected item(s) from disk. This action cannot be undone.`}
        confirmLabel="Delete Permanently"
        isDestructive={true}
        isLoading={busy}
      />
    </div>
  );
};
