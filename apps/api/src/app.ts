import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import { CONFIG } from "./common/config/index.js";
import { requestLogger } from "./common/middleware/request-logger.middleware.js";
import { errorHandler } from "./common/middleware/error.middleware.js";
import { NotFoundError } from "./common/errors/index.js";
import { openApiRouter } from "./common/openapi/router.js";

// Feature Routers
import { healthRouter } from "./features/health/router/health.router.js";
import { authRouter } from "./features/auth/router/auth.router.js";
import { apiKeyRouter } from "./features/api-keys/router/api-key.router.js";
import { settingsRouter } from "./features/settings/router/settings.router.js";
import { backupRouter } from "./features/backups/router/backup.router.js";
import { eventsRouter } from "./features/events/router/events.router.js";
import { userRouter } from "./features/users/router/user.router.js";
import { filesRouter } from "./features/files/router/files.router.js";
import { downloadRouter } from "./features/downloads/router/download.router.js";
import { dashboardRouter } from "./features/dashboard/router/dashboard.router.js";
import { watchRouter } from "./features/watches/router/watch.router.js";
import { proxyRouter } from "./features/proxies/router/proxy.router.js";
import { siteProfileRouter } from "./features/site-profiles/router/site-profile.router.js";

const app = express();

// 1. Cross-Origin Resource Sharing
app.use(
  cors({
    origin: CONFIG.CORS_ORIGIN === "*" ? true : CONFIG.CORS_ORIGIN,
    credentials: true,
  }),
);

// 2. Request Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 3. Structured Request Logging (Pino)
app.use(requestLogger);

// 4. API v1 Routes
const apiRouter = express.Router();
apiRouter.use("/health", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/api-keys", apiKeyRouter);
apiRouter.use("/settings", settingsRouter);
apiRouter.use("/backups", backupRouter);
apiRouter.use("/events", eventsRouter);
apiRouter.use("/users", userRouter);
apiRouter.use("/files", filesRouter);
apiRouter.use("/downloads", downloadRouter);
apiRouter.use("/dashboard", dashboardRouter);
apiRouter.use("/watches", watchRouter);
apiRouter.use("/proxies", proxyRouter);
apiRouter.use("/site-profiles", siteProfileRouter);

app.use(CONFIG.API_PREFIX, apiRouter);

if (CONFIG.ENABLE_SWAGGER) {
  app.use("/api", openApiRouter);
}

// 5. Static Web UI Serving (Production All-in-One)
const webDistCandidates = [
  process.env.WEB_DIST_DIR,
  path.resolve("./apps/web/dist"),
  path.resolve("../web/dist"),
  path.resolve("../../apps/web/dist"),
  path.resolve("./public"),
].filter((p): p is string => Boolean(p && fs.existsSync(p)));

if (webDistCandidates.length > 0) {
  const staticPath = webDistCandidates[0];
  app.use(express.static(staticPath));

  // SPA Fallback for client-side routing
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (req.path.startsWith("/api")) return next();

    const indexHtml = path.join(staticPath, "index.html");
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      next();
    }
  });
}

// 6. 404 Handler for undefined API routes
app.use("/api", (req) => {
  throw new NotFoundError(
    `Endpoint ${req.method} ${req.originalUrl} not found`,
  );
});

// 7. Global Error Handler
app.use(errorHandler);

export default app;
