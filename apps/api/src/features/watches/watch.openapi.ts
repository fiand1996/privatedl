import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  CreateDownloadWatchSchema,
  UpdateDownloadWatchSchema,
} from "./dto/watch.dto.js";

export const watchOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/watches",
    tag: "Watches",
    summary: "List scheduled download watches for the authenticated user",
  },
  {
    method: "post",
    path: "/watches",
    tag: "Watches",
    summary: "Create a scheduled download watch for a playlist/channel/artist URL",
    bodySchema: CreateDownloadWatchSchema,
    status: 201,
  },
  {
    method: "patch",
    path: "/watches/{id}",
    tag: "Watches",
    summary: "Update a scheduled download watch",
    params: [pathParam("id", "Watch ID")],
    bodySchema: UpdateDownloadWatchSchema,
  },
  {
    method: "delete",
    path: "/watches/{id}",
    tag: "Watches",
    summary: "Delete a scheduled download watch",
    params: [pathParam("id", "Watch ID")],
  },
  {
    method: "post",
    path: "/watches/{id}/run",
    tag: "Watches",
    summary: "Trigger a scheduled download watch immediately",
    params: [pathParam("id", "Watch ID")],
  },
];
