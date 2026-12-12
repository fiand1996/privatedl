import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { FilesController } from "../controller/files.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/browse", FilesController.browse);
router.get("/download", FilesController.download);
router.get("/thumbnail", FilesController.thumbnail);
router.post("/mkdir", FilesController.createDirectory);
router.patch("/rename", FilesController.renameEntry);
router.post("/entries/move", FilesController.moveEntries);
router.post("/entries/copy", FilesController.copyEntries);
router.post("/entries/delete", FilesController.deleteEntries);
router.post("/entries/download-zip", FilesController.downloadZip);

export { router as filesRouter };
