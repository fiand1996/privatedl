import React, { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Cookie,
  ExternalLink,
  FolderOpen,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Trash2,
  Upload,
  User,
  Video,
} from "lucide-react";
import {
  BrowserProfile,
  DownloadEngine,
  SiteAuthMethod,
  SiteProxyPolicy,
  VideoQualityPreset,
  type SiteAuthPayload,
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
import { Textarea } from "../../common/components/ui/Textarea";

interface SitePreset {
  id: string;
  label: string;
  domains: string;
  defaultEngine: DownloadEngine;
  authMethod: SiteAuthMethod;
  extractor?: string;
  browserProfile?: BrowserProfile;
  oauthKind?: "pixiv" | "oauth2" | "oauth1";
}

const SITE_PRESETS: SitePreset[] = [
  {
    id: "pixiv",
    label: "Pixiv",
    domains: "pixiv.net",
    defaultEngine: DownloadEngine.GALLERYDL,
    authMethod: SiteAuthMethod.OAUTH,
    extractor: "pixiv",
    oauthKind: "pixiv",
  },
  {
    id: "youtube",
    label: "YouTube",
    domains: "youtube.com, youtu.be",
    defaultEngine: DownloadEngine.YTDLP,
    authMethod: SiteAuthMethod.NONE,
  },
  {
    id: "twitter",
    label: "X / Twitter",
    domains: "x.com, twitter.com",
    defaultEngine: DownloadEngine.AUTO,
    authMethod: SiteAuthMethod.COOKIES,
  },
  {
    id: "instagram",
    label: "Instagram",
    domains: "instagram.com",
    defaultEngine: DownloadEngine.AUTO,
    authMethod: SiteAuthMethod.COOKIES,
  },
  {
    id: "reddit",
    label: "Reddit",
    domains: "reddit.com, redd.it",
    defaultEngine: DownloadEngine.AUTO,
    authMethod: SiteAuthMethod.OAUTH,
    extractor: "reddit",
    oauthKind: "oauth2",
  },
  {
    id: "flickr",
    label: "Flickr",
    domains: "flickr.com",
    defaultEngine: DownloadEngine.GALLERYDL,
    authMethod: SiteAuthMethod.OAUTH,
    extractor: "flickr",
    oauthKind: "oauth1",
  },
  {
    id: "deviantart",
    label: "DeviantArt",
    domains: "deviantart.com",
    defaultEngine: DownloadEngine.GALLERYDL,
    authMethod: SiteAuthMethod.OAUTH,
    extractor: "deviantart",
    oauthKind: "oauth2",
  },
  {
    id: "custom",
    label: "Custom",
    domains: "",
    defaultEngine: DownloadEngine.AUTO,
    authMethod: SiteAuthMethod.NONE,
  },
];

function formatAuthMethodBadge(method: SiteAuthMethod) {
  switch (method) {
    case SiteAuthMethod.NONE:
      return null;
    case SiteAuthMethod.COOKIES:
      return (
        <Badge variant="info">
          <Cookie className="h-3 w-3 mr-1" />
          Cookies
        </Badge>
      );
    case SiteAuthMethod.OAUTH:
      return (
        <Badge variant="success">
          <KeyRound className="h-3 w-3 mr-1" />
          OAuth
        </Badge>
      );
    case SiteAuthMethod.USER_PASS:
      return (
        <Badge variant="warning">
          <User className="h-3 w-3 mr-1" />
          Login
        </Badge>
      );
    case SiteAuthMethod.HEADERS:
      return (
        <Badge variant="default">
          <Sliders className="h-3 w-3 mr-1" />
          Headers
        </Badge>
      );
  }
}

function formatVideoQualityLabel(preset: VideoQualityPreset): string {
  switch (preset) {
    case VideoQualityPreset.BEST_MP4:
      return "Best MP4";
    case VideoQualityPreset.P1080:
      return "1080p";
    case VideoQualityPreset.P720:
      return "720p";
    case VideoQualityPreset.AUDIO_ONLY:
      return "Audio Only";
    case VideoQualityPreset.BEST:
    default:
      return "Best";
  }
}

function parseHeadersText(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (key && val) {
      result[key] = val;
    }
  }
  return result;
}

