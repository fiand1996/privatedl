import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import { DashboardService } from "../service/dashboard.service.js";

export class DashboardController {
  static getDownloadStats(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    try {
      const data = DashboardService.getDownloadStats(
        (req as AuthenticatedRequest).user.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static getDownloadActivity(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    try {
      const rawDays = req.query.days ? Number(req.query.days) : 14;
      const data = DashboardService.getDownloadActivity(
        (req as AuthenticatedRequest).user.userId,
        rawDays,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async getStorageStats(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await DashboardService.getStorageStats(
        (req as AuthenticatedRequest).user.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
