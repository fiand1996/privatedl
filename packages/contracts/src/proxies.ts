import type { ProxyHealthStatus, ProxyRotationStrategy } from "./enums.js";

// ==========================================
// Proxy Pool & Rotation DTOs
// ==========================================

export interface ProxyRecord {
  id: string;
  name: string | null;
  url: string;
  hasCredentials: boolean;
  enabled: boolean;
  status: ProxyHealthStatus;
  lastExitIp: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  consecutiveFailures: number;
  cooldownUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProxyRoutingConfig {
  enabled: boolean;
  rotationStrategy: ProxyRotationStrategy;
  cooldownMinutes: number;
}

export interface ProxyListResponse {
  config: ProxyRoutingConfig;
  proxies: ProxyRecord[];
}

export interface CreateProxyInput {
  name?: string;
  url: string;
  enabled?: boolean;
}

export interface BulkCreateProxiesInput {
  urls: string[];
  enabled?: boolean;
}

export interface BulkCreateProxiesResult {
  createdCount: number;
  skippedCount: number;
  proxies: ProxyRecord[];
}

export interface UpdateProxyInput {
  name?: string | null;
  url?: string;
  enabled?: boolean;
}

export interface UpdateProxyConfigInput {
  enabled?: boolean;
  rotationStrategy?: ProxyRotationStrategy;
  cooldownMinutes?: number;
}

export interface ProxyTestResult {
  proxy: ProxyRecord;
  ok: boolean;
  exitIp: string | null;
  latencyMs: number | null;
  error: string | null;
}

export interface ProxyTestAllResult {
  testedCount: number;
  healthyCount: number;
  unhealthyCount: number;
  results: ProxyTestResult[];
}
