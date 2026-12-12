import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import {
  CreateDownloadWatchSchema,
  UpdateDownloadWatchSchema,
} from "../dto/watch.dto.js";
import { WatchService } from "../service/watch.service.js";

export class WatchController {
  static list(req: Request, res: Response, next: NextFunction): void {
    try {
      const data = WatchService.list((req as AuthenticatedRequest).user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static create(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateDownloadWatchSchema.parse(req.body);
      const data = WatchService.create(
        (req as AuthenticatedRequest).user.userId,
        input,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static update(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = UpdateDownloadWatchSchema.parse(req.body);
      const data = WatchService.update(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
        input,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static delete(req: Request, res: Response, next: NextFunction): void {
    try {
      const data = WatchService.delete(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async runNow(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await WatchService.runNow(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
