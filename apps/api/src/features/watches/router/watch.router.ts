import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { WatchController } from "../controller/watch.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/", WatchController.list);
router.post("/", WatchController.create);
router.patch("/:id", WatchController.update);
router.delete("/:id", WatchController.delete);
router.post("/:id/run", WatchController.runNow);

export { router as watchRouter };
