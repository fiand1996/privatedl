import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { ProxyController } from "../controller/proxy.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/", ProxyController.list);
router.post("/", ProxyController.create);
router.post("/bulk", ProxyController.bulkCreate);
router.patch("/config", ProxyController.updateConfig);
router.post("/test-all", ProxyController.testAll);
router.patch("/:id", ProxyController.update);
router.delete("/:id", ProxyController.delete);
router.post("/:id/test", ProxyController.testOne);

export { router as proxyRouter };
