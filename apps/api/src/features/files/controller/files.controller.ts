import fs from "node:fs";
import { ZipArchive, type ArchiverError } from "archiver";
import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import {
  BatchFileEntriesDeleteSchema,
  BatchFileEntriesTransferSchema,
  BatchFileEntriesZipSchema,
  CreateDirectorySchema,
  FileBrowseQuerySchema,
  FileDownloadQuerySchema,
  FileThumbnailQuerySchema,
  RenameFileEntrySchema,
} from "../dto/files.dto.js";
import { FilesService } from "../service/files.service.js";
import { ThumbnailService } from "../service/thumbnail.service.js";
import { BadRequestError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("FilesController");

function encodeContentDisposition(
  filename: string,
  disposition: "attachment" | "inline",
): string {
  // HTTP header values must be pure printable ASCII; keep UTF-8 filename in filename* (RFC 5987)
  const safeAscii = filename.replace(/[^\x20-\x7E]|["\\;]/g, "_").trim() || "download";
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

export class FilesController {
  static async browse(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query = FileBrowseQuerySchema.parse(req.query);
      const data = await FilesService.browse(
        (req as AuthenticatedRequest).user.userId,
        query.path,
        query.sort,
        query.q,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async download(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query = FileDownloadQuerySchema.parse(req.query);
      const file = await FilesService.resolveDownloadFile(
        (req as AuthenticatedRequest).user.userId,
        query.path,
      );

      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader(
        "Content-Disposition",
        encodeContentDisposition(
          file.filename,
          query.inline ? "inline" : "attachment",
        ),
      );

      const rangeHeader = req.headers.range;
      if (rangeHeader && file.sizeBytes > 0) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
        if (!match) {
          res.status(416).setHeader("Content-Range", `bytes */${file.sizeBytes}`).end();
          return;
        }
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2]
          ? Math.min(Number(match[2]), file.sizeBytes - 1)
          : file.sizeBytes - 1;

        if (start > end || start >= file.sizeBytes) {
          res.status(416).setHeader("Content-Range", `bytes */${file.sizeBytes}`).end();
          return;
        }

        res.status(206);
        res.setHeader("Content-Range", `bytes ${start}-${end}/${file.sizeBytes}`);
        res.setHeader("Content-Length", String(end - start + 1));

        const stream = fs.createReadStream(file.absPath, { start, end });
        stream.on("error", (err) => next(err));
        stream.pipe(res);
        return;
      }

      res.setHeader("Content-Length", String(file.sizeBytes));
      const stream = fs.createReadStream(file.absPath);
      stream.on("error", (err) => next(err));
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }

  static async thumbnail(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query = FileThumbnailQuerySchema.parse(req.query);
      const thumb = await ThumbnailService.resolveThumbnail(
        (req as AuthenticatedRequest).user.userId,
        query.path,
        query.size,
      );

      res.setHeader("ETag", thumb.etag);
      res.setHeader("Cache-Control", "private, max-age=604800");

      if (req.headers["if-none-match"] === thumb.etag) {
        res.status(304).end();
        return;
      }

      res.setHeader("Content-Type", thumb.mimeType);
      const stream = fs.createReadStream(thumb.absPath);
      stream.on("error", (err) => next(err));
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }

  static async createDirectory(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const body = CreateDirectorySchema.parse(req.body);
      const data = await FilesService.createDirectory(
        (req as AuthenticatedRequest).user.userId,
        body.parentPath,
        body.name,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async renameEntry(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const body = RenameFileEntrySchema.parse(req.body);
      const data = await FilesService.renameEntry(
        (req as AuthenticatedRequest).user.userId,
        body.path,
        body.newName,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async moveEntries(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const body = BatchFileEntriesTransferSchema.parse(req.body);
      const data = await FilesService.transferEntries(
        (req as AuthenticatedRequest).user.userId,
        "move",
        body.paths,
        body.targetPath,
        body.conflictStrategy,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async copyEntries(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const body = BatchFileEntriesTransferSchema.parse(req.body);
      const data = await FilesService.transferEntries(
        (req as AuthenticatedRequest).user.userId,
        "copy",
        body.paths,
        body.targetPath,
        body.conflictStrategy,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async deleteEntries(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const body = BatchFileEntriesDeleteSchema.parse(req.body);
      const data = await FilesService.deleteEntries(
        (req as AuthenticatedRequest).user.userId,
        body.paths,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async downloadZip(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      let rawBody: unknown = req.body;
      if (
        rawBody &&
        typeof rawBody === "object" &&
        "payload" in rawBody &&
        typeof (rawBody as { payload?: unknown }).payload === "string"
      ) {
        try {
          rawBody = JSON.parse((rawBody as { payload: string }).payload);
        } catch {
          throw new BadRequestError("Invalid JSON in form payload");
        }
      }

      const body = BatchFileEntriesZipSchema.parse(rawBody);
      const entries = await FilesService.resolveZipEntries(
        (req as AuthenticatedRequest).user.userId,
        body.paths,
      );

      const baseArchiveName = (body.archiveName || "privatedl-files")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/\.zip$/i, "");
      const filename = `${baseArchiveName || "privatedl-files"}.zip`;

      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        encodeContentDisposition(filename, "attachment"),
      );

      const archive = new ZipArchive({ zlib: { level: 1 } });
      archive.on("warning", (err: ArchiverError) => {
        log.warn({ err }, "ZIP archive warning");
      });
      archive.on("error", (err: ArchiverError) => {
        log.error({ err }, "ZIP archive stream error");
        if (!res.headersSent) {
          next(err);
        } else {
          res.end();
        }
      });

      archive.pipe(res);

      for (const entry of entries) {
        if (entry.isDirectory) {
          archive.directory(entry.absPath, entry.archiveName);
        } else {
          archive.file(entry.absPath, { name: entry.archiveName });
        }
      }

      await archive.finalize();
    } catch (err) {
      next(err);
    }
  }
}
