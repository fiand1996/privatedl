import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import {
  BulkCreateProxiesSchema,
  CreateProxySchema,
  UpdateProxyConfigSchema,
  UpdateProxySchema,
} from "../dto/proxy.dto.js";
import { ProxyService } from "../service/proxy.service.js";

export class ProxyController {
  static list(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const data = ProxyService.list(userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static create(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const input = CreateProxySchema.parse(req.body);
      const data = ProxyService.create(userId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static bulkCreate(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const input = BulkCreateProxiesSchema.parse(req.body);
      const data = ProxyService.bulkCreate(userId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static update(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const input = UpdateProxySchema.parse(req.body);
      const data = ProxyService.update(userId, String(req.params.id), input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static delete(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const data = ProxyService.delete(userId, String(req.params.id));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static updateConfig(req: Request, res: Response, next: NextFunction): void {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const input = UpdateProxyConfigSchema.parse(req.body);
      const data = ProxyService.updateConfig(userId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async testOne(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const data = await ProxyService.testProxy(userId, String(req.params.id));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async testAll(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const userId = (req as AuthenticatedRequest).user.userId;
      const data = await ProxyService.testAllEnabled(userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
