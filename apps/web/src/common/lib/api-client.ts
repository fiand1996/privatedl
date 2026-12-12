import type {
  AdminCreateUserInput,
  AdminResetPasswordInput,
  AdminUpdateUserInput,
  ApiKeySummary,
  ApiResponse,
  AppSettings,
  AuthSetupStatus,
  AuthTokenResult,
  AuthUser,
  BatchFileEntriesDeleteInput,
  BatchFileEntriesDeleteResult,
  BatchFileEntriesTransferInput,
  BatchFileEntriesTransferResult,
  BatchFileEntriesZipInput,
  CreateApiKeyInput,
  CreateApiKeyResult,
  CreateDirectoryInput,
  CreateDirectoryResult,
  CreateDownloadWatchInput,
  CreateSiteProfileInput,
  DatabaseBackupListResponse,
  DatabaseBackupRecord,
  DownloadActivityResponse,
  DownloadJobRecord,
  DownloadStats,
  DownloadWatchRecord,
  EnqueueDownloadsInput,
  EnqueueDownloadsResult,
  FileBrowseQuery,
  FileBrowseResponse,
  FileStorageStats,
  HealthCheckResult,
  LinkedOidcAccount,
  LoginInput,
  LoginResult,
  OidcAdminConfig,
  OidcPublicConfig,
  OidcTestResult,
  PaginatedResponse,
  PixivOAuthExchangeInput,
  PixivOAuthExchangeResult,
  PixivOAuthStartResult,
  BulkCreateProxiesInput,
  BulkCreateProxiesResult,
  CreateProxyInput,
  ProxyListResponse,
  ProxyRecord,
  ProxyRoutingConfig,
  ProxyTestAllResult,
  ProxyTestResult,
  QueryDownloadsInput,
  UpdateProxyConfigInput,
  UpdateProxyInput,
  QueryUsersInput,
  RegisterInput,
  ReleaseUpdateStatus,
  RenameFileEntryInput,
  RenameFileEntryResult,
  RunDownloadWatchResult,
  SiteProfileRecord,
  SseEventType,
  SystemJobsOverview,
  SystemQueueAction,
  SystemQueueActionResult,
  SystemQueueId,
  TwoFactorRecoveryCodesResponse,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
  UpdateOidcConfigInput,
  UpdateProfileInput,
  UpdateSettingsInput,
  UpdateSiteProfileInput,
  UpdateDownloadWatchInput,
  UserManagementRecord,
  UserSessionRecord,
} from "@repo/contracts";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = "/api/v1";
const LEGACY_TOKEN_KEY = "app_auth_token";
const USER_KEY = "app_auth_user";

let accessTokenMemory: string | null = null;
let tokenChangeListener: ((token: string | null, user?: AuthUser) => void) | null = null;
let authExpiredListener: (() => void) | null = null;
let pendingRefreshPromise: Promise<AuthTokenResult | null> | null = null;

export function setAuthListeners(listeners: {
  onTokenChange?: (token: string | null, user?: AuthUser) => void;
  onAuthExpired?: () => void;
}): void {
  tokenChangeListener = listeners.onTokenChange ?? null;
  authExpiredListener = listeners.onAuthExpired ?? null;
}

export function getStoredToken(): string | null {
  return accessTokenMemory;
}

export function setStoredToken(token: string | null): void {
  const prev = accessTokenMemory;
  accessTokenMemory = token;
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  if (!token) {
    localStorage.removeItem(USER_KEY);
  } else if (prev && prev !== token) {
    window.dispatchEvent(new Event("privatedl:token-refreshed"));
  }
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user: AuthUser | null): void {
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_KEY);
  }
}

function buildSignedUrl(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>,
): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, val] of Object.entries(query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
  }
  const token = getStoredToken();
  if (token) params.set("token", token);
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

async function refreshAccessTokenInternal(): Promise<AuthTokenResult | null> {
  if (pendingRefreshPromise) {
    return pendingRefreshPromise;
  }

  pendingRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });

      const json = (await res.json().catch(() => ({}))) as ApiResponse<AuthTokenResult>;
      if (!res.ok || json.success === false || !json.data?.token) {
        if (res.status === 401 || res.status === 403) {
          authExpiredListener?.();
        }
        return null;
      }

      setStoredToken(json.data.token);
      setStoredUser(json.data.user);
      tokenChangeListener?.(json.data.token, json.data.user);
      return json.data;
    } catch {
      return null;
    } finally {
      pendingRefreshPromise = null;
    }
  })();

  return pendingRefreshPromise;
}

