import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { and, asc, eq } from "drizzle-orm";
import {
  ProxyHealthStatus,
  ProxyRotationStrategy,
  type BulkCreateProxiesResult,
  type ProxyListResponse,
  type ProxyRecord,
  type ProxyRoutingConfig,
  type ProxyTestAllResult,
  type ProxyTestResult,
} from "@repo/contracts";
import { redactUrlCredentials } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import { ConflictError, NotFoundError } from "../../../common/errors/index.js";
import {
  proxies,
  proxyConfig,
  type ProxyRow,
} from "../schema/proxy.schema.js";
import type {
  BulkCreateProxiesDto,
  CreateProxyDto,
  UpdateProxyConfigDto,
  UpdateProxyDto,
} from "../dto/proxy.dto.js";

const DEFAULT_COOLDOWN_MINUTES = 5;
const PROBE_TIMEOUT_SECONDS = 10;
const PROBE_TARGETS = [
  "https://cloudflare.com/cdn-cgi/trace",
  "https://api.ipify.org",
] as const;

export interface SelectedProxy {
  id: string;
  url: string;
  displayUrl: string;
}

export interface ProxyProbeOutcome {
  ok: boolean;
  exitIp: string | null;
  latencyMs: number | null;
  error: string | null;
}

export type ProxyProbeFn = (proxyUrl: string) => Promise<ProxyProbeOutcome>;

const roundRobinCursors = new Map<string, number>();

function hasUrlCredentials(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return Boolean(parsed.username || parsed.password);
  } catch {
    return false;
  }
}

export function parseProbeExitIp(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;

  // Cloudflare /cdn-cgi/trace format: key=value lines ("ip=...", "loc=...")
  const ipMatch = trimmed.match(/^ip=(.+)$/m);
  if (ipMatch?.[1]) {
    const ip = ipMatch[1].trim();
    const locMatch = trimmed.match(/^loc=([A-Z0-9]{2,3})$/m);
    const loc = locMatch?.[1]?.trim();
    if (ip && loc && loc !== "XX") {
      return `${ip} (${loc})`;
    }
    return ip || null;
  }

  // Plain-text IP endpoint (e.g. api.ipify.org)
  return trimmed.split(/\s+/)[0] || null;
}

function runCurlProbe(
  proxyUrl: string,
  targetUrl: string,
): Promise<ProxyProbeOutcome> {
  const startedAt = Date.now();
  return new Promise<ProxyProbeOutcome>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (outcome: ProxyProbeOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const child = spawn(
      "curl",
      [
        "-sS",
        "--fail",
        "--max-time",
        String(PROBE_TIMEOUT_SECONDS),
        "--proxy",
        proxyUrl,
        targetUrl,
      ],
      { windowsHide: true },
    );

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        exitIp: null,
        latencyMs: Date.now() - startedAt,
        error:
          err.code === "ENOENT"
            ? "curl binary not found on server for proxy health check"
            : err.message,
      });
    });

    child.on("close", (code) => {
      const latencyMs = Date.now() - startedAt;
      if (code === 0) {
        const ip = parseProbeExitIp(stdout);
        finish({
          ok: true,
          exitIp: ip,
          latencyMs,
          error: null,
        });
        return;
      }

      const rawErr = stderr.trim() || `curl exited with code ${code ?? "unknown"}`;
      const cleaned = rawErr.replace(/^curl:\s*\(\d+\)\s*/i, "").trim();
      finish({
        ok: false,
        exitIp: null,
        latencyMs,
        error: cleaned.slice(0, 400),
      });
    });
  });
}

async function defaultProxyProbe(proxyUrl: string): Promise<ProxyProbeOutcome> {
  let lastOutcome: ProxyProbeOutcome = {
    ok: false,
    exitIp: null,
    latencyMs: null,
    error: "Proxy health check failed",
  };

  for (const targetUrl of PROBE_TARGETS) {
    const outcome = await runCurlProbe(proxyUrl, targetUrl);
    if (outcome.ok) {
      return outcome;
    }
    lastOutcome = outcome;

    // Don't waste time trying fallback URLs if curl is missing or proxy itself refused connection
    if (
      outcome.error &&
      /curl binary not found|Failed to connect|Could not resolve proxy|Proxy CONNECT aborted/i.test(
        outcome.error,
      )
    ) {
      break;
    }
  }

  return lastOutcome;
}

