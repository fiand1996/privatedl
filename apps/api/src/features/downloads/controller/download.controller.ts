import type { NextFunction, Request, Response } from "express";
import { DownloadStatus } from "@repo/contracts";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import {
  EnqueueDownloadsSchema,
  QueryDownloadsSchema,
} from "../dto/download.dto.js";
import { DownloadService } from "../service/download.service.js";
import {
  downloadLogStore,
  type DownloadLogEntry,
} from "../workers/download-log-store.js";

export class DownloadController {
  static list(req: Request, res: Response, next: NextFunction): void {
    try {
      const query = QueryDownloadsSchema.parse(req.query);
      const data = DownloadService.list((req as AuthenticatedRequest).user.userId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static getById(req: Request, res: Response, next: NextFunction): void {
    try {
      const data = DownloadService.getById((req as AuthenticatedRequest).user.userId, String(req.params.id));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async enqueue(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = EnqueueDownloadsSchema.parse(req.body);
      const data = await DownloadService.enqueue((req as AuthenticatedRequest).user.userId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async cancel(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await DownloadService.cancel(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async retry(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await DownloadService.retry(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async delete(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await DownloadService.delete(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static streamLogs(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const jobId = String(req.params.id);
      const job = DownloadService.getById(userId, jobId);

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();

      const snapshot = downloadLogStore.getSnapshot(jobId);
      res.write(
        `event: snapshot\ndata: ${JSON.stringify({
          jobId,
          status: job.status,
          entries: snapshot,
        })}\n\n`,
      );

      const isActive =
        job.status === DownloadStatus.QUEUED ||
        job.status === DownloadStatus.RUNNING;

      if (!isActive) {
        res.write(`event: end\ndata: ${JSON.stringify({ status: job.status })}\n\n`);
        res.end();
        return;
      }

      let pending: DownloadLogEntry[] = [];
      let flushTimer: NodeJS.Timeout | null = null;
      let closed = false;

      const flush = () => {
        flushTimer = null;
        if (pending.length === 0 || res.writableEnded) return;
        const batch = pending;
        pending = [];
        res.write(`event: log\ndata: ${JSON.stringify({ entries: batch })}\n\n`);
      };

      let unsubscribe = () => {};
      const cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        clearInterval(keepAliveTimer);
      };

      const keepAliveTimer = setInterval(() => {
        if (!res.writableEnded) {
          res.write(": keepalive\n\n");
        }
      }, 25_000);
      keepAliveTimer.unref();

      unsubscribe = downloadLogStore.subscribe(
        jobId,
        (entry) => {
          if (closed) return;
          pending.push(entry);
          if (!flushTimer) {
            flushTimer = setTimeout(flush, 150);
          }
        },
        (finalStatus) => {
          if (closed) return;
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          flush();
          cleanup();
          if (!res.writableEnded) {
            res.write(
              `event: end\ndata: ${JSON.stringify({ status: finalStatus })}\n\n`,
            );
            res.end();
          }
        },
      );

      req.on("close", cleanup);
    } catch (err) {
      next(err);
    }
  }
}
