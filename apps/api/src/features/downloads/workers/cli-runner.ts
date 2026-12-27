import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DownloadEngine } from "@repo/contracts";

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_REGEX = /\u001B\[[0-9;]*[a-zA-Z]/g;

const MAX_STDERR_LINES = 60;
const MAX_STDOUT_LINES = 30;
const MAX_ERROR_MESSAGE_LENGTH = 1000;
const DEFAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes without output -> stalled process
const SOCKET_TIMEOUT_SECONDS = 30;

const GALLERY_HOST_PATTERNS: RegExp[] = [
  /(^|\.)pixiv\.net$/i,
  /(^|\.)danbooru\.donmai\.us$/i,
  /(^|\.)gelbooru\.com$/i,
  /(^|\.)safebooru\.org$/i,
  /(^|\.)yande\.re$/i,
  /(^|\.)konachan\.(com|net)$/i,
  /(^|\.)sankakucomplex\.com$/i,
  /(^|\.)rule34\.xxx$/i,
  /(^|\.)zerochan\.net$/i,
  /(^|\.)mangadex\.org$/i,
  /(^|\.)nhentai\.net$/i,
  /(^|\.)e-hentai\.org$/i,
  /(^|\.)exhentai\.org$/i,
  /(^|\.)hitomi\.la$/i,
  /(^|\.)dynasty-scans\.com$/i,
  /(^|\.)imgur\.com$/i,
  /(^|\.)deviantart\.com$/i,
  /(^|\.)artstation\.com$/i,
  /(^|\.)fanbox\.cc$/i,
  /(^|\.)kemono\.(su|party|cr)$/i,
  /(^|\.)coomer\.(su|party|st)$/i,
  /(^|\.)flickr\.com$/i,
  /(^|\.)pinterest\.[a-z.]+$/i,
  /(^|\.)tumblr\.com$/i,
];

const UNSUPPORTED_URL_PATTERNS: RegExp[] = [
  /Unsupported URL/i,
  /No suitable extractor/i,
  /unsupported url/i,
];

const PERMANENT_ERROR_PATTERNS: RegExp[] = [
  ...UNSUPPORTED_URL_PATTERNS,
  /Video unavailable/i,
  /Private video/i,
  /This video has been removed/i,
  /This video is no longer available/i,
  /Requested format is not available/i,
  /is not a valid URL/i,
  /HTTP Error 401/i,
  /HTTP Error 403/i,
  /HTTP Error 404/i,
  /HTTP Error 410/i,
  /\b404 Not Found\b/i,
  /\b403 Forbidden\b/i,
  /\b401 Unauthorized\b/i,
  /NotFoundError/i,
  /AuthorizationError/i,
];

const PROXY_FAILURE_PATTERNS: RegExp[] = [
  /Unable to connect to proxy/i,
  /ProxyError/i,
  /Proxy Authentication Required/i,
  /HTTP Error 407/i,
  /HTTP Error 429/i,
  /Too Many Requests/i,
  /Connection refused/i,
  /Connection reset/i,
  /Connection timed out/i,
  /Read timed out/i,
  /SOCKS/i,
  /Tunnel connection failed/i,
  /Remote end closed connection/i,
  /Failed to establish a new connection/i,
  /Name or service not known/i,
  /Temporary failure in name resolution/i,
  /HTTP Error 403/i,
  /\b403 Forbidden\b/i,
];

export type ConcreteDownloadEngine = DownloadEngine.YTDLP | DownloadEngine.GALLERYDL;

export const ARCHIVE_MARKER_PREFIX = "__PRIVATEDL_ARCHIVE__\t";

export interface CliArchiveEntryEvent {
  engine: ConcreteDownloadEngine;
  archiveKey: string;
  relPath: string;
}

export interface CliProgressUpdate {
  progressPercent?: number;
  downloadedItems?: number;
  totalItems?: number;
  title?: string;
  outputPath?: string;
}

export interface CliRunOptions {
  engine: ConcreteDownloadEngine;
  bin: string;
  url: string;
  userRootAbs: string;
  outputDirAbs: string;
  ffmpegBin?: string;
  proxyUrl?: string | null;
  extraArgs?: string[];
  initialDownloadedItems?: number;
  inactivityTimeoutMs?: number;
  onSpawn?: (child: ChildProcess) => void;
  onProgress?: (update: CliProgressUpdate) => void;
  onArchiveEntry?: (entry: CliArchiveEntryEvent) => void;
  onLog?: (stream: "stdout" | "stderr", line: string) => void;
}

export interface CliRunResult {
  ok: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  errorMessage: string | null;
  isUnsupportedUrl: boolean;
  isPermanentError: boolean;
  isSpawnError: boolean;
  progressPercent: number | null;
  downloadedItems: number;
  totalItems: number | null;
  title: string | null;
  outputPath: string | null;
}

export function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_REGEX, "");
}

