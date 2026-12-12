import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock,
  ExternalLink,
  Eye,
  Pause,
  Pencil,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  DownloadEngine,
  type DownloadWatchRecord,
  type SiteProfileRecord,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import {
  matchSiteProfilesForUrl,
  summarizeSiteProfileTags,
} from "../site-profiles/site-profile-utils";

const INTERVAL_OPTIONS = [
  { minutes: 60, label: "Every 1 hour" },
  { minutes: 180, label: "Every 3 hours" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Every 24 hours" },
  { minutes: 10080, label: "Every 7 days" },
];

function formatInterval(minutes: number): string {
  const matched = INTERVAL_OPTIONS.find((o) => o.minutes === minutes);
  if (matched) return matched.label;
  if (minutes >= 1440 && minutes % 1440 === 0) {
    return `Every ${minutes / 1440}d`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    return `Every ${minutes / 60}h`;
  }
  return `Every ${minutes}m`;
}

export const WatchesView: React.FC = () => {
  const toast = useToast();

  const [watches, setWatches] = useState<DownloadWatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [engine, setEngine] = useState<DownloadEngine>(DownloadEngine.AUTO);
  const [targetSubPath, setTargetSubPath] = useState("");
  const [intervalMinutes, setIntervalMinutes] = useState(360);
  const [saving, setSaving] = useState(false);
  const [siteProfiles, setSiteProfiles] = useState<SiteProfileRecord[]>([]);

  const matchedProfiles = useMemo(
    () => matchSiteProfilesForUrl(siteProfiles, url),
    [siteProfiles, url],
  );

  const loadWatches = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const list = await api.watches.list();
        setWatches(list);
      } catch {
        if (!silent) toast.error("Failed to load scheduled watches");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadWatches(false);
  }, [loadWatches]);

  useEffect(() => {
    void api.siteProfiles
      .list()
      .then(setSiteProfiles)
      .catch(() => {});
  }, []);

  const openCreateModal = () => {
    setEditingId(null);
    setName("");
    setUrl("");
    setEngine(DownloadEngine.AUTO);
    setTargetSubPath("");
    setIntervalMinutes(360);
    setModalOpen(true);
  };

  const openEditModal = (watch: DownloadWatchRecord) => {
    setEditingId(watch.id);
    setName(watch.name);
    setUrl(watch.url);
    setEngine(watch.engine);
    setTargetSubPath(watch.targetSubPath);
    setIntervalMinutes(watch.intervalMinutes);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) {
      toast.error("Name and URL are required");
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const updated = await api.watches.update(editingId, {
          name: name.trim(),
          url: url.trim(),
          engine,
          targetSubPath: targetSubPath.trim(),
          intervalMinutes,
        });
        setWatches((prev) =>
          prev.map((w) => (w.id === editingId ? updated : w)),
        );
        toast.success("Scheduled watch updated");
      } else {
        const created = await api.watches.create({
          name: name.trim(),
          url: url.trim(),
          engine,
          targetSubPath: targetSubPath.trim(),
          intervalMinutes,
        });
        setWatches((prev) => [created, ...prev]);
        toast.success("Scheduled watch created");
      }
      setModalOpen(false);
      setEditingId(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save watch");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (watch: DownloadWatchRecord) => {
    try {
      const updated = await api.watches.update(watch.id, {
        enabled: !watch.enabled,
      });
      setWatches((prev) =>
        prev.map((w) => (w.id === watch.id ? updated : w)),
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update watch",
      );
    }
  };

  const handleRunNow = async (watch: DownloadWatchRecord) => {
    setRunningId(watch.id);
    try {
      const res = await api.watches.runNow(watch.id);
      setWatches((prev) =>
        prev.map((w) => (w.id === watch.id ? res.watch : w)),
      );
      toast.success(`Queued sync job for "${watch.name}"`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to run watch");
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.watches.delete(id);
      setWatches((prev) => prev.filter((w) => w.id !== id));
      toast.success("Watch deleted");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete watch",
      );
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
            <Eye className="h-6 w-6 text-accent" />
            <span>Watchlist</span>
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            Automatically check playlists, channels, and artist pages on a schedule. Existing items are skipped via archive.
          </p>
        </div>

        <Button size="sm" onClick={openCreateModal} className="shrink-0">
          <Plus className="h-4 w-4" />
          <span>Add Watch</span>
        </Button>
      </div>

      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-content-muted">
          Scheduled Sources ({watches.length})
        </h2>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : watches.length === 0 ? (
          <EmptyState
            icon={<Eye className="h-6 w-6" />}
            title="No scheduled watches yet"
            description="Add a playlist, channel, or artist URL to automatically download new releases on your chosen interval."
            actionLabel="Add Watch"
            onAction={openCreateModal}
          />
        ) : (
          <div className="space-y-2.5">
            {watches.map((watch) => (
              <Card
                key={watch.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={watch.enabled ? "success" : "default"}>
                      {watch.enabled ? "Active" : "Paused"}
                    </Badge>
                    <Badge variant="default">{watch.engine}</Badge>
                    <Badge variant="info">
                      <Clock className="h-3 w-3 mr-1" />
                      {formatInterval(watch.intervalMinutes)}
                    </Badge>
                    {watch.targetSubPath && (
                      <span className="text-xs font-mono text-content-muted">
                        /{watch.targetSubPath}
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-content-primary truncate">
                    {watch.name}
                  </p>
                  <p className="text-xs text-content-muted truncate">
                    {watch.url}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-content-muted">
                    <span>
                      Last run:{" "}
                      {watch.lastRunAt
                        ? new Date(watch.lastRunAt).toLocaleString()
                        : "Never"}
                    </span>
                    {watch.enabled && watch.nextRunAt && (
                      <span>
                        Next run: {new Date(watch.nextRunAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRunNow(watch)}
                    disabled={runningId === watch.id}
                    title="Run sync now"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{runningId === watch.id ? "Running..." : "Run"}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleToggleEnabled(watch)}
                  >
                    {watch.enabled ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Resume</span>
                      </>
                    )}
                  </Button>
                  <a
                    href={watch.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors"
                    title="Open source URL"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEditModal(watch)}
                    title="Edit watch"
                  >
                    <Pencil className="h-4 w-4 text-content-muted" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDelete(watch.id)}
                    title="Delete watch"
                  >
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingId(null);
        }}
        title={editingId ? "Edit Scheduled Watch" : "New Scheduled Watch"}
        description="Monitor a URL on a recurring interval. Already downloaded items are skipped automatically."
        maxWidth="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Label
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Favorite Artist"
                maxLength={120}
                autoFocus
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Check Interval
              </label>
              <select
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                className="w-full bg-surface border border-border-default rounded-[14px] px-3.5 py-2.5 text-sm text-content-primary transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50"
              >
                {INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.minutes} value={opt.minutes}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
              Source URL
            </label>
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://www.youtube.com/@channel/videos"
            />
          </div>

          {matchedProfiles.length > 0 && (
            <div className="rounded-xl border border-border-default bg-surface p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-content-primary">
                <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
                <span>
                  Matched Site{" "}
                  {matchedProfiles.length === 1 ? "Profile" : "Profiles"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {matchedProfiles.map((p) => {
                  const tags = summarizeSiteProfileTags(p);
                  return (
                    <Badge key={p.id} variant="info">
                      {p.name}
                      {tags.length > 0 ? ` · ${tags.join(" · ")}` : ""}
                    </Badge>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Engine
              </label>
              <select
                value={engine}
                onChange={(e) => setEngine(e.target.value as DownloadEngine)}
                className="w-full bg-surface border border-border-default rounded-[14px] px-3.5 py-2.5 text-sm text-content-primary transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50"
              >
                <option value={DownloadEngine.AUTO}>
                  Auto (Site Profile / Detect)
                </option>
                <option value={DownloadEngine.YTDLP}>
                  yt-dlp (Video / Audio)
                </option>
                <option value={DownloadEngine.GALLERYDL}>
                  gallery-dl (Images / Manga)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Target Subfolder (Optional)
              </label>
              <Input
                value={targetSubPath}
                onChange={(e) => setTargetSubPath(e.target.value)}
                placeholder="Blank uses Site Profile default or root"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setModalOpen(false);
                setEditingId(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-4 w-4" />
              <span>
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Watch"
                    : "Save Watch"}
              </span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
