import { Router } from "express";
import { UserRole } from "@repo/contracts";
import { SettingsController } from "../controller/settings.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";

export const settingsRouter = Router();

settingsRouter.get("/", SettingsController.get);
settingsRouter.patch(
  "/",
  requireAuthOrApiKey,
  requireRole([UserRole.ADMIN]),
  SettingsController.update,
);
