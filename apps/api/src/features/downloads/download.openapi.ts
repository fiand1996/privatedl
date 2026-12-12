import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  EnqueueDownloadsSchema,
  QueryDownloadsSchema,
} from "./dto/download.dto.js";

export const downloadOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/downloads",
    tag: "Downloads",
    summary: "List download jobs for the authenticated user",
    querySchema: QueryDownloadsSchema,
  },
  {
    method: "post",
    path: "/downloads",
    tag: "Downloads",
    summary: "Enqueue one or more URLs for native yt-dlp / gallery-dl download",
    bodySchema: EnqueueDownloadsSchema,
    status: 201,
  },
  {
    method: "get",
    path: "/downloads/{id}",
    tag: "Downloads",
    summary: "Get details for a single download job",
    params: [pathParam("id", "Download job ID")],
  },
  {
    method: "get",
    path: "/downloads/{id}/logs/stream",
    tag: "Downloads",
    summary: "Stream live sanitized CLI stdout/stderr logs for a download job via SSE",
    params: [pathParam("id", "Download job ID")],
    responseContentType: "text/event-stream",
  },
  {
    method: "post",
    path: "/downloads/{id}/cancel",
    tag: "Downloads",
    summary: "Cancel a queued or running download job",
    params: [pathParam("id", "Download job ID")],
  },
  {
    method: "post",
    path: "/downloads/{id}/retry",
    tag: "Downloads",
    summary: "Retry or resume a failed or cancelled download job",
    params: [pathParam("id", "Download job ID")],
  },
  {
    method: "delete",
    path: "/downloads/{id}",
    tag: "Downloads",
    summary: "Remove a download job history record",
    params: [pathParam("id", "Download job ID")],
  },
];
