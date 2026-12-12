import React, { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

const APP_TITLE = "PrivateDL";
const DEFAULT_PAGE_TITLE = "PrivateDL — Media Downloader";

const activeOverrides = new Map<symbol, string | null>();
let lastLocation = { pathname: "/", search: "" };

export function formatPageTitle(title?: string | null): string {
  const trimmed = title?.trim();
  return trimmed ? `${trimmed} — ${APP_TITLE}` : DEFAULT_PAGE_TITLE;
}

function resolveAdminTabLabel(tab: string | null): string {
  switch (tab) {
    case "users":
      return "Admin • User Accounts";
    case "settings":
      return "Admin • Server Settings";
    case "sso":
      return "Admin • SSO / OIDC";
    case "backups":
      return "Admin • Database Backups";
    default:
      return "Admin • System Dashboard";
  }
}

function resolveSettingsTabLabel(tab: string | null): string {
  switch (tab) {
    case "appearance":
      return "Settings • Appearance";
    case "api-keys":
      return "Settings • API Keys";
    default:
      return "Settings • Profile & Security";
  }
}

export function resolveRouteTitle(pathname: string, search: string): string {
  const params = new URLSearchParams(search);

  if (pathname === "/login") return formatPageTitle("Sign In");
  if (pathname === "/dashboard" || pathname === "/") {
    return formatPageTitle("Dashboard");
  }
  if (pathname === "/downloads") {
    return formatPageTitle("Downloads");
  }
  if (pathname === "/watches") return formatPageTitle("Watchlist");
  if (pathname === "/files") return formatPageTitle("File Manager");
  if (pathname === "/site-profiles") return formatPageTitle("Site Profiles");
  if (pathname === "/proxies") return formatPageTitle("Proxies");
  if (pathname === "/settings") {
    return formatPageTitle(resolveSettingsTabLabel(params.get("tab")));
  }
  if (pathname === "/admin") {
    return formatPageTitle(resolveAdminTabLabel(params.get("tab")));
  }

  return DEFAULT_PAGE_TITLE;
}

function applyDocumentTitle(pathname: string, search: string): void {
  lastLocation = { pathname, search };
  let overrideTitle: string | null = null;
  for (const val of activeOverrides.values()) {
    if (val && val.trim()) {
      overrideTitle = val.trim();
    }
  }
  document.title = overrideTitle
    ? formatPageTitle(overrideTitle)
    : resolveRouteTitle(pathname, search);
}

export function usePageTitle(title: string | null | undefined): void {
  const tokenRef = useRef<symbol | null>(null);
  if (!tokenRef.current) {
    tokenRef.current = Symbol("page-title");
  }

  useEffect(() => {
    const token = tokenRef.current!;
    activeOverrides.set(token, title?.trim() || null);
    applyDocumentTitle(lastLocation.pathname, lastLocation.search);
  }, [title]);

  useEffect(() => {
    const token = tokenRef.current!;
    return () => {
      activeOverrides.delete(token);
      applyDocumentTitle(lastLocation.pathname, lastLocation.search);
    };
  }, []);
}

export const PageTitleSync: React.FC = () => {
  const { pathname, search } = useLocation();

  useEffect(() => {
    applyDocumentTitle(pathname, search);
  }, [pathname, search]);

  return null;
};
