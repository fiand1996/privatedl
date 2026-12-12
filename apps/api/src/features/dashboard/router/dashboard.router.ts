import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { DashboardController } from "../controller/dashboard.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/downloads", DashboardController.getDownloadStats);
router.get("/activity", DashboardController.getDownloadActivity);
router.get("/storage", DashboardController.getStorageStats);

export { router as dashboardRouter };
