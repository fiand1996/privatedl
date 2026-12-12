import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import { FileCategory } from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { FilesService } from "./files.service.js";

const THUMBS_DIR_NAME = ".privatedl-thumbs";
const MAX_CONCURRENT_FFMPEG = 3;
const FFMPEG_TIMEOUT_MS = 15_000;

const VIDEO_EXTS = new Set([
  ".mp4",
  ".mkv",
  ".webm",
  ".mov",
  ".avi",
  ".flv",
  ".m4v",
  ".ts",
  ".wmv",
]);
const IMAGE_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".avif",
  ".bmp",
  ".svg",
  ".heic",
]);

const inFlight = new Map<string, Promise<ResolvedThumbnail>>();

let activeFfmpeg = 0;
const waitQueue: Array<() => void> = [];

async function acquireFfmpegSlot(): Promise<void> {
  if (activeFfmpeg < MAX_CONCURRENT_FFMPEG) {
    activeFfmpeg++;
    return;
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeFfmpeg++;
      resolve();
    });
  });
}

function releaseFfmpegSlot(): void {
  activeFfmpeg = Math.max(0, activeFfmpeg - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function runFfmpegThumbnail(
  inputAbs: string,
  outputTmpAbs: string,
  size: number,
  seekSeconds: number | null,
): Promise<boolean> {
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  if (seekSeconds !== null) {
    args.push("-ss", String(seekSeconds));
  }
  args.push(
    "-i",
    inputAbs,
    "-frames:v",
    "1",
    "-vf",
    `scale='min(${size},iw)':'min(${size},ih)':force_original_aspect_ratio=decrease`,
    "-q:v",
    "4",
    "-f",
    "image2",
    outputTmpAbs,
  );

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    let child;
    try {
      child = spawn(CONFIG.FFMPEG_BIN, args, {
        stdio: ["ignore", "ignore", "ignore"],
        windowsHide: true,
      });
    } catch {
      finish(false);
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish(false);
    }, FFMPEG_TIMEOUT_MS);
    timer.unref();

    child.on("error", () => {
      clearTimeout(timer);
      finish(false);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      finish(code === 0);
    });
  });
}

async function fileHasContent(absPath: string): Promise<boolean> {
  try {
    const st = await fsp.stat(absPath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

export interface ResolvedThumbnail {
  absPath: string;
  mimeType: string;
  etag: string;
}

export class ThumbnailService {
  static async resolveThumbnail(
    userId: string,
    rawPath: string,
    requestedSize = 320,
  ): Promise<ResolvedThumbnail> {
    const size = Math.max(64, Math.min(640, Math.floor(requestedSize || 320)));
    const target = FilesService.resolveUserPath(userId, rawPath);
    if (!target.relPosix) {
      throw new BadRequestError("Cannot generate thumbnail for root directory");
    }

    let stat;
    try {
      stat = await fsp.stat(target.absPath);
    } catch {
      throw new NotFoundError("File not found");
    }
    if (!stat.isFile()) {
      throw new BadRequestError("Thumbnails are only supported for files");
    }

    const ext = path.extname(target.absPath).toLowerCase();
    const isImage = IMAGE_EXTS.has(ext);
    const isVideo = VIDEO_EXTS.has(ext);
    if (!isImage && !isVideo) {
      throw new BadRequestError("Thumbnails are only supported for image and video files");
    }

    const hash = crypto
      .createHash("sha256")
      .update(`${target.relPosix}|${stat.mtimeMs}|${stat.size}|${size}`)
      .digest("hex")
      .slice(0, 32);
    const etag = `"thumb-${hash}"`;

    // SVG is already tiny vector — serve directly without rasterizing
    if (ext === ".svg") {
      return {
        absPath: target.absPath,
        mimeType: "image/svg+xml",
        etag,
      };
    }

    const thumbsDir = path.join(target.rootAbs, THUMBS_DIR_NAME);
    const cacheAbs = path.join(thumbsDir, `${hash}.jpg`);

    if (await fileHasContent(cacheAbs)) {
      return { absPath: cacheAbs, mimeType: "image/jpeg", etag };
    }

    const inflightKey = `${userId}:${hash}`;
    const existingPromise = inFlight.get(inflightKey);
    if (existingPromise) {
      return existingPromise;
    }

    const category = isVideo ? FileCategory.VIDEO : FileCategory.IMAGE;
    const task = this.generateThumbnail({
      inputAbs: target.absPath,
      thumbsDir,
      cacheAbs,
      size,
      category,
      etag,
      fallbackMime:
        ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".gif"
              ? "image/gif"
              : "image/jpeg",
    }).finally(() => {
      inFlight.delete(inflightKey);
    });

    inFlight.set(inflightKey, task);
    return task;
  }

  private static async generateThumbnail(params: {
    inputAbs: string;
    thumbsDir: string;
    cacheAbs: string;
    size: number;
    category: FileCategory;
    etag: string;
    fallbackMime: string;
  }): Promise<ResolvedThumbnail> {
    const { inputAbs, thumbsDir, cacheAbs, size, category, etag, fallbackMime } =
      params;

    await fsp.mkdir(thumbsDir, { recursive: true });
    const tmpAbs = `${cacheAbs}.tmp-${crypto.randomUUID()}.jpg`;

    await acquireFfmpegSlot();
    try {
      let ok = false;
      if (category === FileCategory.VIDEO) {
        // Seek to 1s first to avoid black intro frames; fall back to 0s for short clips
        ok =
          (await runFfmpegThumbnail(inputAbs, tmpAbs, size, 1)) &&
          (await fileHasContent(tmpAbs));
        if (!ok) {
          await fsp.rm(tmpAbs, { force: true }).catch(() => {});
          ok =
            (await runFfmpegThumbnail(inputAbs, tmpAbs, size, 0)) &&
            (await fileHasContent(tmpAbs));
        }
      } else {
        ok =
          (await runFfmpegThumbnail(inputAbs, tmpAbs, size, null)) &&
          (await fileHasContent(tmpAbs));
      }

      if (ok) {
        await fsp.rename(tmpAbs, cacheAbs);
        return { absPath: cacheAbs, mimeType: "image/jpeg", etag };
      }

      await fsp.rm(tmpAbs, { force: true }).catch(() => {});

      // For images, gracefully fall back to the original file if ffmpeg cannot decode or is missing
      if (category === FileCategory.IMAGE) {
        return { absPath: inputAbs, mimeType: fallbackMime, etag };
      }

      throw new NotFoundError("Unable to generate video thumbnail");
    } finally {
      releaseFfmpegSlot();
    }
  }
}