async function request<T>(
  method: string,
  path: string,
  options: {
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined | null>;
    skipAuthRetry?: boolean;
  } = {},
): Promise<T> {
  const params = new URLSearchParams();
  if (options.query) {
    for (const [key, val] of Object.entries(options.query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
  }
  const qs = params.toString();
  const url = `${API_BASE}${path}${qs ? `?${qs}` : ""}`;

  const doFetch = async () => {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const token = getStoredToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    return fetch(url, {
      method,
      headers,
      credentials: "include",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  };

  let res = await doFetch();

  if (
    res.status === 401 &&
    !options.skipAuthRetry &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/refresh") &&
    !path.startsWith("/auth/register")
  ) {
    const refreshed = await refreshAccessTokenInternal();
    if (refreshed) {
      res = await doFetch();
    }
  }

  const json = (await res.json().catch(() => ({}))) as ApiResponse<T>;
  if (!res.ok || json.success === false) {
    throw new ApiError(
      json.error?.code || "REQUEST_ERROR",
      json.error?.message || `Request failed with status ${res.status}`,
      res.status,
      json.error?.details,
    );
  }

  return json.data as T;
}

export const api = {
  get: <T>(
    path: string,
    query?: Record<string, string | number | boolean | undefined | null>,
  ) => request<T>("GET", path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, { body }),
  delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, { body }),

  health: {
    check: () => api.get<HealthCheckResult>("/health"),
    checkUpdate: (refresh = false) =>
      api.get<ReleaseUpdateStatus>("/health/update", {
        refresh: refresh ? "true" : undefined,
      }),
    getJobs: () => api.get<SystemJobsOverview>("/health/jobs"),
    runQueueAction: (queueId: SystemQueueId, action: SystemQueueAction) =>
      api.post<SystemQueueActionResult>(`/health/jobs/${queueId}/${action}`),
  },

  auth: {
    setupStatus: () => api.get<AuthSetupStatus>("/auth/setup-status"),
    login: (input: LoginInput) => api.post<LoginResult>("/auth/login", input),
    verifyTwoFactor: (challengeToken: string, code: string) =>
      api.post<AuthTokenResult>("/auth/2fa/verify", { challengeToken, code }),
    register: (input: RegisterInput) =>
      api.post<AuthTokenResult>("/auth/register", input),
    refresh: () =>
      request<AuthTokenResult>("POST", "/auth/refresh", { skipAuthRetry: true }),
    logout: () => api.post<{ loggedOut: boolean }>("/auth/logout"),
    me: () => api.get<AuthUser>("/auth/me"),
    updateProfile: (input: UpdateProfileInput) =>
      api.patch<AuthUser>("/auth/profile", input),
    listSessions: () => api.get<UserSessionRecord[]>("/auth/sessions"),
    revokeSession: (id: string) =>
      api.delete<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(id)}`),
    revokeOtherSessions: () =>
      api.delete<{ revokedCount: number }>("/auth/sessions"),
    getTwoFactorStatus: () =>
      api.get<TwoFactorStatusResponse>("/auth/2fa/status"),
    startTwoFactorSetup: (password: string) =>
      api.post<TwoFactorSetupResponse>("/auth/2fa/setup", { password }),
    enableTwoFactor: (code: string) =>
      api.post<TwoFactorRecoveryCodesResponse>("/auth/2fa/enable", { code }),
    disableTwoFactor: (password: string, code: string) =>
      api.post<{ enabled: boolean }>("/auth/2fa/disable", { password, code }),
    regenerateRecoveryCodes: (password: string, code: string) =>
      api.post<TwoFactorRecoveryCodesResponse>("/auth/2fa/recovery-codes", {
        password,
        code,
      }),
    getOidcPublicConfig: () => api.get<OidcPublicConfig>("/auth/oidc/config"),
    getOidcLoginUrl: () => `${API_BASE}/auth/oidc/login`,
    getOidcLinkUrl: () => api.get<{ url: string }>("/auth/oidc/link"),
    listLinkedOidcAccounts: () =>
      api.get<LinkedOidcAccount[]>("/auth/oidc/accounts"),
    unlinkOidcAccount: (id: string) =>
      api.delete<{ unlinked: boolean }>(
        `/auth/oidc/accounts/${encodeURIComponent(id)}`,
      ),
    getOidcAdminConfig: () =>
      api.get<OidcAdminConfig>("/auth/oidc/admin-config"),
    updateOidcAdminConfig: (input: UpdateOidcConfigInput) =>
      api.patch<OidcAdminConfig>("/auth/oidc/admin-config", input),
    testOidcConfig: (input?: UpdateOidcConfigInput) =>
      api.post<OidcTestResult>("/auth/oidc/test", input ?? {}),
  },

  settings: {
    get: () => api.get<AppSettings>("/settings"),
    update: (input: UpdateSettingsInput) =>
      api.patch<AppSettings>("/settings", input),
  },

  backups: {
    list: () => api.get<DatabaseBackupListResponse>("/backups"),
    create: (label?: string) =>
      api.post<DatabaseBackupRecord>(
        "/backups",
        label?.trim() ? { label: label.trim() } : {},
      ),
    getDownloadUrl: (filename: string) =>
      buildSignedUrl(`/backups/${encodeURIComponent(filename)}/download`),
    delete: (filename: string) =>
      api.delete<{ deleted: boolean; filename: string }>(
        `/backups/${encodeURIComponent(filename)}`,
      ),
  },

  apiKeys: {
    list: () => api.get<ApiKeySummary[]>("/api-keys"),
    create: (input: CreateApiKeyInput) =>
      api.post<CreateApiKeyResult>("/api-keys", input),
    revoke: (id: string) => api.delete<{ revoked: boolean }>(`/api-keys/${id}`),
  },

  users: {
    list: (query?: QueryUsersInput) =>
      api.get<{
        users: UserManagementRecord[];
        pagination: PaginatedResponse<UserManagementRecord>["pagination"];
      }>("/users", {
        page: query?.page,
        limit: query?.limit,
        search: query?.search,
        role: query?.role,
        status: query?.status,
        sortBy: query?.sortBy,
        sortOrder: query?.sortOrder,
      }),
    getById: (id: string) => api.get<UserManagementRecord>(`/users/${id}`),
    create: (input: AdminCreateUserInput) =>
      api.post<UserManagementRecord>("/users", input),
    update: (id: string, input: AdminUpdateUserInput) =>
      api.patch<UserManagementRecord>(`/users/${id}`, input),
    resetPassword: (id: string, input: AdminResetPasswordInput) =>
      api.post<{ reset: boolean }>(`/users/${id}/reset-password`, input),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/users/${id}`),
  },

  events: {
    getStreamUrl: () => buildSignedUrl("/events"),
    broadcast: (
      message: string,
      event?: SseEventType,
      data?: Record<string, unknown>,
    ) => api.post<{ broadcasted: boolean }>("/events/broadcast", { message, event, data }),
  },

  files: {
    browse: (query?: FileBrowseQuery) =>
      api.get<FileBrowseResponse>("/files/browse", {
        path: query?.path,
        sort: query?.sort,
        q: query?.q,
      }),
    getDownloadUrl: (path: string, inline = false) =>
      buildSignedUrl("/files/download", {
        path,
        inline: inline ? "1" : undefined,
      }),
    getThumbnailUrl: (path: string, size = 320) =>
      buildSignedUrl("/files/thumbnail", {
        path,
        size,
      }),
    mkdir: (input: CreateDirectoryInput) =>
      api.post<CreateDirectoryResult>("/files/mkdir", input),
    rename: (input: RenameFileEntryInput) =>
      api.patch<RenameFileEntryResult>("/files/rename", input),
    move: (input: BatchFileEntriesTransferInput) =>
      api.post<BatchFileEntriesTransferResult>("/files/entries/move", input),
    copy: (input: BatchFileEntriesTransferInput) =>
      api.post<BatchFileEntriesTransferResult>("/files/entries/copy", input),
    delete: (input: BatchFileEntriesDeleteInput) =>
      api.post<BatchFileEntriesDeleteResult>("/files/entries/delete", input),
    triggerZipDownload: (input: BatchFileEntriesZipInput) => {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = buildSignedUrl("/files/entries/download-zip");
      form.style.display = "none";

      const payloadInput = document.createElement("input");
      payloadInput.type = "hidden";
      payloadInput.name = "payload";
      payloadInput.value = JSON.stringify(input);
      form.appendChild(payloadInput);

      document.body.appendChild(form);
      form.submit();
      document.body.removeChild(form);
    },
  },

  downloads: {
    list: (query?: QueryDownloadsInput) =>
      api.get<{ jobs: DownloadJobRecord[]; pagination: PaginatedResponse<DownloadJobRecord>["pagination"] }>(
        "/downloads",
        {
          page: query?.page,
          limit: query?.limit,
          status: query?.status,
          engine: query?.engine,
        },
      ),
    getById: (id: string) => api.get<DownloadJobRecord>(`/downloads/${id}`),
    getLogStreamUrl: (id: string) =>
      buildSignedUrl(`/downloads/${encodeURIComponent(id)}/logs/stream`),
    enqueue: (input: EnqueueDownloadsInput) =>
      api.post<EnqueueDownloadsResult>("/downloads", input),
    cancel: (id: string) => api.post<DownloadJobRecord>(`/downloads/${id}/cancel`),
    retry: (id: string) => api.post<DownloadJobRecord>(`/downloads/${id}/retry`),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/downloads/${id}`),
  },

  watches: {
    list: () => api.get<DownloadWatchRecord[]>("/watches"),
    create: (input: CreateDownloadWatchInput) =>
      api.post<DownloadWatchRecord>("/watches", input),
    update: (id: string, input: UpdateDownloadWatchInput) =>
      api.patch<DownloadWatchRecord>(`/watches/${encodeURIComponent(id)}`, input),
    delete: (id: string) =>
      api.delete<{ deleted: boolean }>(`/watches/${encodeURIComponent(id)}`),
    runNow: (id: string) =>
      api.post<RunDownloadWatchResult>(`/watches/${encodeURIComponent(id)}/run`),
  },

  dashboard: {
    downloads: () => api.get<DownloadStats>("/dashboard/downloads"),
    activity: (days = 14) =>
      api.get<DownloadActivityResponse>("/dashboard/activity", { days }),
    storage: () => api.get<FileStorageStats>("/dashboard/storage"),
  },

  proxies: {
    list: () => api.get<ProxyListResponse>("/proxies"),
    create: (input: CreateProxyInput) => api.post<ProxyRecord>("/proxies", input),
    bulkCreate: (input: BulkCreateProxiesInput) =>
      api.post<BulkCreateProxiesResult>("/proxies/bulk", input),
    update: (id: string, input: UpdateProxyInput) =>
      api.patch<ProxyRecord>(`/proxies/${encodeURIComponent(id)}`, input),
    delete: (id: string) =>
      api.delete<{ deleted: boolean }>(`/proxies/${encodeURIComponent(id)}`),
    updateConfig: (input: UpdateProxyConfigInput) =>
      api.patch<ProxyRoutingConfig>("/proxies/config", input),
    testOne: (id: string) =>
      api.post<ProxyTestResult>(`/proxies/${encodeURIComponent(id)}/test`),
    testAll: () => api.post<ProxyTestAllResult>("/proxies/test-all"),
  },

  siteProfiles: {
    list: () => api.get<SiteProfileRecord[]>("/site-profiles"),
    create: (input: CreateSiteProfileInput) =>
      api.post<SiteProfileRecord>("/site-profiles", input),
    update: (id: string, input: UpdateSiteProfileInput) =>
      api.patch<SiteProfileRecord>(
        `/site-profiles/${encodeURIComponent(id)}`,
        input,
      ),
    delete: (id: string) =>
      api.delete<{ deleted: boolean }>(
        `/site-profiles/${encodeURIComponent(id)}`,
      ),
    startPixivOAuth: () =>
      api.post<PixivOAuthStartResult>("/site-profiles/oauth/pixiv/start"),
    exchangePixivOAuth: (input: PixivOAuthExchangeInput) =>
      api.post<PixivOAuthExchangeResult>(
        "/site-profiles/oauth/pixiv/exchange",
        input,
      ),
  },
};
