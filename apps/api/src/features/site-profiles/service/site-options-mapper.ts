import {
  BROWSER_PROFILES,
  BrowserProfile,
  SITE_PROXY_POLICIES,
  SiteProxyPolicy,
  VIDEO_QUALITY_PRESETS,
  VideoQualityPreset,
  type SiteProfileOptions,
  type SiteProfileOptionsInput,
} from "@repo/contracts";

export const DEFAULT_SITE_PROFILE_OPTIONS: SiteProfileOptions = {
  proxyPolicy: SiteProxyPolicy.INHERIT,
  defaultSubPath: "",
  requestDelaySeconds: null,
  videoQuality: VideoQualityPreset.BEST,
  browserProfile: BrowserProfile.AUTO,
};

function normalizeSubPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").trim();
  if (!cleaned) return "";
  const segments = cleaned.split("/").filter(Boolean);
  if (segments.some((s) => s === "." || s === "..")) return "";
  return segments.join("/");
}

function normalizeDelay(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(0, Math.min(60, Math.floor(num)));
  return clamped > 0 ? clamped : null;
}

export function normalizeSiteProfileOptions(
  raw: SiteProfileOptionsInput | Record<string, unknown> | null | undefined,
  base: SiteProfileOptions = DEFAULT_SITE_PROFILE_OPTIONS,
): SiteProfileOptions {
  if (!raw || typeof raw !== "object") {
    return { ...base };
  }

  const obj = raw as Record<string, unknown>;

  const proxyPolicy =
    typeof obj.proxyPolicy === "string" &&
    (SITE_PROXY_POLICIES as readonly string[]).includes(obj.proxyPolicy)
      ? (obj.proxyPolicy as SiteProxyPolicy)
      : base.proxyPolicy;

  const defaultSubPath =
    obj.defaultSubPath !== undefined
      ? normalizeSubPath(obj.defaultSubPath)
      : base.defaultSubPath;

  const requestDelaySeconds =
    obj.requestDelaySeconds !== undefined
      ? normalizeDelay(obj.requestDelaySeconds)
      : base.requestDelaySeconds;

  const videoQuality =
    typeof obj.videoQuality === "string" &&
    (VIDEO_QUALITY_PRESETS as readonly string[]).includes(obj.videoQuality)
      ? (obj.videoQuality as VideoQualityPreset)
      : base.videoQuality;

  const browserProfile =
    typeof obj.browserProfile === "string" &&
    (BROWSER_PROFILES as readonly string[]).includes(obj.browserProfile)
      ? (obj.browserProfile as BrowserProfile)
      : base.browserProfile;

  return {
    proxyPolicy,
    defaultSubPath,
    requestDelaySeconds,
    videoQuality,
    browserProfile,
  };
}

export function parseSiteProfileOptionsJson(rawJson: string): SiteProfileOptions {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object") {
      return normalizeSiteProfileOptions(parsed as Record<string, unknown>);
    }
  } catch {
    // fallback to defaults
  }
  return { ...DEFAULT_SITE_PROFILE_OPTIONS };
}

/**
 * Merges options from matched Site Profiles ordered by highest domain specificity first.
 * The first non-default value wins for each option field.
 */
export function mergeSiteProfileOptions(
  orderedOptions: SiteProfileOptions[],
): SiteProfileOptions {
  const merged: SiteProfileOptions = { ...DEFAULT_SITE_PROFILE_OPTIONS };

  for (const opt of orderedOptions) {
    if (
      merged.proxyPolicy === SiteProxyPolicy.INHERIT &&
      opt.proxyPolicy !== SiteProxyPolicy.INHERIT
    ) {
      merged.proxyPolicy = opt.proxyPolicy;
    }
    if (!merged.defaultSubPath && opt.defaultSubPath) {
      merged.defaultSubPath = opt.defaultSubPath;
    }
    if (
      merged.requestDelaySeconds === null &&
      opt.requestDelaySeconds !== null &&
      opt.requestDelaySeconds > 0
    ) {
      merged.requestDelaySeconds = opt.requestDelaySeconds;
    }
    if (
      merged.videoQuality === VideoQualityPreset.BEST &&
      opt.videoQuality !== VideoQualityPreset.BEST
    ) {
      merged.videoQuality = opt.videoQuality;
    }
    if (
      merged.browserProfile === BrowserProfile.AUTO &&
      opt.browserProfile !== BrowserProfile.AUTO
    ) {
      merged.browserProfile = opt.browserProfile;
    }
  }

  return merged;
}

export interface MappedYtDlpOptions {
  args: string[];
  summary: string[];
}

/**
 * Translates SiteProfileOptions into yt-dlp CLI arguments.
 * Adding a new yt-dlp option only requires extending SiteProfileOptions and adding a branch here.
 */
export function mapSiteOptionsToYtDlp(
  options: SiteProfileOptions,
): MappedYtDlpOptions {
  const args: string[] = [];
  const summary: string[] = [];

  switch (options.videoQuality) {
    case VideoQualityPreset.BEST_MP4:
      args.push(
        "-f",
        "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
        "--merge-output-format",
        "mp4",
      );
      summary.push("quality:best-mp4");
      break;
    case VideoQualityPreset.P1080:
      args.push("-f", "bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b");
      summary.push("quality:1080p");
      break;
    case VideoQualityPreset.P720:
      args.push("-f", "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b");
      summary.push("quality:720p");
      break;
    case VideoQualityPreset.AUDIO_ONLY:
      args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
      summary.push("quality:audio-only");
      break;
    case VideoQualityPreset.BEST:
    default:
      break;
  }

  if (options.requestDelaySeconds && options.requestDelaySeconds > 0) {
    const secs = String(options.requestDelaySeconds);
    args.push("--sleep-requests", secs, "--sleep-interval", secs);
    summary.push(`delay:${secs}s`);
  }

  // Note: yt-dlp --impersonate requires optional curl_cffi; ready to wire options.browserProfile here once bundled.

  return { args, summary };
}

export interface MappedGalleryDlOptions {
  args: string[];
  extractorConfig: Record<string, unknown>;
  summary: string[];
}

/**
 * Translates SiteProfileOptions into gallery-dl CLI arguments & extractor config.
 * Adding a new gallery-dl option only requires extending SiteProfileOptions and adding a branch here.
 */
export function mapSiteOptionsToGalleryDl(
  options: SiteProfileOptions,
): MappedGalleryDlOptions {
  const args: string[] = [];
  const extractorConfig: Record<string, unknown> = {};
  const summary: string[] = [];

  if (options.browserProfile && options.browserProfile !== BrowserProfile.AUTO) {
    args.push("--option", `browser=${options.browserProfile}`);
    summary.push(`browser:${options.browserProfile}`);
  }

  if (options.requestDelaySeconds && options.requestDelaySeconds > 0) {
    extractorConfig["sleep-request"] = options.requestDelaySeconds;
    summary.push(`delay:${options.requestDelaySeconds}s`);
  }

  return { args, extractorConfig, summary };
}
