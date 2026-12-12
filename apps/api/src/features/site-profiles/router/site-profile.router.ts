import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { SiteProfileController } from "../controller/site-profile.controller.js";

const router = Router();

router.use(requireAuthOrApiKey);

router.get("/", SiteProfileController.list);
router.post("/", SiteProfileController.create);
router.patch("/:id", SiteProfileController.update);
router.delete("/:id", SiteProfileController.delete);
router.post("/oauth/pixiv/start", SiteProfileController.startPixivOAuth);
router.post("/oauth/pixiv/exchange", SiteProfileController.exchangePixivOAuth);

export { router as siteProfileRouter };
