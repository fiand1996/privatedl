// Mirrors packages/contracts/src/enums.ts

enum UserRole {
  admin('admin'),
  user('user');

  const UserRole(this.value);
  final String value;

  static UserRole fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => UserRole.user,
      );
}

enum UserStatus {
  active('active'),
  suspended('suspended');

  const UserStatus(this.value);
  final String value;

  static UserStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => UserStatus.active,
      );
}

enum MoveConflictStrategy {
  rename('rename'),
  skip('skip');

  const MoveConflictStrategy(this.value);
  final String value;
}

enum FileEntryKind {
  directory('directory'),
  file('file');

  const FileEntryKind(this.value);
  final String value;

  static FileEntryKind fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => FileEntryKind.file,
      );
}

enum FileCategory {
  video('video'),
  image('image'),
  audio('audio'),
  archive('archive'),
  document('document'),
  other('other');

  const FileCategory(this.value);
  final String value;

  static FileCategory? fromValue(String? raw) {
    if (raw == null) return null;
    for (final v in values) {
      if (v.value == raw) return v;
    }
    return FileCategory.other;
  }
}

enum FileSortOption {
  nameAsc('name_asc', 'Name (A-Z)'),
  nameDesc('name_desc', 'Name (Z-A)'),
  modifiedDesc('modified_desc', 'Newest'),
  modifiedAsc('modified_asc', 'Oldest'),
  sizeDesc('size_desc', 'Largest'),
  sizeAsc('size_asc', 'Smallest');

  const FileSortOption(this.value, this.label);
  final String value;
  final String label;
}

enum DownloadEngine {
  auto('auto', 'Auto'),
  ytdlp('yt-dlp', 'yt-dlp'),
  gallerydl('gallery-dl', 'gallery-dl');

  const DownloadEngine(this.value, this.label);
  final String value;
  final String label;

  static DownloadEngine fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => DownloadEngine.auto,
      );
}

enum DownloadStatus {
  queued('queued', 'Queued'),
  running('running', 'Running'),
  completed('completed', 'Completed'),
  failed('failed', 'Failed'),
  cancelled('cancelled', 'Cancelled');

  const DownloadStatus(this.value, this.label);
  final String value;
  final String label;

  static DownloadStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => DownloadStatus.queued,
      );
}

enum ProxyRotationStrategy {
  roundRobin('round_robin', 'Round Robin'),
  random('random', 'Random');

  const ProxyRotationStrategy(this.value, this.label);
  final String value;
  final String label;

  static ProxyRotationStrategy fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => ProxyRotationStrategy.roundRobin,
      );
}

enum ProxyHealthStatus {
  unknown('unknown', 'Untested'),
  healthy('healthy', 'Healthy'),
  unhealthy('unhealthy', 'Unhealthy');

  const ProxyHealthStatus(this.value, this.label);
  final String value;
  final String label;

  static ProxyHealthStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => ProxyHealthStatus.unknown,
      );
}

enum SiteAuthMethod {
  none('none', 'None (No Auth)'),
  cookies('cookies', 'Cookies'),
  oauth('oauth', 'OAuth'),
  userPass('user_pass', 'Login'),
  headers('headers', 'Headers');

  const SiteAuthMethod(this.value, this.label);
  final String value;
  final String label;

  static SiteAuthMethod fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => SiteAuthMethod.none,
      );
}

enum BrowserProfile {
  auto('auto', 'Default (Auto)'),
  firefox('firefox', 'Firefox'),
  chrome('chrome', 'Chrome');

  const BrowserProfile(this.value, this.label);
  final String value;
  final String label;

  static BrowserProfile fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => BrowserProfile.auto,
      );
}

enum SiteProxyPolicy {
  inherit('inherit', 'Inherit Global'),
  direct('direct', 'Direct (No Proxy)'),
  proxy('proxy', 'Force Proxy');

  const SiteProxyPolicy(this.value, this.label);
  final String value;
  final String label;

  static SiteProxyPolicy fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => SiteProxyPolicy.inherit,
      );
}

enum VideoQualityPreset {
  best('best', 'Best (Auto)'),
  bestMp4('best_mp4', 'Best MP4'),
  p1080('1080p', 'Max 1080p'),
  p720('720p', 'Max 720p'),
  audioOnly('audio_only', 'Audio Only (MP3)');

  const VideoQualityPreset(this.value, this.label);
  final String value;
  final String label;

  static VideoQualityPreset fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => VideoQualityPreset.best,
      );
}
