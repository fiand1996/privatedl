import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  BulkCreateProxiesSchema,
  CreateProxySchema,
  UpdateProxyConfigSchema,
  UpdateProxySchema,
} from "./dto/proxy.dto.js";

export const proxyOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/proxies",
    tag: "Proxies",
    summary: "List the authenticated user's download proxies and rotation settings",
  },
  {
    method: "post",
    path: "/proxies",
    tag: "Proxies",
    summary: "Add a single download proxy for the authenticated user",
    bodySchema: CreateProxySchema,
    status: 201,
  },
  {
    method: "post",
    path: "/proxies/bulk",
    tag: "Proxies",
    summary: "Bulk import multiple download proxy URLs for the authenticated user",
    bodySchema: BulkCreateProxiesSchema,
    status: 201,
  },
  {
    method: "patch",
    path: "/proxies/config",
    tag: "Proxies",
    summary:
      "Update the authenticated user's proxy routing toggle, rotation strategy, and cooldown",
    bodySchema: UpdateProxyConfigSchema,
  },
  {
    method: "post",
    path: "/proxies/test-all",
    tag: "Proxies",
    summary:
      "Test connectivity, exit IP, and latency for all of the authenticated user's enabled proxies",
  },
  {
    method: "patch",
    path: "/proxies/{id}",
    tag: "Proxies",
    summary: "Update one of the authenticated user's proxy entries or toggle enabled state",
    params: [pathParam("id", "Proxy ID")],
    bodySchema: UpdateProxySchema,
  },
  {
    method: "delete",
    path: "/proxies/{id}",
    tag: "Proxies",
    summary: "Delete one of the authenticated user's proxy entries",
    params: [pathParam("id", "Proxy ID")],
  },
  {
    method: "post",
    path: "/proxies/{id}/test",
    tag: "Proxies",
    summary:
      "Test connectivity, exit IP, and latency for one of the authenticated user's proxies",
    params: [pathParam("id", "Proxy ID")],
  },
];
