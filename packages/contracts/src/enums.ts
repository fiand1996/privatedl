// ==========================================
// Enums & Constants
// ==========================================

export enum UserRole {
  ADMIN = "admin",
  USER = "user",
}

export const USER_ROLES = [UserRole.ADMIN, UserRole.USER] as const;

export enum UserStatus {
  ACTIVE = "active",
  SUSPENDED = "suspended",
}

export const USER_STATUSES = [UserStatus.ACTIVE, UserStatus.SUSPENDED] as const;

export enum SseEventType {
  PING = "ping",
  SYSTEM_NOTICE = "system_notice",
  USER_UPDATED = "user_updated",
  USER_DELETED = "user_deleted",
  DOWNLOAD_QUEUED = "download_queued",
  DOWNLOAD_PROGRESS = "download_progress",
  DOWNLOAD_COMPLETED = "download_completed",
  DOWNLOAD_FAILED = "download_failed",
  DOWNLOAD_CANCELLED = "download_cancelled",
  FILES_CHANGED = "files_changed",
}

export const SSE_EVENT_TYPES = [
  SseEventType.PING,
  SseEventType.SYSTEM_NOTICE,
  SseEventType.USER_UPDATED,
  SseEventType.USER_DELETED,
  SseEventType.DOWNLOAD_QUEUED,
  SseEventType.DOWNLOAD_PROGRESS,
  SseEventType.DOWNLOAD_COMPLETED,
  SseEventType.DOWNLOAD_FAILED,
  SseEventType.DOWNLOAD_CANCELLED,
  SseEventType.FILES_CHANGED,
] as const;

export enum ThemeMode {
  DARK = "dark",
  LIGHT = "light",
  SYSTEM = "system",
}

export const THEME_MODES = [
  ThemeMode.DARK,
  ThemeMode.LIGHT,
  ThemeMode.SYSTEM,
] as const;

export enum AccentPreset {
  BLUE = "blue",
  CYAN = "cyan",
  EMERALD = "emerald",
  INDIGO = "indigo",
  VIOLET = "violet",
  AMBER = "amber",
  ROSE = "rose",
  SAGE = "sage",
  MONOCHROME = "monochrome",
  CUSTOM = "custom",
}

export const ACCENT_PRESETS = [
  AccentPreset.BLUE,
  AccentPreset.CYAN,
  AccentPreset.EMERALD,
  AccentPreset.INDIGO,
  AccentPreset.VIOLET,
  AccentPreset.AMBER,
  AccentPreset.ROSE,
  AccentPreset.SAGE,
  AccentPreset.MONOCHROME,
  AccentPreset.CUSTOM,
] as const;

export enum UiDensity {
  COMFORTABLE = "comfortable",
  COMPACT = "compact",
}

export const UI_DENSITIES = [
  UiDensity.COMFORTABLE,
  UiDensity.COMPACT,
] as const;

export interface AppearanceSettings {
  theme: ThemeMode;
  accent: AccentPreset;
  customAccent: string;
  density: UiDensity;
}

export enum SortOrder {
  ASC = "asc",
  DESC = "desc",
}

export const SORT_ORDERS = [SortOrder.ASC, SortOrder.DESC] as const;

export enum UserSortBy {
  CREATED_AT = "createdAt",
  USERNAME = "username",
  ROLE = "role",
  STATUS = "status",
  LAST_LOGIN_AT = "lastLoginAt",
}

export const USER_SORT_FIELDS = [
  UserSortBy.CREATED_AT,
  UserSortBy.USERNAME,
  UserSortBy.ROLE,
  UserSortBy.STATUS,
  UserSortBy.LAST_LOGIN_AT,
] as const;

export enum MoveConflictStrategy {
  RENAME = "rename",
  SKIP = "skip",
}

export const MOVE_CONFLICT_STRATEGIES = [
  MoveConflictStrategy.RENAME,
  MoveConflictStrategy.SKIP,
] as const;

export enum FileEntryKind {
  DIRECTORY = "directory",
  FILE = "file",
}

export const FILE_ENTRY_KINDS = [
  FileEntryKind.DIRECTORY,
  FileEntryKind.FILE,
] as const;

export enum FileCategory {
  VIDEO = "video",
  IMAGE = "image",
  AUDIO = "audio",
  ARCHIVE = "archive",
  DOCUMENT = "document",
  OTHER = "other",
}

