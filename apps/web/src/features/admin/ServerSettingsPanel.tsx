import React, { useEffect, useState } from "react";
import { Save, Sliders } from "lucide-react";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { Input } from "../../common/components/ui/Input";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { AdminTabHeader } from "./AdminTabHeader";

export const ServerSettingsPanel: React.FC = () => {
  const { success, error } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [appName, setAppName] = useState("PrivateDL");
  const [downloadConcurrency, setDownloadConcurrency] = useState(2);
  const [maxRetriesPerJob, setMaxRetriesPerJob] = useState(3);
  const [checkUpdatesEnabled, setCheckUpdatesEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const s = await api.settings.get();
        if (!active) return;
        setAppName(s.appName || "PrivateDL");
        setDownloadConcurrency(s.downloadConcurrency ?? 2);
        setMaxRetriesPerJob(s.maxRetriesPerJob ?? 3);
        setCheckUpdatesEnabled(Boolean(s.checkUpdatesEnabled));
      } catch {
        error("Failed to load server settings");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [error]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.settings.update({
        appName: appName.trim() || "PrivateDL",
        downloadConcurrency: Math.max(
          1,
          Math.min(16, Math.floor(Number(downloadConcurrency) || 2)),
        ),
        maxRetriesPerJob: Math.max(
          0,
          Math.min(10, Math.floor(Number(maxRetriesPerJob) || 3)),
        ),
        checkUpdatesEnabled,
      });
      setAppName(updated.appName);
      setDownloadConcurrency(updated.downloadConcurrency);
      setMaxRetriesPerJob(updated.maxRetriesPerJob);
      setCheckUpdatesEnabled(updated.checkUpdatesEnabled);
      success("Server settings saved");
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-6 sm:p-8 space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6 sm:p-8 space-y-6">
      <AdminTabHeader
        title={
          <>
            <Sliders className="h-5 w-5 text-accent" />
            <span>Server Settings</span>
          </>
        }
        description="Configure instance identity and background download worker concurrency."
      />

      <form onSubmit={handleSave} className="space-y-6">
        <Card className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
              Instance Name
            </label>
            <Input
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="PrivateDL"
              maxLength={50}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Download Worker Concurrency (1–16)
              </label>
              <Input
                type="number"
                min={1}
                max={16}
                value={downloadConcurrency}
                onChange={(e) => setDownloadConcurrency(Number(e.target.value))}
              />
              <p className="mt-1 text-xs text-content-muted">
                Maximum concurrent yt-dlp / gallery-dl child processes.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Max Retries Per Job (0–10)
              </label>
              <Input
                type="number"
                min={0}
                max={10}
                value={maxRetriesPerJob}
                onChange={(e) => setMaxRetriesPerJob(Number(e.target.value))}
              />
              <p className="mt-1 text-xs text-content-muted">
                Automatic retry attempts for transient network errors.
              </p>
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-border-default bg-surface p-4 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-content-primary">
                Check for Release Updates
              </div>
              <div className="text-xs text-content-muted">
                Periodically check GitHub Releases.
              </div>
            </div>
            <input
              type="checkbox"
              checked={checkUpdatesEnabled}
              onChange={(e) => setCheckUpdatesEnabled(e.target.checked)}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </label>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={saving}>
              <Save className="h-4 w-4" />
              <span>{saving ? "Saving..." : "Save Settings"}</span>
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
};
