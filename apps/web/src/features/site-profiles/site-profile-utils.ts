import {
  BrowserProfile,
  DownloadEngine,
  SiteAuthMethod,
  SiteProxyPolicy,
  VideoQualityPreset,
  type SiteProfileRecord,
} from "@repo/contracts";

function domainMatchesHostname(domain: string, hostname: string): number {
  const cleanHost = hostname.toLowerCase().replace(/^www\./, "");
  const cleanDomain = domain.toLowerCase().replace(/^www\./, "");
  if (cleanHost === cleanDomain) return cleanDomain.length + 1000;
  if (cleanHost.endsWith(`.${cleanDomain}`)) return cleanDomain.length;
  return 0;
}

export function matchSiteProfilesForUrl(
  profiles: SiteProfileRecord[],
  rawUrl: string,
): SiteProfileRecord[] {
  let hostname: string;
  try {
    hostname = new URL(rawUrl.trim()).hostname;
  } catch {
    return [];
  }

  const scored: Array<{ profile: SiteProfileRecord; score: number }> = [];
  for (const profile of profiles) {
    if (!profile.enabled) continue;
    let best = 0;
    for (const domain of profile.domains) {
      best = Math.max(best, domainMatchesHostname(domain, hostname));
    }
    if (best > 0) {
      scored.push({ profile, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.profile);
}

export function matchSiteProfilesForUrls(
  profiles: SiteProfileRecord[],
  urlsText: string,
): SiteProfileRecord[] {
  const urls = urlsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^https?:\/\//i.test(line));

  const seen = new Map<string, SiteProfileRecord>();
  for (const url of urls) {
    for (const profile of matchSiteProfilesForUrl(profiles, url)) {
      if (!seen.has(profile.id)) {
        seen.set(profile.id, profile);
      }
    }
  }
  return Array.from(seen.values());
}

export function summarizeSiteProfileTags(profile: SiteProfileRecord): string[] {
  const tags: string[] = [];
  if (profile.defaultEngine !== DownloadEngine.AUTO) {
    tags.push(profile.defaultEngine);
  }
  if (profile.authMethod !== SiteAuthMethod.NONE) {
    tags.push(profile.authMethod.replace("_", " "));
  }
  if (profile.options.proxyPolicy === SiteProxyPolicy.DIRECT) {
    tags.push("direct");
  } else if (profile.options.proxyPolicy === SiteProxyPolicy.PROXY) {
    tags.push("force proxy");
  }
  if (profile.options.browserProfile !== BrowserProfile.AUTO) {
    tags.push(`browser:${profile.options.browserProfile}`);
  }
  if (profile.options.videoQuality !== VideoQualityPreset.BEST) {
    tags.push(profile.options.videoQuality.replace("_", " "));
  }
  if (profile.options.requestDelaySeconds) {
    tags.push(`${profile.options.requestDelaySeconds}s delay`);
  }
  if (profile.options.defaultSubPath) {
    tags.push(`/${profile.options.defaultSubPath}`);
  }
  return tags;
}
