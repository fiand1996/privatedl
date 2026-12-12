import { UserRole } from "@repo/contracts";
import {
  Activity,
  Database,
  KeyRound,
  ShieldCheck,
  Sliders,
  Users,
} from "lucide-react";
import React from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { SystemDashboardPanel } from "./SystemDashboardPanel";
import { UsersView } from "../users/UsersView";
import { DatabaseBackupsPanel } from "./DatabaseBackupsPanel";
import { OidcSettingsPanel } from "./OidcSettingsPanel";
import { ServerSettingsPanel } from "./ServerSettingsPanel";

type AdminTab = "health" | "users" | "settings" | "sso" | "backups";

export const AdminView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const rawTab = searchParams.get("tab");

  if (rawTab === "api-keys") {
    return <Navigate to="/settings?tab=api-keys" replace />;
  }
  if (rawTab === "proxies") {
    return <Navigate to="/proxies" replace />;
  }

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/downloads" replace />;
  }

  const currentTab: AdminTab =
    rawTab === "users" ||
    rawTab === "settings" ||
    rawTab === "sso" ||
    rawTab === "backups"
      ? rawTab
      : "health";

  const tabs: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: "health", label: "System Dashboard", icon: Activity },
    { id: "users", label: "User Accounts", icon: Users },
    { id: "sso", label: "SSO / OIDC", icon: KeyRound },
    { id: "settings", label: "Server Settings", icon: Sliders },
    { id: "backups", label: "Database Backups", icon: Database },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden bg-canvas">
      <div className="border-b border-border-default bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 pt-6 pb-0 shrink-0">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-8 w-8 rounded-lg bg-accent/15 text-accent flex items-center justify-center">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-content-primary">
                Administration
              </h1>
              <p className="text-xs text-content-muted">
                Manage system health, downloader queues, user accounts, SSO, server settings, and backups
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar mt-4">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = currentTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSearchParams({ tab: tab.id })}
                  className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-t-lg border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? "border-accent text-accent bg-accent-subtle/30"
                      : "border-transparent text-content-secondary hover:text-content-primary hover:bg-surface-hover/60"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {currentTab === "health" && <SystemDashboardPanel />}
        {currentTab === "users" && <UsersView />}
        {currentTab === "settings" && <ServerSettingsPanel />}
        {currentTab === "sso" && <OidcSettingsPanel />}
        {currentTab === "backups" && <DatabaseBackupsPanel />}
      </div>
    </div>
  );
};