export const FILE_CATEGORIES = [
  FileCategory.VIDEO,
  FileCategory.IMAGE,
  FileCategory.AUDIO,
  FileCategory.ARCHIVE,
  FileCategory.DOCUMENT,
  FileCategory.OTHER,
] as const;

export enum FileSortOption {
  NAME_ASC = "name_asc",
  NAME_DESC = "name_desc",
  MODIFIED_DESC = "modified_desc",
  MODIFIED_ASC = "modified_asc",
  SIZE_DESC = "size_desc",
  SIZE_ASC = "size_asc",
}

export const FILE_SORT_OPTIONS = [
  FileSortOption.NAME_ASC,
  FileSortOption.NAME_DESC,
  FileSortOption.MODIFIED_DESC,
  FileSortOption.MODIFIED_ASC,
  FileSortOption.SIZE_DESC,
  FileSortOption.SIZE_ASC,
] as const;

export enum DownloadEngine {
  AUTO = "auto",
  YTDLP = "yt-dlp",
  GALLERYDL = "gallery-dl",
}

export const DOWNLOAD_ENGINES = [
  DownloadEngine.AUTO,
  DownloadEngine.YTDLP,
  DownloadEngine.GALLERYDL,
] as const;

export enum DownloadStatus {
  QUEUED = "queued",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export const DOWNLOAD_STATUSES = [
  DownloadStatus.QUEUED,
  DownloadStatus.RUNNING,
  DownloadStatus.COMPLETED,
  DownloadStatus.FAILED,
  DownloadStatus.CANCELLED,
] as const;

export enum SystemQueueId {
  DOWNLOAD = "download",
}

export const SYSTEM_QUEUE_IDS = [SystemQueueId.DOWNLOAD] as const;

export enum SystemQueueAction {
  PAUSE = "pause",
  RESUME = "resume",
  RETRY_FAILED = "retry-failed",
  CLEAN_FAILED = "clean-failed",
}

export const SYSTEM_QUEUE_ACTIONS = [
  SystemQueueAction.PAUSE,
  SystemQueueAction.RESUME,
  SystemQueueAction.RETRY_FAILED,
  SystemQueueAction.CLEAN_FAILED,
] as const;

export enum ProxyRotationStrategy {
  ROUND_ROBIN = "round_robin",
  RANDOM = "random",
}

export const PROXY_ROTATION_STRATEGIES = [
  ProxyRotationStrategy.ROUND_ROBIN,
  ProxyRotationStrategy.RANDOM,
] as const;

export enum ProxyHealthStatus {
  UNKNOWN = "unknown",
  HEALTHY = "healthy",
  UNHEALTHY = "unhealthy",
}

export const PROXY_HEALTH_STATUSES = [
  ProxyHealthStatus.UNKNOWN,
  ProxyHealthStatus.HEALTHY,
  ProxyHealthStatus.UNHEALTHY,
] as const;

export enum SiteAuthMethod {
  NONE = "none",
  COOKIES = "cookies",
  OAUTH = "oauth",
  USER_PASS = "user_pass",
  HEADERS = "headers",
}

export const SITE_AUTH_METHODS = [
  SiteAuthMethod.NONE,
  SiteAuthMethod.COOKIES,
  SiteAuthMethod.OAUTH,
  SiteAuthMethod.USER_PASS,
  SiteAuthMethod.HEADERS,
] as const;

export enum BrowserProfile {
  AUTO = "auto",
  FIREFOX = "firefox",
  CHROME = "chrome",
}

export const BROWSER_PROFILES = [
  BrowserProfile.AUTO,
  BrowserProfile.FIREFOX,
  BrowserProfile.CHROME,
] as const;

export enum SiteProxyPolicy {
  INHERIT = "inherit",
  DIRECT = "direct",
  PROXY = "proxy",
}

export const SITE_PROXY_POLICIES = [
  SiteProxyPolicy.INHERIT,
  SiteProxyPolicy.DIRECT,
  SiteProxyPolicy.PROXY,
] as const;

export enum VideoQualityPreset {
  BEST = "best",
  BEST_MP4 = "best_mp4",
  P1080 = "1080p",
  P720 = "720p",
  AUDIO_ONLY = "audio_only",
}

export const VIDEO_QUALITY_PRESETS = [
  VideoQualityPreset.BEST,
  VideoQualityPreset.BEST_MP4,
  VideoQualityPreset.P1080,
  VideoQualityPreset.P720,
  VideoQualityPreset.AUDIO_ONLY,
] as const;
