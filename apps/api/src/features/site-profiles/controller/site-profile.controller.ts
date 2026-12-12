import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import {
  CreateSiteProfileSchema,
  PixivOAuthExchangeSchema,
  UpdateSiteProfileSchema,
} from "../dto/site-profile.dto.js";
import { SiteProfileService } from "../service/site-profile.service.js";
import { PixivOAuthService } from "../service/pixiv-oauth.service.js";

export class SiteProfileController {
  static list(req: Request, res: Response, next: NextFunction): void {
    try {
      const data = SiteProfileService.list(
        (req as AuthenticatedRequest).user.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static create(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = CreateSiteProfileSchema.parse(req.body);
      const data = SiteProfileService.create(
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
      const input = UpdateSiteProfileSchema.parse(req.body);
      const data = SiteProfileService.update(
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
      const data = SiteProfileService.delete(
        (req as AuthenticatedRequest).user.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static startPixivOAuth(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    try {
      const data = PixivOAuthService.start(
        (req as AuthenticatedRequest).user.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async exchangePixivOAuth(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = PixivOAuthExchangeSchema.parse(req.body);
      const data = await PixivOAuthService.exchange(
        (req as AuthenticatedRequest).user.userId,
        input.stateId,
        input.code,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