const SELECT_CLASS =
  "w-full bg-surface border border-border-default rounded-[14px] px-3.5 py-2.5 text-sm text-content-primary transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50";

export const SiteProfilesView: React.FC = () => {
  const toast = useToast();

  const [profiles, setProfiles] = useState<SiteProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string>("pixiv");
  const [saving, setSaving] = useState(false);

  // Section 1: Identity & Routing
  const [name, setName] = useState("Pixiv");
  const [domainsText, setDomainsText] = useState("pixiv.net");
  const [defaultEngine, setDefaultEngine] = useState<DownloadEngine>(
    DownloadEngine.GALLERYDL,
  );

  // Section 2: General Options
  const [proxyPolicy, setProxyPolicy] = useState<SiteProxyPolicy>(
    SiteProxyPolicy.INHERIT,
  );
  const [defaultSubPath, setDefaultSubPath] = useState("");
  const [requestDelayText, setRequestDelayText] = useState("");

  // Section 3: Engine-Specific Options
  const [videoQuality, setVideoQuality] = useState<VideoQualityPreset>(
    VideoQualityPreset.BEST,
  );
  const [browserProfile, setBrowserProfile] = useState<BrowserProfile>(
    BrowserProfile.AUTO,
  );

  // Section 4: Authentication (Optional)
  const [authMethod, setAuthMethod] = useState<SiteAuthMethod>(
    SiteAuthMethod.OAUTH,
  );
  const [extractor, setExtractor] = useState("pixiv");

  // Secret payload inputs (blank when editing unless replacing)
  const [cookiesText, setCookiesText] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [accessTokenSecret, setAccessTokenSecret] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");

  // Pixiv OAuth PKCE helper state
  const [pixivStateId, setPixivStateId] = useState<string | null>(null);
  const [pixivAuthUrl, setPixivAuthUrl] = useState<string | null>(null);
  const [pixivCodeInput, setPixivCodeInput] = useState("");
  const [pixivBusy, setPixivBusy] = useState(false);

  const loadProfiles = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const list = await api.siteProfiles.list();
        setProfiles(list);
      } catch {
        if (!silent) toast.error("Failed to load site profiles");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadProfiles(false);
  }, [loadProfiles]);

  const resetSecrets = () => {
    setCookiesText("");
    setUsername("");
    setPassword("");
    setHeadersText("");
    setRefreshToken("");
    setAccessToken("");
    setAccessTokenSecret("");
    setClientId("");
    setClientSecret("");
    setPixivStateId(null);
    setPixivAuthUrl(null);
    setPixivCodeInput("");
  };

  const applyPreset = (preset: SitePreset) => {
    setActivePresetId(preset.id);
    if (!editingId) {
      setName(preset.id === "custom" ? "" : preset.label);
    }
    setDomainsText(preset.domains);
    setDefaultEngine(preset.defaultEngine);
    setProxyPolicy(SiteProxyPolicy.INHERIT);
    setDefaultSubPath("");
    setRequestDelayText("");
    setVideoQuality(VideoQualityPreset.BEST);
    setBrowserProfile(preset.browserProfile ?? BrowserProfile.AUTO);
    setAuthMethod(preset.authMethod);
    setExtractor(preset.extractor ?? "");
    resetSecrets();
  };

  const openCreateForm = () => {
    setEditingId(null);
    applyPreset(SITE_PRESETS[0]!);
    setFormOpen(true);
  };

  const openEditForm = (profile: SiteProfileRecord) => {
    setEditingId(profile.id);
    setActivePresetId("custom");
    setName(profile.name);
    setDomainsText(profile.domains.join(", "));
    setDefaultEngine(profile.defaultEngine);
    setProxyPolicy(profile.options.proxyPolicy);
    setDefaultSubPath(profile.options.defaultSubPath);
    setRequestDelayText(
      profile.options.requestDelaySeconds !== null
        ? String(profile.options.requestDelaySeconds)
        : "",
    );
    setVideoQuality(profile.options.videoQuality);
    setBrowserProfile(profile.options.browserProfile);
    setAuthMethod(profile.authMethod);
    setExtractor(profile.extractor ?? "");
    resetSecrets();
    setFormOpen(true);
  };

  const handleCookieFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setCookiesText(content);
      toast.success(`Loaded ${file.name}`);
    } catch {
      toast.error("Failed to read cookies file");
    } finally {
      e.target.value = "";
    }
  };

  const handleStartPixivOAuth = async () => {
    setPixivBusy(true);
    try {
      const res = await api.siteProfiles.startPixivOAuth();
      setPixivStateId(res.stateId);
      setPixivAuthUrl(res.authUrl);
      window.open(res.authUrl, "_blank", "noopener,noreferrer");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to start Pixiv OAuth",
      );
    } finally {
      setPixivBusy(false);
    }
  };

  const handleExchangePixivCode = async () => {
    if (!pixivStateId || !pixivCodeInput.trim()) {
      toast.error("Paste the Pixiv authorization code or callback URL first");
      return;
    }
    setPixivBusy(true);
    try {
      const res = await api.siteProfiles.exchangePixivOAuth({
        stateId: pixivStateId,
        code: pixivCodeInput.trim(),
      });
      setRefreshToken(res.refreshToken);
      if (res.accountName && (!name.trim() || name === "Pixiv")) {
        setName(`Pixiv (${res.accountName})`);
      }
      setPixivStateId(null);
      setPixivAuthUrl(null);
      setPixivCodeInput("");
      toast.success("Pixiv refresh token obtained — click Save to store it");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to exchange Pixiv code",
      );
    } finally {
      setPixivBusy(false);
    }
  };

  const buildAuthPayloadIfProvided = (): SiteAuthPayload | undefined => {
    switch (authMethod) {
      case SiteAuthMethod.NONE:
        return undefined;
      case SiteAuthMethod.COOKIES:
        return cookiesText.trim() ? { cookies: cookiesText.trim() } : undefined;
      case SiteAuthMethod.USER_PASS:
        return username.trim() || password
          ? { username: username.trim(), password }
          : undefined;
      case SiteAuthMethod.HEADERS: {
        const parsed = parseHeadersText(headersText);
        return Object.keys(parsed).length > 0 ? { headers: parsed } : undefined;
      }
      case SiteAuthMethod.OAUTH: {
        const p: SiteAuthPayload = {};
        if (refreshToken.trim()) p.refreshToken = refreshToken.trim();
        if (accessToken.trim()) p.accessToken = accessToken.trim();
        if (accessTokenSecret.trim()) {
          p.accessTokenSecret = accessTokenSecret.trim();
        }
        if (clientId.trim()) p.clientId = clientId.trim();
        if (clientSecret.trim()) p.clientSecret = clientSecret.trim();
        return Object.keys(p).length > 0 ? p : undefined;
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const domains = domainsText
      .split(/[\s,]+/)
      .map((d) => d.trim())
      .filter(Boolean);

    if (!name.trim()) {
      toast.error("Label name is required");
      return;
    }
    if (domains.length === 0) {
      toast.error("Enter at least one domain (e.g. pixiv.net)");
      return;
    }

    const parsedDelay =
      requestDelayText.trim() === ""
        ? null
        : Math.max(0, Math.min(60, Math.floor(Number(requestDelayText))));
    if (requestDelayText.trim() !== "" && !Number.isFinite(parsedDelay)) {
      toast.error("Request delay must be a number between 0 and 60 seconds");
      return;
    }

    const authPayload = buildAuthPayloadIfProvided();
    if (!editingId && authMethod !== SiteAuthMethod.NONE && !authPayload) {
      toast.error("Enter the authentication secret/token for the selected method");
      return;
    }

    const optionsPayload = {
      proxyPolicy,
      defaultSubPath: defaultSubPath.trim(),
      requestDelaySeconds: parsedDelay && parsedDelay > 0 ? parsedDelay : null,
      videoQuality,
      browserProfile,
    };

    setSaving(true);
    try {
      if (editingId) {
        const updated = await api.siteProfiles.update(editingId, {
          name: name.trim(),
          domains,
          defaultEngine,
          authMethod,
          extractor: extractor.trim() || null,
          options: optionsPayload,
          ...(authPayload ? { authPayload } : {}),
        });
        setProfiles((prev) =>
          prev.map((p) => (p.id === editingId ? updated : p)),
        );
        toast.success("Site profile updated");
      } else {
        const created = await api.siteProfiles.create({
          name: name.trim(),
          domains,
          defaultEngine,
          authMethod,
          extractor: extractor.trim() || null,
          options: optionsPayload,
          enabled: true,
          ...(authPayload ? { authPayload } : {}),
        });
        setProfiles((prev) => [created, ...prev]);
        toast.success("Site profile saved");
      }
      setFormOpen(false);
      setEditingId(null);
      resetSecrets();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save site profile",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (profile: SiteProfileRecord) => {
    try {
      const updated = await api.siteProfiles.update(profile.id, {
        enabled: !profile.enabled,
      });
      setProfiles((prev) =>
        prev.map((p) => (p.id === profile.id ? updated : p)),
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to toggle site profile",
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.siteProfiles.delete(id);
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      toast.success("Site profile deleted");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete site profile",
      );
    }
  };

  const showYtDlpOptions =
    defaultEngine === DownloadEngine.AUTO ||
    defaultEngine === DownloadEngine.YTDLP;
  const showGalleryDlOptions =
    defaultEngine === DownloadEngine.AUTO ||
    defaultEngine === DownloadEngine.GALLERYDL;

  const isPixivContext =
    authMethod === SiteAuthMethod.OAUTH &&
    (activePresetId === "pixiv" ||
      domainsText.toLowerCase().includes("pixiv.net") ||
      extractor.toLowerCase() === "pixiv");

  const isOAuth1Context =
    authMethod === SiteAuthMethod.OAUTH &&
    (activePresetId === "flickr" ||
      /flickr|tumblr|smugmug/i.test(`${domainsText} ${extractor}`));

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
            <SlidersHorizontal className="h-6 w-6 text-accent" />
            <span>Site Profiles</span>
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            Configure per-domain rules (engine, proxy policy, default folder, delay, quality, browser profile, and optional authentication) applied automatically to your downloads.
          </p>
        </div>

        <Button size="sm" onClick={openCreateForm} className="shrink-0">
          <Plus className="h-4 w-4" />
          <span>Add Site Profile</span>
        </Button>
      </div>

      {/* Add / Edit Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingId(null);
        }}
        title={editingId ? "Edit Site Profile" : "New Site Profile"}
        description="Automatically matched by domain whenever you download or run a scheduled watch."
        maxWidth="2xl"
      >
        <div className="space-y-5">
          {!editingId && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                Quick Presets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SITE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      activePresetId === preset.id
                        ? "border-accent bg-accent-subtle text-accent"
                        : "border-border-default bg-surface text-content-secondary hover:text-content-primary"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Section 1: Site & Routing */}
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                1. Site &amp; Routing
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Label
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. My Pixiv"
                    maxLength={80}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Default Engine
                  </label>
                  <select
                    value={defaultEngine}
                    onChange={(e) =>
                      setDefaultEngine(e.target.value as DownloadEngine)
                    }
                    className={SELECT_CLASS}
                  >
                    <option value={DownloadEngine.AUTO}>Auto Detect</option>
                    <option value={DownloadEngine.YTDLP}>
                      yt-dlp (Video / Audio)
                    </option>
                    <option value={DownloadEngine.GALLERYDL}>
                      gallery-dl (Images / Manga)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                  Domains
                </label>
                <Input
                  value={domainsText}
                  onChange={(e) => setDomainsText(e.target.value)}
                  placeholder="pixiv.net, youtube.com (comma-separated)"
                />
              </div>
            </div>

            {/* Section 2: General Options */}
            <div className="space-y-3 pt-3 border-t border-border-subtle">
              <div className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                2. General Options (All Engines)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Proxy Policy
                  </label>
                  <select
                    value={proxyPolicy}
                    onChange={(e) =>
                      setProxyPolicy(e.target.value as SiteProxyPolicy)
                    }
                    className={SELECT_CLASS}
                  >
                    <option value={SiteProxyPolicy.INHERIT}>
                      Inherit Global Setting
                    </option>
                    <option value={SiteProxyPolicy.DIRECT}>
                      Direct (Bypass Proxy)
                    </option>
                    <option value={SiteProxyPolicy.PROXY}>
                      Force Proxy Pool
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Request Delay (sec)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={60}
                    value={requestDelayText}
                    onChange={(e) => setRequestDelayText(e.target.value)}
                    placeholder="0 (default)"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                  Default Subfolder (Optional)
                </label>
                <Input
                  value={defaultSubPath}
                  onChange={(e) => setDefaultSubPath(e.target.value)}
                  placeholder="e.g. pixiv or youtube/channels"
                />
              </div>
            </div>

            {/* Section 3: Engine-Specific Options (Adaptive) */}
            <div className="space-y-3 pt-3 border-t border-border-subtle">
              <div className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                3. Engine-Specific Options
              </div>
              <div
                className={`grid grid-cols-1 ${
                  showYtDlpOptions && showGalleryDlOptions ? "sm:grid-cols-2" : ""
                } gap-3.5`}
              >
                {showYtDlpOptions && (
                  <div className="rounded-xl border border-border-default bg-surface/60 p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-content-primary">
                      yt-dlp Options
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                        Video Quality
                      </label>
                      <select
                        value={videoQuality}
                        onChange={(e) =>
                          setVideoQuality(e.target.value as VideoQualityPreset)
                        }
                        className={SELECT_CLASS}
                      >
                        <option value={VideoQualityPreset.BEST}>
                          Best Available (Auto)
                        </option>
                        <option value={VideoQualityPreset.BEST_MP4}>
                          Best MP4 (Compatible)
                        </option>
                        <option value={VideoQualityPreset.P1080}>
                          Max 1080p
                        </option>
                        <option value={VideoQualityPreset.P720}>
                          Max 720p
                        </option>
                        <option value={VideoQualityPreset.AUDIO_ONLY}>
                          Audio Only (MP3)
                        </option>
                      </select>
                    </div>
                  </div>
                )}

                {showGalleryDlOptions && (
                  <div className="rounded-xl border border-border-default bg-surface/60 p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-content-primary">
                      gallery-dl Options
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                        Browser Profile
                      </label>
                      <select
                        value={browserProfile}
                        onChange={(e) =>
                          setBrowserProfile(e.target.value as BrowserProfile)
                        }
                        className={SELECT_CLASS}
                      >
                        <option value={BrowserProfile.AUTO}>
                          Default (Auto)
                        </option>
                        <option value={BrowserProfile.FIREFOX}>Firefox</option>
                        <option value={BrowserProfile.CHROME}>Chrome</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Section 4: Authentication (Optional) */}
            <div className="space-y-3 pt-3 border-t border-border-subtle">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                  4. Authentication (Optional)
                </div>
                {authMethod !== SiteAuthMethod.NONE && (
                  <span className="text-xs text-content-muted flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-success" />
                    Encrypted with AES-256-GCM at rest
                  </span>
                )}
              </div>

              <div
                className={`grid grid-cols-1 ${
                  authMethod === SiteAuthMethod.OAUTH ? "sm:grid-cols-2" : ""
                } gap-3.5`}
              >
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Auth Method
                  </label>
                  <select
                    value={authMethod}
                    onChange={(e) =>
                      setAuthMethod(e.target.value as SiteAuthMethod)
                    }
                    className={SELECT_CLASS}
                  >
                    <option value={SiteAuthMethod.NONE}>
                      None (No Auth Required)
                    </option>
                    <option value={SiteAuthMethod.COOKIES}>
                      Cookies (Netscape cookies.txt)
                    </option>
                    <option value={SiteAuthMethod.OAUTH}>
                      OAuth / Refresh Token (Pixiv, Reddit, Flickr, DeviantArt)
                    </option>
                    <option value={SiteAuthMethod.USER_PASS}>
                      Username &amp; Password
                    </option>
                    <option value={SiteAuthMethod.HEADERS}>
                      Custom HTTP Headers
                    </option>
                  </select>
                </div>

                {authMethod === SiteAuthMethod.OAUTH && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                      Extractor Name (Optional)
                    </label>
                    <Input
                      value={extractor}
                      onChange={(e) => setExtractor(e.target.value)}
                      placeholder="Auto-detected from domain (e.g. pixiv)"
                    />
                  </div>
                )}
              </div>

              {editingId && authMethod !== SiteAuthMethod.NONE && (
                <p className="text-xs text-content-muted">
                  Leave secret fields blank to keep your existing encrypted auth unchanged.
                </p>
              )}

              {authMethod === SiteAuthMethod.COOKIES && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-content-muted">
                      Netscape cookies.txt Content
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload .txt</span>
                      <input
                        type="file"
                        accept=".txt,text/plain"
                        onChange={(e) => void handleCookieFileUpload(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <Textarea
                    rows={5}
                    value={cookiesText}
                    onChange={(e) => setCookiesText(e.target.value)}
                    placeholder="# Netscape HTTP Cookie File..."
                  />
                </div>
              )}

              {authMethod === SiteAuthMethod.USER_PASS && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                      Username / Email
                    </label>
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="username"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                      Password
                    </label>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                    />
                  </div>
                </div>
              )}

              {authMethod === SiteAuthMethod.HEADERS && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                    Headers (Header-Name: Value, one per line)
                  </label>
                  <Textarea
                    rows={4}
                    value={headersText}
                    onChange={(e) => setHeadersText(e.target.value)}
                    placeholder={
                      "Authorization: Bearer ...\nReferer: https://example.com/"
                    }
                  />
                </div>
              )}

              {authMethod === SiteAuthMethod.OAUTH && (
                <div className="space-y-4">
                  {isPixivContext && (
                    <div className="rounded-xl border border-border-default bg-surface p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-content-primary">
                            Pixiv OAuth2 Login Helper
                          </div>
                          <p className="text-xs text-content-muted">
                            1) Open Pixiv login &amp; sign in → 2) Open DevTools Network tab (or final callback URL) and copy the{" "}
                            <span className="font-mono">code=...</span> value → 3) Exchange for a refresh token.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleStartPixivOAuth()}
                          disabled={pixivBusy}
                        >
                          {pixivBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ExternalLink className="h-3.5 w-3.5" />
                          )}
                          <span>Open Pixiv Login</span>
                        </Button>
                      </div>

                      {pixivAuthUrl && (
                        <div className="space-y-2 pt-1">
                          <a
                            href={pixivAuthUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-accent hover:underline break-all block"
                          >
                            If the popup was blocked, click here to open Pixiv login
                          </a>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                              value={pixivCodeInput}
                              onChange={(e) =>
                                setPixivCodeInput(e.target.value)
                              }
                              placeholder="Paste callback URL (pixiv://...?code=...) or code"
                              className="flex-1"
                            />
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void handleExchangePixivCode()}
                              disabled={pixivBusy || !pixivCodeInput.trim()}
                            >
                              {pixivBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <KeyRound className="h-3.5 w-3.5" />
                              )}
                              <span>Exchange Code</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {!isOAuth1Context && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                          Refresh Token
                        </label>
                        <Input
                          type="password"
                          value={refreshToken}
                          onChange={(e) => setRefreshToken(e.target.value)}
                          placeholder="Paste refresh token (auto-filled by Pixiv helper)"
                        />
                      </div>
                    )}

                    {!isPixivContext && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                            Access Token{" "}
                            {isOAuth1Context ? "(Required)" : "(Optional)"}
                          </label>
                          <Input
                            type="password"
                            value={accessToken}
                            onChange={(e) => setAccessToken(e.target.value)}
                            placeholder="access_token"
                          />
                        </div>

                        {isOAuth1Context && (
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                              Access Token Secret
                            </label>
                            <Input
                              type="password"
                              value={accessTokenSecret}
                              onChange={(e) =>
                                setAccessTokenSecret(e.target.value)
                              }
                              placeholder="access_token_secret"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                            Client ID (Optional)
                          </label>
                          <Input
                            value={clientId}
                            onChange={(e) => setClientId(e.target.value)}
                            placeholder="client_id"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                            Client Secret (Optional)
                          </label>
                          <Input
                            type="password"
                            value={clientSecret}
                            onChange={(e) => setClientSecret(e.target.value)}
                            placeholder="client_secret"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFormOpen(false);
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
                      ? "Update Profile"
                      : "Save Profile"}
                </span>
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Profile List */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-content-muted">
          Your Site Profiles ({profiles.length})
        </h2>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : profiles.length === 0 ? (
          <EmptyState
            icon={<SlidersHorizontal className="h-6 w-6" />}
            title="No site profiles yet"
            description="Create per-domain rules for proxy routing, browser profiles, video quality, request delays, default folders, or encrypted site authentication."
            actionLabel="Add Site Profile"
            onAction={openCreateForm}
          />
        ) : (
          <div className="space-y-2.5">
            {profiles.map((profile) => (
              <Card
                key={profile.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-content-primary">
                      {profile.name}
                    </span>
                    <Badge variant={profile.enabled ? "success" : "default"}>
                      {profile.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                    {profile.defaultEngine !== DownloadEngine.AUTO && (
                      <Badge variant="default">{profile.defaultEngine}</Badge>
                    )}
                    {formatAuthMethodBadge(profile.authMethod)}
                    {profile.options.proxyPolicy === SiteProxyPolicy.DIRECT && (
                      <Badge variant="default">Direct (No Proxy)</Badge>
                    )}
                    {profile.options.proxyPolicy === SiteProxyPolicy.PROXY && (
                      <Badge variant="info">Force Proxy</Badge>
                    )}
                    {profile.options.browserProfile !== BrowserProfile.AUTO && (
                      <Badge variant="default">
                        browser:{profile.options.browserProfile}
                      </Badge>
                    )}
                    {profile.options.videoQuality !==
                      VideoQualityPreset.BEST && (
                      <Badge variant="default">
                        <Video className="h-3 w-3 mr-1" />
                        {formatVideoQualityLabel(profile.options.videoQuality)}
                      </Badge>
                    )}
                    {profile.options.requestDelaySeconds !== null && (
                      <Badge variant="default">
                        <Clock className="h-3 w-3 mr-1" />
                        {profile.options.requestDelaySeconds}s delay
                      </Badge>
                    )}
                    {profile.options.defaultSubPath && (
                      <Badge variant="default">
                        <FolderOpen className="h-3 w-3 mr-1" />/
                        {profile.options.defaultSubPath}
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {profile.domains.map((domain) => (
                      <span
                        key={domain}
                        className="inline-flex items-center gap-1 rounded-lg bg-surface px-2 py-0.5 text-xs font-mono text-content-secondary border border-border-default"
                      >
                        <Globe className="h-3 w-3 text-content-muted" />
                        {domain}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-content-muted">
                    {profile.authMethod !== SiteAuthMethod.NONE && (
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" />
                        {profile.configuredAuthFields.join(", ") || "Encrypted"}
                      </span>
                    )}
                    {profile.extractor && (
                      <span className="font-mono">
                        extractor:{profile.extractor}
                      </span>
                    )}
                    {profile.lastUsedAt && (
                      <span>
                        Last used:{" "}
                        {new Date(profile.lastUsedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleToggleEnabled(profile)}
                  >
                    {profile.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEditForm(profile)}
                    title="Edit profile"
                  >
                    <Pencil className="h-4 w-4 text-content-muted" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDelete(profile.id)}
                    title="Delete profile"
                  >
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
