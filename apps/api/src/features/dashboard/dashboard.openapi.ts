import type { RouteDoc } from "../../common/openapi/helpers.js";

export const dashboardOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/dashboard/downloads",
    tag: "Dashboard",
    summary: "Get download job status counts for the authenticated user",
  },
  {
    method: "get",
    path: "/dashboard/activity",
    tag: "Dashboard",
    summary: "Get daily download activity counts for the authenticated user",
  },
  {
    method: "get",
    path: "/dashboard/storage",
    tag: "Dashboard",
    summary: "Get personal storage usage and file/folder counts for the authenticated user",
  },
];