let activeProbeFn: ProxyProbeFn = defaultProxyProbe;

export function setProxyProbeForTests(fn: ProxyProbeFn | null): void {
  activeProbeFn = fn ?? defaultProxyProbe;
}

export function resetProxyRotationCursor(): void {
  roundRobinCursors.clear();
}

export class ProxyService {
  static formatRecord(row: ProxyRow): ProxyRecord {
    return {
      id: row.id,
      name: row.name ?? null,
      url: redactUrlCredentials(row.url),
      hasCredentials: hasUrlCredentials(row.url),
      enabled: Boolean(row.enabled),
      status: row.status as ProxyHealthStatus,
      lastExitIp: row.lastExitIp ?? null,
      lastLatencyMs: row.lastLatencyMs ?? null,
      lastError: row.lastError ?? null,
      lastCheckedAt: row.lastCheckedAt
        ? new Date(row.lastCheckedAt).toISOString()
        : null,
      lastUsedAt: row.lastUsedAt ? new Date(row.lastUsedAt).toISOString() : null,
      consecutiveFailures: row.consecutiveFailures,
      cooldownUntil: row.cooldownUntil
        ? new Date(row.cooldownUntil).toISOString()
        : null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  static getConfig(userId: string): ProxyRoutingConfig {
    const row = db
      .select()
      .from(proxyConfig)
      .where(eq(proxyConfig.userId, userId))
      .get();

    if (!row) {
      return {
        enabled: false,
        rotationStrategy: ProxyRotationStrategy.ROUND_ROBIN,
        cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
      };
    }

    return {
      enabled: Boolean(row.enabled),
      rotationStrategy: row.rotationStrategy as ProxyRotationStrategy,
      cooldownMinutes: row.cooldownMinutes,
    };
  }

  static updateConfig(
    userId: string,
    input: UpdateProxyConfigDto,
  ): ProxyRoutingConfig {
    const current = this.getConfig(userId);
    const now = new Date();
    const nextEnabled = input.enabled ?? current.enabled;
    const nextStrategy = input.rotationStrategy ?? current.rotationStrategy;
    const nextCooldown = Math.max(
      1,
      Math.min(1440, Math.floor(input.cooldownMinutes ?? current.cooldownMinutes)),
    );

    db.insert(proxyConfig)
      .values({
        userId,
        enabled: nextEnabled,
        rotationStrategy: nextStrategy,
        cooldownMinutes: nextCooldown,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: proxyConfig.userId,
        set: {
          enabled: nextEnabled,
          rotationStrategy: nextStrategy,
          cooldownMinutes: nextCooldown,
          updatedAt: now,
        },
      })
      .run();

    return this.getConfig(userId);
  }

  static list(userId: string): ProxyListResponse {
    const rows = db
      .select()
      .from(proxies)
      .where(eq(proxies.userId, userId))
      .orderBy(asc(proxies.createdAt), asc(proxies.id))
      .all();

    return {
      config: this.getConfig(userId),
      proxies: rows.map((r) => this.formatRecord(r)),
    };
  }

  static create(userId: string, input: CreateProxyDto): ProxyRecord {
    const normalizedUrl = input.url.trim();
    const existing = db
      .select({ id: proxies.id })
      .from(proxies)
      .where(and(eq(proxies.userId, userId), eq(proxies.url, normalizedUrl)))
      .get();

    if (existing) {
      throw new ConflictError("A proxy with this URL already exists");
    }

    const now = new Date();
    const row = db
      .insert(proxies)
      .values({
        id: crypto.randomUUID(),
        userId,
        name: input.name?.trim() || null,
        url: normalizedUrl,
        enabled: input.enabled ?? true,
        status: ProxyHealthStatus.UNKNOWN,
        consecutiveFailures: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    return this.formatRecord(row);
  }

  static bulkCreate(
    userId: string,
    input: BulkCreateProxiesDto,
  ): BulkCreateProxiesResult {
    const uniqueUrls = Array.from(
      new Set(input.urls.map((u) => u.trim()).filter(Boolean)),
    );
    const now = new Date();

    const { inserted, skippedCount } = db.transaction((tx) => {
      const existingRows = tx
        .select({ url: proxies.url })
        .from(proxies)
        .where(eq(proxies.userId, userId))
        .all();
      const existingSet = new Set(existingRows.map((r) => r.url));
      const created: ProxyRow[] = [];
      let skipped = 0;

      for (const url of uniqueUrls) {
        if (existingSet.has(url)) {
          skipped++;
          continue;
        }
        const row = tx
          .insert(proxies)
          .values({
            id: crypto.randomUUID(),
            userId,
            name: null,
            url,
            enabled: input.enabled ?? true,
            status: ProxyHealthStatus.UNKNOWN,
            consecutiveFailures: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();
        existingSet.add(url);
        created.push(row);
      }

      return { inserted: created, skippedCount: skipped };
    });

    return {
      createdCount: inserted.length,
      skippedCount,
      proxies: inserted.map((r) => this.formatRecord(r)),
    };
  }

  static update(
    userId: string,
    id: string,
    input: UpdateProxyDto,
  ): ProxyRecord {
    const existing = db
      .select()
      .from(proxies)
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Proxy not found");
    }

    const nextUrl = input.url ? input.url.trim() : existing.url;
    if (nextUrl !== existing.url) {
      const dup = db
        .select({ id: proxies.id })
        .from(proxies)
        .where(and(eq(proxies.userId, userId), eq(proxies.url, nextUrl)))
        .get();
      if (dup && dup.id !== id) {
        throw new ConflictError("Another proxy with this URL already exists");
      }
    }

    const urlChanged = nextUrl !== existing.url;
    const reEnabled = input.enabled === true && !existing.enabled;

    const updated = db
      .update(proxies)
      .set({
        name:
          input.name === undefined
            ? existing.name
            : input.name?.trim() || null,
        url: nextUrl,
        enabled: input.enabled ?? existing.enabled,
        ...(urlChanged
          ? {
              status: ProxyHealthStatus.UNKNOWN,
              lastExitIp: null,
              lastLatencyMs: null,
              lastError: null,
              consecutiveFailures: 0,
              cooldownUntil: null,
            }
          : reEnabled
            ? {
                consecutiveFailures: 0,
                cooldownUntil: null,
              }
            : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .returning()
      .get();

    return this.formatRecord(updated);
  }

  static delete(userId: string, id: string): { deleted: boolean } {
    const existing = db
      .select({ id: proxies.id })
      .from(proxies)
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Proxy not found");
    }

    db.delete(proxies)
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .run();
    return { deleted: true };
  }

  /**
   * Selects the next healthy & enabled proxy for a user's download attempt.
   * Respects per-user master enable switch (unless `force: true` via SiteProxyPolicy.PROXY),
   * per-proxy enable switch, rotation strategy, and automatic cooldown for failing proxies.
   */
  static selectProxyForDownload(
    userId: string,
    opts?: { force?: boolean },
  ): SelectedProxy | null {
    const config = this.getConfig(userId);
    if (!config.enabled && !opts?.force) return null;

    const enabledRows = db
      .select()
      .from(proxies)
      .where(and(eq(proxies.userId, userId), eq(proxies.enabled, true)))
      .orderBy(asc(proxies.createdAt), asc(proxies.id))
      .all();

    if (enabledRows.length === 0) return null;

    const nowMs = Date.now();
    const available = enabledRows.filter(
      (row) => !row.cooldownUntil || new Date(row.cooldownUntil).getTime() <= nowMs,
    );

    let chosen: ProxyRow;
    if (available.length > 0) {
      if (config.rotationStrategy === ProxyRotationStrategy.RANDOM) {
        const idx = Math.floor(Math.random() * available.length);
        chosen = available[idx]!;
      } else {
        const cursor = roundRobinCursors.get(userId) ?? 0;
        const idx = cursor % available.length;
        roundRobinCursors.set(userId, (cursor + 1) % Number.MAX_SAFE_INTEGER);
        chosen = available[idx]!;
      }
    } else {
      // Every enabled proxy is in cooldown — pick the one whose cooldown expires earliest
      chosen = [...enabledRows].sort((a, b) => {
        const ta = a.cooldownUntil ? new Date(a.cooldownUntil).getTime() : 0;
        const tb = b.cooldownUntil ? new Date(b.cooldownUntil).getTime() : 0;
        return ta - tb;
      })[0]!;
    }

    return {
      id: chosen.id,
      url: chosen.url,
      displayUrl: redactUrlCredentials(chosen.url),
    };
  }

  static recordDownloadSuccess(userId: string, proxyId: string): void {
    const now = new Date();
    db.update(proxies)
      .set({
        status: ProxyHealthStatus.HEALTHY,
        consecutiveFailures: 0,
        cooldownUntil: null,
        lastError: null,
        lastUsedAt: now,
        updatedAt: now,
      })
      .where(and(eq(proxies.id, proxyId), eq(proxies.userId, userId)))
      .run();
  }

  static recordDownloadFailure(
    userId: string,
    proxyId: string,
    errorMessage: string,
  ): void {
    const existing = db
      .select()
      .from(proxies)
      .where(and(eq(proxies.id, proxyId), eq(proxies.userId, userId)))
      .get();
    if (!existing) return;

    const config = this.getConfig(userId);
    const now = new Date();
    const cooldownUntil = new Date(
      now.getTime() + config.cooldownMinutes * 60 * 1000,
    );

    db.update(proxies)
      .set({
        status: ProxyHealthStatus.UNHEALTHY,
        consecutiveFailures: existing.consecutiveFailures + 1,
        cooldownUntil,
        lastError: errorMessage.slice(0, 500),
        lastUsedAt: now,
        updatedAt: now,
      })
      .where(and(eq(proxies.id, proxyId), eq(proxies.userId, userId)))
      .run();
  }

  static async testProxy(
    userId: string,
    id: string,
  ): Promise<ProxyTestResult> {
    const existing = db
      .select()
      .from(proxies)
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Proxy not found");
    }

    const outcome = await activeProbeFn(existing.url);
    const now = new Date();

    const updated = db
      .update(proxies)
      .set(
        outcome.ok
          ? {
              status: ProxyHealthStatus.HEALTHY,
              lastExitIp: outcome.exitIp,
              lastLatencyMs: outcome.latencyMs,
              lastError: null,
              lastCheckedAt: now,
              consecutiveFailures: 0,
              cooldownUntil: null,
              updatedAt: now,
            }
          : {
              status: ProxyHealthStatus.UNHEALTHY,
              lastLatencyMs: outcome.latencyMs,
              lastError: outcome.error,
              lastCheckedAt: now,
              consecutiveFailures: existing.consecutiveFailures + 1,
              cooldownUntil: new Date(
                now.getTime() +
                  this.getConfig(userId).cooldownMinutes * 60 * 1000,
              ),
              updatedAt: now,
            },
      )
      .where(and(eq(proxies.id, id), eq(proxies.userId, userId)))
      .returning()
      .get();

    return {
      proxy: this.formatRecord(updated),
      ok: outcome.ok,
      exitIp: outcome.exitIp,
      latencyMs: outcome.latencyMs,
      error: outcome.error,
    };
  }

  static async testAllEnabled(userId: string): Promise<ProxyTestAllResult> {
    const enabledRows = db
      .select({ id: proxies.id })
      .from(proxies)
      .where(and(eq(proxies.userId, userId), eq(proxies.enabled, true)))
      .orderBy(asc(proxies.createdAt), asc(proxies.id))
      .all();

    const results: ProxyTestResult[] = [];
    const batchSize = 4;

    for (let i = 0; i < enabledRows.length; i += batchSize) {
      const batch = enabledRows.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map((row) => this.testProxy(userId, row.id)),
      );
      results.push(...batchResults);
    }

    const healthyCount = results.filter((r) => r.ok).length;
    return {
      testedCount: results.length,
      healthyCount,
      unhealthyCount: results.length - healthyCount,
      results,
    };
  }
}