export function sanitizeErrorMessage(raw: string): string {
  const cleaned = stripAnsi(raw)
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" | ");

  if (!cleaned) return "";
  if (cleaned.length <= MAX_ERROR_MESSAGE_LENGTH) return cleaned;
  return `${cleaned.slice(0, MAX_ERROR_MESSAGE_LENGTH - 3)}...`;
}

/**
 * Extracts the most relevant error message directly from the binary's stderr/stdout output.
 */
export function extractBinaryErrorMessage(
  engine: ConcreteDownloadEngine,
  stderrLines: string[],
  stdoutLines: string[],
  exitCode: number | null,
  signal: NodeJS.Signals | null,
): string {
  const cleanStderr = stderrLines
    .map((l) => stripAnsi(l).trim())
    .filter(Boolean);
  const cleanStdout = stdoutLines
    .map((l) => stripAnsi(l).trim())
    .filter(Boolean);

  if (engine === DownloadEngine.YTDLP) {
    // yt-dlp writes errors prefixed with "ERROR:" to stderr (sometimes stdout)
    const ytdlpErrors = [...cleanStderr, ...cleanStdout]
      .filter((line) => /^ERROR:/i.test(line))
      .map((line) => line.replace(/^ERROR:\s*/i, "").trim())
      .filter(Boolean);

    if (ytdlpErrors.length > 0) {
      const uniqueTail = Array.from(new Set(ytdlpErrors)).slice(-2);
      return sanitizeErrorMessage(uniqueTail.join("\n"));
    }
  } else {
    // gallery-dl writes "[extractor][error] ..." or "gallery-dl: error: ..."
    const galleryErrors = [...cleanStderr, ...cleanStdout]
      .filter(
        (line) =>
          /^\[[^\]]+\]\[error\]/i.test(line) ||
          /^(?:gallery-dl:\s*)?error:/i.test(line),
      )
      .map((line) => line.trim())
      .filter(Boolean);

    if (galleryErrors.length > 0) {
      const uniqueTail = Array.from(new Set(galleryErrors)).slice(-2);
      return sanitizeErrorMessage(uniqueTail.join("\n"));
    }
  }

  // Prefer non-warning stderr lines over warnings
  const nonWarningStderr = cleanStderr.filter(
    (line) => !/^(?:WARNING:|\[[^\]]+\]\[warning\])/i.test(line),
  );
  if (nonWarningStderr.length > 0) {
    return sanitizeErrorMessage(nonWarningStderr.slice(-3).join("\n"));
  }

  if (cleanStderr.length > 0) {
    return sanitizeErrorMessage(cleanStderr.slice(-3).join("\n"));
  }

  if (cleanStdout.length > 0) {
    return sanitizeErrorMessage(cleanStdout.slice(-2).join("\n"));
  }

  if (signal) {
    return `${engine} was terminated by signal ${signal}`;
  }
  return `${engine} exited with code ${exitCode ?? "unknown"}`;
}

export function isUnsupportedUrlError(message: string | null): boolean {
  if (!message) return false;
  return UNSUPPORTED_URL_PATTERNS.some((pattern) => pattern.test(message));
}

