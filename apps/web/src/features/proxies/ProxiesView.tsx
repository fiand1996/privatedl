import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock,
  Globe,
  HelpCircle,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Save,
  Settings,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import {
  ProxyHealthStatus,
  ProxyRotationStrategy,
  type ProxyRecord,
  type ProxyRoutingConfig,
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
import { Textarea } from "../../common/components/ui/Textarea";

function isInCooldown(proxy: ProxyRecord): boolean {
  if (!proxy.cooldownUntil) return false;
  return Date.parse(proxy.cooldownUntil) > Date.now();
}

function renderHealthBadge(proxy: ProxyRecord) {
  if (isInCooldown(proxy)) {
    return (
      <Badge variant="warning">
        <Clock className="h-3 w-3 mr-1" />
        Cooldown
      </Badge>
    );
  }
  switch (proxy.status) {
    case ProxyHealthStatus.HEALTHY:
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Healthy
        </Badge>
      );
    case ProxyHealthStatus.UNHEALTHY:
      return (
        <Badge variant="danger">
          <XCircle className="h-3 w-3 mr-1" />
          Unhealthy
        </Badge>
      );
    case ProxyHealthStatus.UNKNOWN:
    default:
      return (
        <Badge variant="default">
          <HelpCircle className="h-3 w-3 mr-1" />
          Untested
        </Badge>
      );
  }
}

