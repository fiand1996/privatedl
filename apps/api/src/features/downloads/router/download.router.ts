import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { DownloadController } from "../controller/download.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/", DownloadController.list);
router.post("/", DownloadController.enqueue);
router.get("/:id", DownloadController.getById);
router.get("/:id/logs/stream", DownloadController.streamLogs);
router.post("/:id/cancel", DownloadController.cancel);
router.post("/:id/retry", DownloadController.retry);
router.delete("/:id", DownloadController.delete);

export { router as downloadRouter };