export function isPermanentBinaryError(
  message: string | null,
  usedProxy = false,
): boolean {
  if (!message) return false;
  // When routed through a proxy, 403/407/429 or geo/IP AuthorizationError may be proxy-specific — allow retry on another proxy
  if (
    usedProxy &&
    /HTTP Error 403|\b403 Forbidden\b|AuthorizationError/i.test(message)
  ) {
    return false;
  }
  return PERMANENT_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export function isProxyFailureError(message: string | null): boolean {
  if (!message) return false;
  return PROXY_FAILURE_PATTERNS.some((pattern) => pattern.test(message));
}

export function chooseEngineOrder(
  requested: DownloadEngine,
  url: string,
): ConcreteDownloadEngine[] {
  if (requested === DownloadEngine.YTDLP) {
    return [DownloadEngine.YTDLP];
  }
  if (requested === DownloadEngine.GALLERYDL) {
    return [DownloadEngine.GALLERYDL];
  }

  try {
    const hostname = new URL(url).hostname;
    if (GALLERY_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
      return [DownloadEngine.GALLERYDL, DownloadEngine.YTDLP];
    }
  } catch {
    // fallback to yt-dlp first
  }

  return [DownloadEngine.YTDLP, DownloadEngine.GALLERYDL];
}

export function buildCliArgs(options: {
  engine: ConcreteDownloadEngine;
  url: string;
  userRootAbs: string;
  outputDirAbs: string;
  ffmpegBin?: string;
  proxyUrl?: string | null;
  extraArgs?: string[];
}): string[] {
  const { engine, url, userRootAbs, outputDirAbs, ffmpegBin, proxyUrl, extraArgs } =
    options;

  if (engine === DownloadEngine.YTDLP) {
    const archiveFile = path.join(userRootAbs, ".privatedl-archive.txt");
    const args = [
      "--newline",
      "--no-color",
      "--no-simulate",
      "--no-quiet",
      "--progress",
      "--continue",
      "--socket-timeout",
      String(SOCKET_TIMEOUT_SECONDS),
      "--retries",
      "3",
      "--fragment-retries",
      "3",
      "--download-archive",
      archiveFile,
      "--print",
      `after_move:${ARCHIVE_MARKER_PREFIX}%(extractor_key)s\t%(id)s\t%(filepath)s`,
      "--paths",
      outputDirAbs,
    ];

    if (ffmpegBin && ffmpegBin !== "ffmpeg") {
      args.push("--ffmpeg-location", ffmpegBin);
    }

    if (proxyUrl) {
      args.push("--proxy", proxyUrl);
    }

    if (extraArgs && extraArgs.length > 0) {
      args.push(...extraArgs);
    }

    args.push("--", url);
    return args;
  }

  // gallery-dl uses an SQLite3 file for --download-archive (kept separate from yt-dlp's text archive)
  const galleryArchiveFile = path.join(
    userRootAbs,
    ".privatedl-gallerydl-archive.sqlite3",
  );
  const args = [
    "--destination",
    outputDirAbs,
    "--download-archive",
    galleryArchiveFile,
    "--option",
    'archive-pragma=["journal_mode=WAL"]',
    "--option",
    `timeout=${SOCKET_TIMEOUT_SECONDS}`,
    "--option",
    "retries=3",
    // Auto-convert Pixiv/Danbooru Ugoira archives to universally playable H.264 MP4 via ffmpeg.
    // Keep extractor.ugoira=true (single zip download) instead of --ugoira's default "original"
    // so gallery-dl tracks 1 final .mp4 file and 1 archive key per Ugoira (not N frame entries).
    "--ugoira",
    "mp4",
    "--option",
    "extractor.ugoira=true",
    "-O",
    'ffmpeg-args=["-c:v","libx264","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart","-an"]',
    "--Print",
    `after:${ARCHIVE_MARKER_PREFIX}{_archive_key}\t{_path}`,
  ];

  if (ffmpegBin && ffmpegBin !== "ffmpeg") {
    args.push("-O", `ffmpeg-location=${ffmpegBin}`);
  }

  if (proxyUrl) {
    args.push("--proxy", proxyUrl);
  }

  if (extraArgs && extraArgs.length > 0) {
    args.push(...extraArgs);
  }

  args.push("--", url);
  return args;
}

function toUserRelativePosix(userRootAbs: string, candidatePath: string): string | null {
  const resolved = path.isAbsolute(candidatePath)
    ? candidatePath
    : path.resolve(userRootAbs, candidatePath);
  const directRel = path.relative(userRootAbs, resolved);
  if (directRel && !directRel.startsWith("..") && !path.isAbsolute(directRel)) {
    return directRel.split(path.sep).join("/");
  }

  // Handle symlinked roots (e.g. /var -> /private/var on macOS)
  try {
    const realRoot = fs.realpathSync(userRootAbs);
    const realCandidate = fs.existsSync(resolved)
      ? fs.realpathSync(resolved)
      : resolved;
    const realRel = path.relative(realRoot, realCandidate);
    if (realRel && !realRel.startsWith("..") && !path.isAbsolute(realRel)) {
      return realRel.split(path.sep).join("/");
    }
  } catch {
    // ignore realpath failures
  }

  return null;
}

function inferTitleFromFilePath(filePath: string): string | null {
  const base = path.basename(filePath);
  if (!base) return null;
  const ext = path.extname(base);
  const stem = ext ? base.slice(0, base.length - ext.length) : base;
  return stem.trim() || null;
}

export function parseYtDlpLine(
  rawLine: string,
  userRootAbs: string,
  state: {
    downloadedItems: number;
    currentItemIndex?: number | null;
    totalItems: number | null;
    progressPercent: number | null;
    title: string | null;
    outputPath: string | null;
    sawActualDownload?: boolean;
  },
): CliProgressUpdate | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // Playlist / multi-item progress: "[download] Downloading item 2 of 10"
  const itemMatch = line.match(/^\[download\]\s+Downloading item\s+(\d+)\s+of\s+(\d+)/i);
  if (itemMatch) {
    const current = Number(itemMatch[1]);
    const total = Number(itemMatch[2]);
    if (Number.isFinite(current) && Number.isFinite(total) && total > 0) {
      state.currentItemIndex = current;
      state.totalItems = total;
      state.downloadedItems = Math.max(state.downloadedItems, Math.max(0, current - 1));
      return {
        downloadedItems: state.downloadedItems,
        totalItems: state.totalItems,
      };
    }
  }

  // Percentage progress: "[download]  42.5% of   12.34MiB at ..."
  const pctMatch = line.match(/^\[download\]\s+(\d+(?:\.\d+)?)%/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct)) {
      const clamped = Math.max(0, Math.min(100, pct));
      state.progressPercent = clamped;
      if (clamped >= 100) {
        const targetCount = state.currentItemIndex ?? 1;
        state.downloadedItems = Math.max(state.downloadedItems, targetCount);
        state.sawActualDownload = true;
      }
      return {
        progressPercent: clamped,
        downloadedItems: state.downloadedItems,
      };
    }
  }

  // Destination or merged output file
  const destMatch =
    line.match(/^\[download\]\s+Destination:\s+(.+)$/i) ??
    line.match(/^\[Merger\]\s+Merging formats into\s+"(.+)"$/i) ??
    line.match(/^\[ExtractAudio\]\s+Destination:\s+(.+)$/i);
  if (destMatch?.[1]) {
    const rawDest = destMatch[1].trim();
    const rel = toUserRelativePosix(userRootAbs, rawDest);
    const title = inferTitleFromFilePath(rawDest);
    if (rel) state.outputPath = rel;
    if (title && !state.title) state.title = title;
    state.sawActualDownload = true;
    return {
      ...(rel ? { outputPath: rel } : {}),
      ...(state.title ? { title: state.title } : {}),
    };
  }

  // Already downloaded / recorded in archive (do not inflate count on resume)
  const alreadyMatch = line.match(
    /^\[download\]\s+(.+?)\s+has already been (?:downloaded|recorded in the archive)/i,
  );
  if (alreadyMatch) {
    state.progressPercent = 100;
    const candidate = alreadyMatch[1]?.trim();
    if (candidate) {
      const rel = toUserRelativePosix(userRootAbs, candidate);
      if (rel) state.outputPath = rel;
      if (!state.title) {
        const title = inferTitleFromFilePath(candidate);
        if (title) state.title = title;
      }
    }
    return {
      progressPercent: 100,
      ...(state.outputPath ? { outputPath: state.outputPath } : {}),
      ...(state.title ? { title: state.title } : {}),
    };
  }

  return null;
}