export const ProxiesView: React.FC = () => {
  const { success, error } = useToast();

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<ProxyRoutingConfig>({
    enabled: false,
    rotationStrategy: ProxyRotationStrategy.ROUND_ROBIN,
    cooldownMinutes: 5,
  });
  const [proxies, setProxies] = useState<ProxyRecord[]>([]);

  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Modal state
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Add / Bulk import form state
  const [addMode, setAddMode] = useState<"single" | "bulk">("single");
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [adding, setAdding] = useState(false);

  // Edit inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.proxies.list();
        setConfig(res.config);
        setProxies(res.proxies);
      } catch {
        if (!silent) error("Failed to load proxies");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [error],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleToggleMasterEnabled = async (nextEnabled: boolean) => {
    const previous = config.enabled;
    setConfig((prev) => ({ ...prev, enabled: nextEnabled }));
    setTogglingMaster(true);
    try {
      const updated = await api.proxies.updateConfig({ enabled: nextEnabled });
      setConfig(updated);
      success(
        updated.enabled
          ? "Proxy routing enabled for your downloads"
          : "Proxy routing disabled",
      );
    } catch (err: unknown) {
      setConfig((prev) => ({ ...prev, enabled: previous }));
      error(err instanceof Error ? err.message : "Failed to update proxy routing");
    } finally {
      setTogglingMaster(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const updated = await api.proxies.updateConfig({
        enabled: config.enabled,
        rotationStrategy: config.rotationStrategy,
        cooldownMinutes: Math.max(
          1,
          Math.min(1440, Math.floor(Number(config.cooldownMinutes) || 5)),
        ),
      });
      setConfig(updated);
      setConfigModalOpen(false);
      success("Proxy routing configuration saved");
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to save proxy config");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) {
      error("Proxy URL is required");
      return;
    }
    setAdding(true);
    try {
      const created = await api.proxies.create({
        name: newName.trim() || undefined,
        url: newUrl.trim(),
        enabled: true,
      });
      setProxies((prev) => [...prev, created]);
      setNewName("");
      setNewUrl("");
      setAddModalOpen(false);
      success("Proxy added");
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to add proxy");
    } finally {
      setAdding(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const urls = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (urls.length === 0) {
      error("Paste at least one proxy URL");
      return;
    }
    setAdding(true);
    try {
      const res = await api.proxies.bulkCreate({ urls, enabled: true });
      setProxies((prev) => [...prev, ...res.proxies]);
      setBulkText("");
      setAddModalOpen(false);
      success(
        `Imported ${res.createdCount} proxy${res.createdCount === 1 ? "" : " entries"}${
          res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : ""
        }`,
      );
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to import proxies");
    } finally {
      setAdding(false);
    }
  };

  const handleToggleEnabled = async (proxy: ProxyRecord) => {
    try {
      const updated = await api.proxies.update(proxy.id, {
        enabled: !proxy.enabled,
      });
      setProxies((prev) => prev.map((p) => (p.id === proxy.id ? updated : p)));
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to update proxy");
    }
  };

  const startEdit = (proxy: ProxyRecord) => {
    setEditingId(proxy.id);
    setEditName(proxy.name ?? "");
    setEditUrl("");
  };

  const handleSaveEdit = async (id: string) => {
    setSavingEdit(true);
    try {
      const updated = await api.proxies.update(id, {
        name: editName.trim() || null,
        ...(editUrl.trim() ? { url: editUrl.trim() } : {}),
      });
      setProxies((prev) => prev.map((p) => (p.id === id ? updated : p)));
      setEditingId(null);
      success("Proxy updated");
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to update proxy");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.proxies.delete(id);
      setProxies((prev) => prev.filter((p) => p.id !== id));
      success("Proxy deleted");
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to delete proxy");
    }
  };

  const handleTestOne = async (id: string) => {
    setTestingId(id);
    try {
      const res = await api.proxies.testOne(id);
      setProxies((prev) => prev.map((p) => (p.id === id ? res.proxy : p)));
      if (res.ok) {
        success(
          `Proxy healthy${res.exitIp ? ` · IP ${res.exitIp}` : ""}${
            res.latencyMs !== null ? ` (${res.latencyMs}ms)` : ""
          }`,
        );
      } else {
        error(res.error || "Proxy health check failed");
      }
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to test proxy");
    } finally {
      setTestingId(null);
    }
  };

  const handleTestAll = async () => {
    setTestingAll(true);
    try {
      const res = await api.proxies.testAll();
      await loadData(true);
      success(
        `Tested ${res.testedCount} proxies: ${res.healthyCount} healthy, ${res.unhealthyCount} unhealthy`,
      );
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : "Failed to test proxies");
    } finally {
      setTestingAll(false);
    }
  };

  const enabledCount = proxies.filter((p) => p.enabled).length;
  const healthyCount = proxies.filter(
    (p) => p.enabled && p.status === ProxyHealthStatus.HEALTHY && !isInCooldown(p),
  ).length;

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
            <Globe className="h-6 w-6 text-accent" />
            <span>Proxies</span>
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            Personal rotating HTTP/SOCKS proxies for your downloads with health checks and automatic cooldown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setConfigModalOpen(true)}
            title={
              config.enabled
                ? `Routing On (${healthyCount}/${enabledCount} healthy) — Click to configure`
                : "Routing Off — Click to configure"
            }
            aria-label="Routing & Rotation Settings"
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                config.enabled ? "bg-success" : "bg-content-muted"
              }`}
            />
            <Settings className="h-4 w-4" />
            <span>
              {config.enabled ? `${healthyCount}/${enabledCount}` : "Off"}
            </span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleTestAll()}
            disabled={testingAll || enabledCount === 0}
          >
            {testingAll ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Activity className="h-4 w-4" />
            )}
            <span>{testingAll ? "Testing..." : "Test All Enabled"}</span>
          </Button>
          <Button size="sm" onClick={() => setAddModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Add Proxies</span>
          </Button>
        </div>
      </div>

      {/* Proxy Pool List */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-content-muted">
          Proxy Pool ({proxies.length})
        </h2>

        {proxies.length === 0 ? (
          <EmptyState
            icon={<Globe className="h-6 w-6" />}
            title="No proxies configured"
            description="Add one or more HTTP/SOCKS proxies to enable proxy rotation for your downloads."
            actionLabel="Add Proxies"
            onAction={() => setAddModalOpen(true)}
          />
        ) : (
          <div className="space-y-2.5">
            {proxies.map((proxy) => {
              const isEditing = editingId === proxy.id;
              const isTesting = testingId === proxy.id;

              return (
                <Card key={proxy.id} className="p-4 space-y-3">
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                      <div className="sm:col-span-3">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Label (optional)"
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <Input
                          value={editUrl}
                          onChange={(e) => setEditUrl(e.target.value)}
                          placeholder="Leave blank to keep existing URL"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => void handleSaveEdit(proxy.id)}
                          disabled={savingEdit}
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {renderHealthBadge(proxy)}
                          <Badge variant={proxy.enabled ? "info" : "default"}>
                            {proxy.enabled ? "Enabled" : "Disabled"}
                          </Badge>
                          {proxy.name && (
                            <span className="text-sm font-semibold text-content-primary">
                              {proxy.name}
                            </span>
                          )}
                          {proxy.lastExitIp && (
                            <span className="text-xs font-mono text-content-muted">
                              Exit IP: {proxy.lastExitIp}
                            </span>
                          )}
                          {proxy.lastLatencyMs !== null && (
                            <span className="text-xs font-mono text-content-muted">
                              {proxy.lastLatencyMs}ms
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs font-mono text-content-secondary truncate">
                          {proxy.hasCredentials && (
                            <Lock className="h-3 w-3 shrink-0 text-content-muted" />
                          )}
                          <span className="truncate">{proxy.url}</span>
                        </div>

                        {proxy.lastError && (
                          <p className="text-xs text-danger line-clamp-2">
                            {proxy.lastError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleTestOne(proxy.id)}
                          disabled={isTesting}
                          title="Test proxy connectivity & exit IP"
                        >
                          {isTesting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Activity className="h-3.5 w-3.5" />
                          )}
                          <span>Test</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleToggleEnabled(proxy)}
                        >
                          {proxy.enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => startEdit(proxy)}
                          title="Edit proxy"
                        >
                          <Pencil className="h-4 w-4 text-content-muted" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleDelete(proxy.id)}
                          title="Delete proxy"
                        >
                          <Trash2 className="h-4 w-4 text-danger" />
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Routing & Rotation Modal */}
      <Modal
        isOpen={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        title="Routing & Rotation"
        description="Configure how active proxies are selected and rotated for downloads."
        maxWidth="lg"
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={config.enabled ? "success" : "default"}>
              {config.enabled ? "Routing Enabled" : "Routing Disabled"}
            </Badge>
            <Badge variant="default">
              {healthyCount}/{enabledCount} active healthy
            </Badge>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-border-default bg-surface p-3.5 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-content-primary">
                Enable Proxy Routing for Downloads
              </div>
              <div className="text-xs text-content-muted">
                Pass an active proxy via --proxy to yt-dlp and gallery-dl and rotate across your jobs &amp; retries. Saved automatically.
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              disabled={togglingMaster}
              onChange={(e) => void handleToggleMasterEnabled(e.target.checked)}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Rotation Strategy
              </label>
              <select
                value={config.rotationStrategy}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    rotationStrategy: e.target.value as ProxyRotationStrategy,
                  }))
                }
                className="w-full rounded-xl border border-border-default bg-surface px-3 py-2 text-sm text-content-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                <option value={ProxyRotationStrategy.ROUND_ROBIN}>
                  Round Robin (cycle sequentially)
                </option>
                <option value={ProxyRotationStrategy.RANDOM}>
                  Random (random healthy proxy)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Failure Cooldown (minutes)
              </label>
              <Input
                type="number"
                min={1}
                max={1440}
                value={config.cooldownMinutes}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    cooldownMinutes: Number(e.target.value),
                  }))
                }
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setConfigModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={savingConfig}>
              <Save className="h-4 w-4" />
              <span>{savingConfig ? "Saving..." : "Save Routing Config"}</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Bulk Import Proxies Modal */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Proxies"
        description="Add a single HTTP/SOCKS proxy or bulk import a list of proxy URLs."
        maxWidth="xl"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-end">
            <div className="flex items-center gap-1 rounded-xl border border-border-default bg-surface p-1">
              <button
                type="button"
                onClick={() => setAddMode("single")}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  addMode === "single"
                    ? "bg-accent/15 text-accent"
                    : "text-content-muted hover:text-content-primary"
                }`}
              >
                Single
              </button>
              <button
                type="button"
                onClick={() => setAddMode("bulk")}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  addMode === "bulk"
                    ? "bg-accent/15 text-accent"
                    : "text-content-muted hover:text-content-primary"
                }`}
              >
                Bulk Import
              </button>
            </div>
          </div>

          {addMode === "single" ? (
            <form onSubmit={handleAddSingle} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Label (optional)
                  </label>
                  <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. SG-1"
                    maxLength={80}
                  />
                </div>
                <div className="sm:col-span-8">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Proxy URL
                  </label>
                  <Input
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="socks5h://user:pass@proxy.example.com:1080"
                    autoFocus
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAddModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={adding}>
                  <Plus className="h-4 w-4" />
                  <span>{adding ? "Adding..." : "Add Proxy"}</span>
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBulkImport} className="space-y-4">
              <div>
                <Textarea
                  rows={5}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={
                    "http://127.0.0.1:8080\nsocks5h://user:pass@sg1.example.com:1080\nsocks5h://user:pass@jp1.example.com:1080"
                  }
                  autoFocus
                />
                <p className="text-xs text-content-muted mt-1.5">
                  One URL per line (http, https, socks4, socks4a, socks5, socks5h). Duplicates are skipped.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAddModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={adding}>
                  <Upload className="h-4 w-4" />
                  <span>{adding ? "Importing..." : "Import List"}</span>
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
};
