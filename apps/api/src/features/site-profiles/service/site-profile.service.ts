import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import {
  DownloadEngine,
  SiteAuthMethod,
  type SiteAuthPayload,
  type SiteProfileOptions,
  type SiteProfileRecord,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import {
  siteProfiles,
  type SiteProfileRow,
} from "../schema/site-profile.schema.js";
import type {
  CreateSiteProfileDto,
  UpdateSiteProfileDto,
} from "../dto/site-profile.dto.js";
import {
  decryptSiteAuthPayload,
  encryptSiteAuthPayload,
} from "./site-profile-crypto.js";
import {
  DEFAULT_SITE_PROFILE_OPTIONS,
  mapSiteOptionsToGalleryDl,
  mapSiteOptionsToYtDlp,
  mergeSiteProfileOptions,
  normalizeSiteProfileOptions,
  parseSiteProfileOptionsJson,
} from "./site-options-mapper.js";

const DOMAIN_TO_EXTRACTOR: Record<string, string> = {
  "pixiv.net": "pixiv",
  "reddit.com": "reddit",
  "redd.it": "reddit",
  "deviantart.com": "deviantart",
  "flickr.com": "flickr",
  "tumblr.com": "tumblr",
  "smugmug.com": "smugmug",
  "twitter.com": "twitter",
  "x.com": "twitter",
  "instagram.com": "instagram",
  "danbooru.donmai.us": "danbooru",
  "gelbooru.com": "gelbooru",
  "sankakucomplex.com": "sankaku",
  "mangadex.org": "mangadex",
  "patreon.com": "patreon",
  "fanbox.cc": "fanbox",
  "kemono.su": "kemono",
  "kemono.party": "kemono",
  "kemono.cr": "kemono",
  "coomer.su": "coomer",
  "coomer.party": "coomer",
  "coomer.st": "coomer",
};

export interface ResolvedSiteDownloadProfile {
  defaultEngine: DownloadEngine;
  options: SiteProfileOptions;
  matchedNames: string[];
}

export interface PreparedCliSiteProfile {
  extraArgs: string[];
  matchedSummary: string[];
  cleanup: () => void;
}

interface MatchedSiteProfile {
  row: SiteProfileRow;
  domains: string[];
  score: number;
  options: SiteProfileOptions;
  authPayload: SiteAuthPayload | null;
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function summarizeConfiguredAuthFields(
  method: SiteAuthMethod,
  payload: SiteAuthPayload | null,
): string[] {
  if (!payload || method === SiteAuthMethod.NONE) return [];
  const fields: string[] = [];
  if (method === SiteAuthMethod.COOKIES && payload.cookies?.trim()) {
    const cookieLines = payload.cookies
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith("#")).length;
    fields.push(`cookies (${cookieLines})`);
  }
  if (method === SiteAuthMethod.USER_PASS) {
    if (payload.username?.trim()) fields.push("username");
    if (payload.password) fields.push("password");
  }
  if (method === SiteAuthMethod.HEADERS && payload.headers) {
    const count = Object.keys(payload.headers).length;
    if (count > 0) fields.push(`headers (${count})`);
  }
  if (method === SiteAuthMethod.OAUTH) {
    if (payload.refreshToken?.trim()) fields.push("refreshToken");
    if (payload.accessToken?.trim()) fields.push("accessToken");
    if (payload.accessTokenSecret?.trim()) fields.push("accessTokenSecret");
    if (payload.clientId?.trim()) fields.push("clientId");
    if (payload.clientSecret?.trim()) fields.push("clientSecret");
  }
  return fields;
}

function sanitizeAuthPayloadForMethod(
  method: SiteAuthMethod,
  payload: SiteAuthPayload | undefined,
): SiteAuthPayload | null {
  if (method === SiteAuthMethod.NONE || !payload) return null;
  switch (method) {
    case SiteAuthMethod.COOKIES:
      return { cookies: payload.cookies?.trim() || "" };
    case SiteAuthMethod.USER_PASS:
      return {
        username: payload.username?.trim() || "",
        password: payload.password || "",
      };
    case SiteAuthMethod.HEADERS:
      return { headers: payload.headers ?? {} };
    case SiteAuthMethod.OAUTH:
      return {
        ...(payload.refreshToken?.trim()
          ? { refreshToken: payload.refreshToken.trim() }
          : {}),
        ...(payload.accessToken?.trim()
          ? { accessToken: payload.accessToken.trim() }
          : {}),
        ...(payload.accessTokenSecret?.trim()
          ? { accessTokenSecret: payload.accessTokenSecret.trim() }
          : {}),
        ...(payload.clientId?.trim()
          ? { clientId: payload.clientId.trim() }
          : {}),
        ...(payload.clientSecret?.trim()
          ? { clientSecret: payload.clientSecret.trim() }
          : {}),
      };
  }
}

export function inferExtractorFromDomains(domains: string[]): string | null {
  for (const domain of domains) {
    const normalized = domain.toLowerCase().replace(/^www\./, "");
    if (DOMAIN_TO_EXTRACTOR[normalized]) {
      return DOMAIN_TO_EXTRACTOR[normalized]!;
    }
  }
  const first = domains[0]?.toLowerCase().replace(/^www\./, "");
  if (!first) return null;
  const label = first.split(".")[0];
  return label && /^[a-z0-9_-]+$/.test(label) ? label : null;
}

function domainMatchesHostname(domain: string, hostname: string): number {
  const cleanHost = hostname.toLowerCase().replace(/^www\./, "");
  const cleanDomain = domain.toLowerCase().replace(/^www\./, "");
  if (cleanHost === cleanDomain) return cleanDomain.length + 1000;
  if (cleanHost.endsWith(`.${cleanDomain}`)) return cleanDomain.length;
  return 0;
}

function quoteYtDlpConfigArg(val: string): string {
  const escaped = val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export class SiteProfileService {
  static formatRecord(row: SiteProfileRow): SiteProfileRecord {
    return {
      id: row.id,
      userId: row.userId,
      name: row.name,
      domains: parseJsonStringArray(row.domainsJson),
      defaultEngine: (row.defaultEngine as DownloadEngine) ?? DownloadEngine.AUTO,
      authMethod: (row.authMethod as SiteAuthMethod) ?? SiteAuthMethod.NONE,
      extractor: row.extractor ?? null,
      options: parseSiteProfileOptionsJson(row.optionsJson),
      enabled: Boolean(row.enabled),
      configuredAuthFields: parseJsonStringArray(row.configuredAuthFieldsJson),
      lastUsedAt: row.lastUsedAt ? new Date(row.lastUsedAt).toISOString() : null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  static list(userId: string): SiteProfileRecord[] {
    const rows = db
      .select()
      .from(siteProfiles)
      .where(eq(siteProfiles.userId, userId))
      .orderBy(desc(siteProfiles.createdAt))
      .all();
    return rows.map((r) => this.formatRecord(r));
  }

  static create(
    userId: string,
    input: CreateSiteProfileDto,
  ): SiteProfileRecord {
    const domains = Array.from(new Set(input.domains));
    const authMethod = input.authMethod ?? SiteAuthMethod.NONE;
    const cleanPayload = sanitizeAuthPayloadForMethod(
      authMethod,
      input.authPayload,
    );
    const configuredFields = summarizeConfiguredAuthFields(
      authMethod,
      cleanPayload,
    );
    const extractor =
      input.extractor?.trim().toLowerCase() ||
      (authMethod === SiteAuthMethod.OAUTH
        ? inferExtractorFromDomains(domains)
        : null);
    const normalizedOptions = normalizeSiteProfileOptions(input.options);

    const now = new Date();
    const row = db
      .insert(siteProfiles)
      .values({
        id: crypto.randomUUID(),
        userId,
        name: input.name.trim(),
        domainsJson: JSON.stringify(domains),
        defaultEngine: input.defaultEngine ?? DownloadEngine.AUTO,
        authMethod,
        extractor,
        optionsJson: JSON.stringify(normalizedOptions),
        encryptedPayload: cleanPayload
          ? encryptSiteAuthPayload(cleanPayload)
          : null,
        configuredAuthFieldsJson: JSON.stringify(configuredFields),
        enabled: input.enabled ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    return this.formatRecord(row);
  }

  static update(
    userId: string,
    id: string,
    input: UpdateSiteProfileDto,
  ): SiteProfileRecord {
    const existing = db
      .select()
      .from(siteProfiles)
      .where(and(eq(siteProfiles.id, id), eq(siteProfiles.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Site profile not found");
    }

    const nextAuthMethod =
      input.authMethod ?? (existing.authMethod as SiteAuthMethod);
    const nextDomains = input.domains
      ? Array.from(new Set(input.domains))
      : parseJsonStringArray(existing.domainsJson);

    const existingOptions = parseSiteProfileOptionsJson(existing.optionsJson);
    const nextOptions = input.options
      ? normalizeSiteProfileOptions(input.options, existingOptions)
      : existingOptions;

    let nextEncrypted = existing.encryptedPayload;
    let nextConfiguredAuthFieldsJson = existing.configuredAuthFieldsJson;

    if (nextAuthMethod === SiteAuthMethod.NONE) {
      nextEncrypted = null;
      nextConfiguredAuthFieldsJson = "[]";
    } else if (input.authPayload) {
      const cleanPayload = sanitizeAuthPayloadForMethod(
        nextAuthMethod,
        input.authPayload,
      );
      const fields = summarizeConfiguredAuthFields(nextAuthMethod, cleanPayload);
      if (fields.length === 0 || !cleanPayload) {
        throw new BadRequestError(
          `Auth payload is empty for method "${nextAuthMethod}"`,
        );
      }
      nextEncrypted = encryptSiteAuthPayload(cleanPayload);
      nextConfiguredAuthFieldsJson = JSON.stringify(fields);
    } else if (
      input.authMethod &&
      input.authMethod !== existing.authMethod
    ) {
      throw new BadRequestError(
        "Changing auth method requires providing a new auth payload",
      );
    }

    const nextExtractor =
      input.extractor === undefined
        ? existing.extractor
        : input.extractor?.trim().toLowerCase() || null;

    const updated = db
      .update(siteProfiles)
      .set({
        name: input.name?.trim() ?? existing.name,
        domainsJson: JSON.stringify(nextDomains),
        defaultEngine:
          input.defaultEngine ?? (existing.defaultEngine as DownloadEngine),
        authMethod: nextAuthMethod,
        extractor: nextExtractor,
        optionsJson: JSON.stringify(nextOptions),
        encryptedPayload: nextEncrypted,
        configuredAuthFieldsJson: nextConfiguredAuthFieldsJson,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: new Date(),
      })
      .where(and(eq(siteProfiles.id, id), eq(siteProfiles.userId, userId)))
      .returning()
      .get();

    return this.formatRecord(updated);
  }

  static delete(userId: string, id: string): { deleted: boolean } {
    const existing = db
      .select({ id: siteProfiles.id })
      .from(siteProfiles)
      .where(and(eq(siteProfiles.id, id), eq(siteProfiles.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Site profile not found");
    }

    db.delete(siteProfiles)
      .where(and(eq(siteProfiles.id, id), eq(siteProfiles.userId, userId)))
      .run();
    return { deleted: true };
  }

  private static findMatchedProfiles(
    userId: string,
    rawUrl: string,
    decryptAuth: boolean,
  ): MatchedSiteProfile[] {
    let hostname: string;
    try {
      hostname = new URL(rawUrl).hostname;
    } catch {
      return [];
    }

    const enabledRows = db
      .select()
      .from(siteProfiles)
      .where(
        and(eq(siteProfiles.userId, userId), eq(siteProfiles.enabled, true)),
      )
      .orderBy(desc(siteProfiles.updatedAt))
      .all();

    const matched: MatchedSiteProfile[] = [];
    for (const row of enabledRows) {
      const domains = parseJsonStringArray(row.domainsJson);
      let bestScore = 0;
      for (const domain of domains) {
        bestScore = Math.max(bestScore, domainMatchesHostname(domain, hostname));
      }
      if (bestScore <= 0) continue;

      let authPayload: SiteAuthPayload | null = null;
      if (
        decryptAuth &&
        row.authMethod !== SiteAuthMethod.NONE &&
        row.encryptedPayload
      ) {
        try {
          authPayload = decryptSiteAuthPayload(row.encryptedPayload);
        } catch {
          // skip corrupted auth payload while still honoring non-secret options
        }
      }

      matched.push({
        row,
        domains,
        score: bestScore,
        options: parseSiteProfileOptionsJson(row.optionsJson),
        authPayload,
      });
    }

    matched.sort((a, b) => b.score - a.score);
    return matched;
  }

  /**
   * Resolves non-secret routing & default options (defaultEngine, proxyPolicy, defaultSubPath, etc.)
   * for a URL before the download worker selects target folder, proxy, and engine order.
   */
  static resolveForDownload(
    userId: string,
    rawUrl: string,
  ): ResolvedSiteDownloadProfile {
    const matched = this.findMatchedProfiles(userId, rawUrl, false);
    if (matched.length === 0) {
      return {
        defaultEngine: DownloadEngine.AUTO,
        options: { ...DEFAULT_SITE_PROFILE_OPTIONS },
        matchedNames: [],
      };
    }

    let defaultEngine = DownloadEngine.AUTO;
    for (const item of matched) {
      const candidate = item.row.defaultEngine as DownloadEngine;
      if (candidate !== DownloadEngine.AUTO) {
        defaultEngine = candidate;
        break;
      }
    }

    return {
      defaultEngine,
      options: mergeSiteProfileOptions(matched.map((m) => m.options)),
      matchedNames: matched.map((m) => m.row.name),
    };
  }

  /**
   * Prepares ephemeral `0600` auth/config files and engine-specific CLI arguments for `yt-dlp`
   * or `gallery-dl`. Caller MUST invoke `cleanup()` in a `finally` block.
   */
  static prepareCliExecution(
    userId: string,
    rawUrl: string,
    engine: DownloadEngine.YTDLP | DownloadEngine.GALLERYDL,
  ): PreparedCliSiteProfile {
    const noop: PreparedCliSiteProfile = {
      extraArgs: [],
      matchedSummary: [],
      cleanup: () => {},
    };

    const matched = this.findMatchedProfiles(userId, rawUrl, true);
    if (matched.length === 0) {
      return noop;
    }

    const mergedOptions = mergeSiteProfileOptions(matched.map((m) => m.options));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "privatedl-site-"));
    try {
      fs.chmodSync(tmpDir, 0o700);
    } catch {
      // ignore on non-POSIX
    }

    const cleanup = () => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failures
      }
    };

    const extraArgs: string[] = [];
    const matchedSummary: string[] = [];
    const now = new Date();

    let cookiesContent: string | null = null;
    let username: string | null = null;
    let password: string | null = null;
    const mergedHeaders: Record<string, string> = {};
    const galleryExtractors: Record<string, Record<string, unknown>> = {};

    for (const item of matched) {
      const { row, domains, authPayload } = item;
      const method = row.authMethod as SiteAuthMethod;
      matchedSummary.push(
        method === SiteAuthMethod.NONE
          ? row.name
          : `${row.name} (${method})`,
      );

      db.update(siteProfiles)
        .set({ lastUsedAt: now })
        .where(eq(siteProfiles.id, row.id))
        .run();

      if (!authPayload) continue;

      if (
        method === SiteAuthMethod.COOKIES &&
        authPayload.cookies &&
        !cookiesContent
      ) {
        cookiesContent = authPayload.cookies;
      }

      if (
        method === SiteAuthMethod.USER_PASS &&
        authPayload.username &&
        authPayload.password
      ) {
        if (!username) {
          username = authPayload.username;
          password = authPayload.password;
        }
      }

      if (method === SiteAuthMethod.HEADERS && authPayload.headers) {
        for (const [k, v] of Object.entries(authPayload.headers)) {
          if (!(k in mergedHeaders)) {
            mergedHeaders[k] = v;
          }
        }
      }

      if (method === SiteAuthMethod.OAUTH) {
        const extName =
          row.extractor?.trim().toLowerCase() ||
          inferExtractorFromDomains(domains) ||
          "base";
        const extCfg = (galleryExtractors[extName] ??= {});
        if (authPayload.refreshToken) {
          extCfg["refresh-token"] = authPayload.refreshToken;
        }
        if (authPayload.accessToken) {
          extCfg["access-token"] = authPayload.accessToken;
        }
        if (authPayload.accessTokenSecret) {
          extCfg["access-token-secret"] = authPayload.accessTokenSecret;
        }
        if (authPayload.clientId) extCfg["client-id"] = authPayload.clientId;
        if (authPayload.clientSecret) {
          extCfg["client-secret"] = authPayload.clientSecret;
        }

        if (
          engine === DownloadEngine.YTDLP &&
          authPayload.accessToken &&
          !("Authorization" in mergedHeaders)
        ) {
          mergedHeaders["Authorization"] = `Bearer ${authPayload.accessToken}`;
        }
      }
    }

    if (cookiesContent) {
      const cookiesPath = path.join(tmpDir, "cookies.txt");
      fs.writeFileSync(cookiesPath, cookiesContent, { mode: 0o600 });
      extraArgs.push("--cookies", cookiesPath);
    }

    if (engine === DownloadEngine.YTDLP) {
      const mapped = mapSiteOptionsToYtDlp(mergedOptions);
      extraArgs.push(...mapped.args);
      if (mapped.summary.length > 0) {
        matchedSummary.push(...mapped.summary);
      }

      const confLines: string[] = [];
      if (username && password) {
        confLines.push(`--username ${quoteYtDlpConfigArg(username)}`);
        confLines.push(`--password ${quoteYtDlpConfigArg(password)}`);
      }
      for (const [key, value] of Object.entries(mergedHeaders)) {
        confLines.push(
          `--add-headers ${quoteYtDlpConfigArg(`${key}: ${value}`)}`,
        );
      }
      if (confLines.length > 0) {
        const confPath = path.join(tmpDir, "ytdlp.conf");
        fs.writeFileSync(confPath, `${confLines.join("\n")}\n`, {
          mode: 0o600,
        });
        extraArgs.push("--config-location", confPath);
      }
    } else {
      const mapped = mapSiteOptionsToGalleryDl(mergedOptions);
      extraArgs.push(...mapped.args);
      if (mapped.summary.length > 0) {
        matchedSummary.push(...mapped.summary);
      }

      const extractorConfig: Record<string, unknown> = {
        ...mapped.extractorConfig,
        ...galleryExtractors,
      };
      const primaryExtractor =
        matched[0]!.row.extractor?.trim().toLowerCase() ||
        inferExtractorFromDomains(matched[0]!.domains);

      if (username && password) {
        const targetKey = primaryExtractor || "base";
        const existing =
          (extractorConfig[targetKey] as Record<string, unknown> | undefined) ??
          {};
        extractorConfig[targetKey] = {
          ...existing,
          username,
          password,
        };
      }

      if (Object.keys(mergedHeaders).length > 0) {
        extractorConfig["headers"] = mergedHeaders;
      }

      if (Object.keys(extractorConfig).length > 0) {
        const cfgPath = path.join(tmpDir, "gallerydl.json");
        fs.writeFileSync(
          cfgPath,
          JSON.stringify({ extractor: extractorConfig }, null, 2),
          { mode: 0o600 },
        );
        extraArgs.push("--config", cfgPath);
      }
    }

    return { extraArgs, matchedSummary, cleanup };
  }
}