export function parseGalleryDlLine(
  rawLine: string,
  userRootAbs: string,
  outputDirAbs: string,
  state: {
    downloadedItems: number;
    title: string | null;
    outputPath: string | null;
    lastDownloadedRelPath?: string | null;
    sawActualDownload?: boolean;
  },
): CliProgressUpdate | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // Ignore gallery-dl diagnostic lines like "[pixiv][info] ..."
  if (/^\[[^\]]+\]\[(debug|info|warning|error)\]/i.test(line)) {
    return null;
  }

  // gallery-dl outputs downloaded file paths on stdout, and "# <path>" for skipped/existing files
  const isSkipped = line.startsWith("# ");
  const candidate = isSkipped ? line.slice(2).trim() : line;
  if (!candidate) return null;

  const resolved = path.isAbsolute(candidate)
    ? candidate
    : path.resolve(outputDirAbs, candidate);
  const rel = toUserRelativePosix(userRootAbs, resolved);
  if (!rel) return null;

  if (!isSkipped) {
    state.downloadedItems += 1;
    state.lastDownloadedRelPath = rel;
    state.sawActualDownload = true;
  }
  state.outputPath = rel;
  if (!state.title) {
    const parentName = path.basename(path.dirname(resolved));
    const title =
      parentName && path.resolve(path.dirname(resolved)) !== path.resolve(userRootAbs)
        ? parentName
        : inferTitleFromFilePath(resolved);
    if (title) state.title = title;
  }

  return {
    downloadedItems: state.downloadedItems,
    outputPath: rel,
    ...(state.title ? { title: state.title } : {}),
  };
}

