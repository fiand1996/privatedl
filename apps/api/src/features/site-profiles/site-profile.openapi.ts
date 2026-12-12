import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  CreateSiteProfileSchema,
  PixivOAuthExchangeSchema,
  UpdateSiteProfileSchema,
} from "./dto/site-profile.dto.js";

export const siteProfileOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/site-profiles",
    tag: "Site Profiles",
    summary:
      "List per-domain site profiles (engine options, proxy policy, and optional auth) owned by the authenticated user",
  },
  {
    method: "post",
    path: "/site-profiles",
    tag: "Site Profiles",
    summary:
      "Create a per-domain site profile with optional encrypted auth and engine options",
    bodySchema: CreateSiteProfileSchema,
    status: 201,
  },
  {
    method: "patch",
    path: "/site-profiles/{id}",
    tag: "Site Profiles",
    summary: "Update a site profile or toggle its enabled state",
    params: [pathParam("id", "Site Profile ID")],
    bodySchema: UpdateSiteProfileSchema,
  },
  {
    method: "delete",
    path: "/site-profiles/{id}",
    tag: "Site Profiles",
    summary: "Delete a site profile",
    params: [pathParam("id", "Site Profile ID")],
  },
  {
    method: "post",
    path: "/site-profiles/oauth/pixiv/start",
    tag: "Site Profiles",
    summary:
      "Start a Pixiv OAuth2 PKCE login session and return the official authorization URL",
  },
  {
    method: "post",
    path: "/site-profiles/oauth/pixiv/exchange",
    tag: "Site Profiles",
    summary:
      "Exchange a Pixiv OAuth2 authorization code for a refresh token",
    bodySchema: PixivOAuthExchangeSchema,
  },
];
