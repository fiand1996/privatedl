import type {
  BrowserProfile,
  DownloadEngine,
  SiteAuthMethod,
  SiteProxyPolicy,
  VideoQualityPreset,
} from "./enums.js";

// ==========================================
// Per-User Site Profiles DTOs
// ==========================================

export interface SiteAuthPayload {
  cookies?: string;
  username?: string;
  password?: string;
  headers?: Record<string, string>;
  refreshToken?: string;
  accessToken?: string;
  accessTokenSecret?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface SiteProfileOptions {
  proxyPolicy: SiteProxyPolicy;
  defaultSubPath: string;
  requestDelaySeconds: number | null;
  videoQuality: VideoQualityPreset;
  browserProfile: BrowserProfile;
}

export interface SiteProfileOptionsInput {
  proxyPolicy?: SiteProxyPolicy;
  defaultSubPath?: string;
  requestDelaySeconds?: number | null;
  videoQuality?: VideoQualityPreset;
  browserProfile?: BrowserProfile;
}

export interface SiteProfileRecord {
  id: string;
  userId: string;
  name: string;
  domains: string[];
  defaultEngine: DownloadEngine;
  authMethod: SiteAuthMethod;
  extractor: string | null;
  options: SiteProfileOptions;
  enabled: boolean;
  configuredAuthFields: string[];
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSiteProfileInput {
  name: string;
  domains: string[];
  defaultEngine?: DownloadEngine;
  authMethod?: SiteAuthMethod;
  extractor?: string | null;
  options?: SiteProfileOptionsInput;
  enabled?: boolean;
  authPayload?: SiteAuthPayload;
}

export interface UpdateSiteProfileInput {
  name?: string;
  domains?: string[];
  defaultEngine?: DownloadEngine;
  authMethod?: SiteAuthMethod;
  extractor?: string | null;
  options?: SiteProfileOptionsInput;
  enabled?: boolean;
  authPayload?: SiteAuthPayload;
}

export interface PixivOAuthStartResult {
  stateId: string;
  authUrl: string;
  expiresInSeconds: number;
}

export interface PixivOAuthExchangeInput {
  stateId: string;
  code: string;
}

export interface PixivOAuthExchangeResult {
  refreshToken: string;
  accountName: string | null;
}