function appendBounded(buffer: string[], line: string, maxLines: number): void {
  const trimmed = line.trim();
  if (!trimmed) return;
  buffer.push(trimmed);
  if (buffer.length > maxLines) {
    buffer.shift();
  }
}

export function killChildProcessTree(
  child: ChildProcess,
  signal: NodeJS.Signals,
): void {
  if (
    process.platform !== "win32" &&
    typeof child.pid === "number" &&
    child.pid > 0
  ) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Process group may have already exited or child is not a group leader; fall back to direct kill
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Process may have already exited
  }
}

export function runNativeDownloaderCli(options: CliRunOptions): Promise<CliRunResult> {
  const {
    engine,
    bin,
    url,
    userRootAbs,
    outputDirAbs,
    ffmpegBin,
    proxyUrl,
    extraArgs,
    initialDownloadedItems = 0,
    inactivityTimeoutMs = DEFAULT_INACTIVITY_TIMEOUT_MS,
    onSpawn,
    onProgress,
    onArchiveEntry,
    onLog,
  } = options;

  const args = buildCliArgs({
    engine,
    url,
    userRootAbs,
    outputDirAbs,
    ffmpegBin,
    proxyUrl,
    extraArgs,
  });

  return new Promise<CliRunResult>((resolve) => {
    const stderrLines: string[] = [];
    const stdoutLines: string[] = [];
    const state = {
      downloadedItems: Math.max(0, Math.floor(initialDownloadedItems)),
      currentItemIndex: null as number | null,
      totalItems: null as number | null,
      progressPercent: null as number | null,
      title: null as string | null,
      outputPath: null as string | null,
      lastDownloadedRelPath: null as string | null,
      sawActualDownload: false,
    };

    let stdoutRemainder = "";
    let stderrRemainder = "";
    let settled = false;
    let timedOut = false;
    let inactivityTimer: NodeJS.Timeout | null = null;
    let forceKillTimer: NodeJS.Timeout | null = null;
    let exitDrainTimer: NodeJS.Timeout | null = null;

    const clearWatchdogs = (): void => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
      if (forceKillTimer) {
        clearTimeout(forceKillTimer);
        forceKillTimer = null;
      }
      if (exitDrainTimer) {
        clearTimeout(exitDrainTimer);
        exitDrainTimer = null;
      }
    };

    const finish = (result: CliRunResult): void => {
      if (settled) return;
      settled = true;
      clearWatchdogs();
      resolve(result);
    };

    let child: ChildProcess;
    try {
      child = spawn(bin, args, {
        cwd: outputDirAbs,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
        env: {
          ...process.env,
          NO_COLOR: "1",
          PYTHONUNBUFFERED: "1",
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      finish({
        ok: false,
        exitCode: null,
        signal: null,
        errorMessage: `Failed to spawn ${engine} (${bin}): ${msg}`,
        isUnsupportedUrl: false,
        isPermanentError: true,
        isSpawnError: true,
        progressPercent: null,
        downloadedItems: 0,
        totalItems: null,
        title: null,
        outputPath: null,
      });
      return;
    }

    const armInactivityWatchdog = (): void => {
      if (!Number.isFinite(inactivityTimeoutMs) || inactivityTimeoutMs <= 0) {
        return;
      }
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        timedOut = true;
        killChildProcessTree(child, "SIGTERM");
        forceKillTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            killChildProcessTree(child, "SIGKILL");
          }
        }, 5000);
        forceKillTimer.unref();
      }, inactivityTimeoutMs);
      inactivityTimer.unref();
    };

    armInactivityWatchdog();
    onSpawn?.(child);

    const handleStdoutLine = (line: string): void => {
      const cleanLine = stripAnsi(line).replace(/\r$/, "");
      if (cleanLine.startsWith(ARCHIVE_MARKER_PREFIX)) {
        const payload = cleanLine.slice(ARCHIVE_MARKER_PREFIX.length);
        if (engine === DownloadEngine.YTDLP) {
          const [extractorKey, itemId, ...restFilepath] = payload.split("\t");
          const rawFilepath = restFilepath.join("\t");
          if (
            extractorKey &&
            itemId &&
            rawFilepath &&
            extractorKey !== "NA" &&
            itemId !== "NA" &&
            rawFilepath !== "NA"
          ) {
            const relPath = toUserRelativePosix(userRootAbs, rawFilepath.trim());
            if (relPath) {
              const archiveKey = `${extractorKey.trim().toLowerCase()} ${itemId.trim()}`;
              state.sawActualDownload = true;
              onArchiveEntry?.({
                engine: DownloadEngine.YTDLP,
                archiveKey,
                relPath,
              });
            }
          }
        } else {
          const tabIdx = payload.indexOf("\t");
          const rawArchiveKey = tabIdx >= 0 ? payload.slice(0, tabIdx) : payload;
          const rawPostPath = tabIdx >= 0 ? payload.slice(tabIdx + 1) : undefined;
          const archiveKey = rawArchiveKey.trim();
          const postRelPath =
            rawPostPath && rawPostPath.trim() && rawPostPath.trim() !== "None"
              ? toUserRelativePosix(userRootAbs, rawPostPath.trim())
              : null;
          const relPath = postRelPath ?? state.lastDownloadedRelPath;
          state.lastDownloadedRelPath = null;
          if (postRelPath) {
            state.outputPath = postRelPath;
          }
          if (archiveKey && archiveKey !== "None" && relPath) {
            onArchiveEntry?.({
              engine: DownloadEngine.GALLERYDL,
              archiveKey,
              relPath,
            });
          }
        }
        return;
      }

      appendBounded(stdoutLines, line, MAX_STDOUT_LINES);
      if (line.trim()) {
        onLog?.("stdout", line);
      }
      const update =
        engine === DownloadEngine.YTDLP
          ? parseYtDlpLine(line, userRootAbs, state)
          : parseGalleryDlLine(line, userRootAbs, outputDirAbs, state);
      if (update) {
        onProgress?.(update);
      }
    };

    const handleStderrLine = (line: string): void => {
      appendBounded(stderrLines, line, MAX_STDERR_LINES);
      if (line.trim()) {
        onLog?.("stderr", line);
      }
    };

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      armInactivityWatchdog();
      const combined = stdoutRemainder + chunk;
      const lines = combined.split(/\r?\n|\r/);
      stdoutRemainder = lines.pop() ?? "";
      for (const line of lines) {
        handleStdoutLine(line);
      }
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      armInactivityWatchdog();
      const combined = stderrRemainder + chunk;
      const lines = combined.split(/\r?\n|\r/);
      stderrRemainder = lines.pop() ?? "";
      for (const line of lines) {
        handleStderrLine(line);
      }
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      const errorMessage =
        err.code === "ENOENT"
          ? `Binary "${bin}" for ${engine} was not found (ENOENT). Ensure ${engine} is installed and available in PATH.`
          : `Failed to run ${engine} (${bin}): ${err.message}`;

      finish({
        ok: false,
        exitCode: null,
        signal: null,
        errorMessage,
        isUnsupportedUrl: false,
        isPermanentError: true,
        isSpawnError: true,
        progressPercent: state.progressPercent,
        downloadedItems: state.downloadedItems,
        totalItems: state.totalItems,
        title: state.title,
        outputPath: state.outputPath,
      });
    });

    const finalizeExit = (
      code: number | null,
      signal: NodeJS.Signals | null,
    ): void => {
      if (stdoutRemainder) {
        handleStdoutLine(stdoutRemainder);
        stdoutRemainder = "";
      }
      if (stderrRemainder) {
        handleStderrLine(stderrRemainder);
        stderrRemainder = "";
      }

      if (timedOut) {
        const secs = Math.max(1, Math.round(inactivityTimeoutMs / 1000));
        finish({
          ok: false,
          exitCode: code,
          signal,
          errorMessage: `${engine} timed out after ${secs}s with no output (connection or proxy stalled)`,
          isUnsupportedUrl: false,
          isPermanentError: false,
          isSpawnError: false,
          progressPercent: state.progressPercent,
          downloadedItems: state.downloadedItems,
          totalItems: state.totalItems,
          title: state.title,
          outputPath: state.outputPath,
        });
        return;
      }

      if (code === 0) {
        finish({
          ok: true,
          exitCode: 0,
          signal,
          errorMessage: null,
          isUnsupportedUrl: false,
          isPermanentError: false,
          isSpawnError: false,
          progressPercent: 100,
          downloadedItems: Math.max(
            state.downloadedItems,
            state.sawActualDownload ? 1 : 0,
          ),
          totalItems: state.totalItems,
          title: state.title,
          outputPath: state.outputPath,
        });
        return;
      }

      const errorMessage = extractBinaryErrorMessage(
        engine,
        stderrLines,
        stdoutLines,
        code,
        signal,
      );

      finish({
        ok: false,
        exitCode: code,
        signal,
        errorMessage,
        isUnsupportedUrl: isUnsupportedUrlError(errorMessage),
        isPermanentError: isPermanentBinaryError(errorMessage, Boolean(proxyUrl)),
        isSpawnError: false,
        progressPercent: state.progressPercent,
        downloadedItems: state.downloadedItems,
        totalItems: state.totalItems,
        title: state.title,
        outputPath: state.outputPath,
      });
    };

    // Guard against orphaned grandchildren holding stdio pipes open after main child exits
    child.on("exit", (code, signal) => {
      if (settled) return;
      exitDrainTimer = setTimeout(() => {
        finalizeExit(code, signal);
      }, 1000);
      exitDrainTimer.unref();
    });

    child.on("close", (code, signal) => {
      finalizeExit(code, signal);
    });
  });
}
