import {
  compareSemver,
  HealthCheckResult,
  isComparableVersion,
  ReleaseUpdateStatus,
  UserRole,
} from "@repo/contracts";
import { LogOut, Menu, Settings, ShieldCheck, X } from "lucide-react";
import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { useScrollRestoration } from "../../hooks/useScrollRestoration";
import { api } from "../../lib/api-client";
import { AppLogo } from "../app/Logo";
import {
  ignoreUpdateVersion,
  isUpdateDismissed,
  ReleaseUpdateModal,
  ServerMismatchBanner,
  snoozeUpdateReminder,
} from "../app/VersionNotices";
import { Sidebar } from "./Sidebar";

export const AppLayout: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { ref: scrollContainerRef, onScroll: handleContainerScroll } =
    useScrollRestoration<HTMLDivElement>();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [serverHealth, setServerHealth] = useState<HealthCheckResult | null>(
    null,
  );
  const [serverOffline, setServerOffline] = useState(false);
  const [versionMismatchBackend, setVersionMismatchBackend] = useState<
    string | null
  >(null);
  const [releaseUpdate, setReleaseUpdate] =
    useState<ReleaseUpdateStatus | null>(null);
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const initialServerVersionRef = useRef<string | null>(null);
  const lastHealthCheckAtRef = useRef<number>(0);

  const loadServerHealth = useCallback(async () => {
    lastHealthCheckAtRef.current = Date.now();
    try {
      const health = await api.health.check();
      setServerHealth(health);
      setServerOffline(false);

      const runningVersion = health.version;
      if (!initialServerVersionRef.current && runningVersion) {
        initialServerVersionRef.current = runningVersion;
      }

      const bundleVersion =
        typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
      const bundleNewer =
        isComparableVersion(bundleVersion) &&
        isComparableVersion(runningVersion) &&
        compareSemver(runningVersion, bundleVersion) > 0;
      const sessionNewer =
        initialServerVersionRef.current !== null &&
        isComparableVersion(initialServerVersionRef.current) &&
        isComparableVersion(runningVersion) &&
        compareSemver(runningVersion, initialServerVersionRef.current) > 0;

      if (bundleNewer || sessionNewer) {
        setVersionMismatchBackend(runningVersion);
      }
    } catch {
      setServerOffline(true);
    }
  }, []);

  useEffect(() => {
    void loadServerHealth();
    const healthTimer = window.setInterval(() => {
      void loadServerHealth();
    }, 60_000);
    const handleWindowFocus = () => {
      if (Date.now() - lastHealthCheckAtRef.current > 15_000) {
        void loadServerHealth();
      }
    };
    window.addEventListener("focus", handleWindowFocus);
    return () => {
      window.clearInterval(healthTimer);
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [loadServerHealth]);

  useEffect(() => {
    if (user?.role !== UserRole.ADMIN) {
      setReleaseUpdate(null);
      setReleaseModalOpen(false);
      return;
    }

    let active = true;
    const checkLatestRelease = async () => {
      try {
        const status = await api.health.checkUpdate(false);
        if (!active) return;
        setReleaseUpdate(status);
        if (
          status.enabled &&
          status.hasUpdate &&
          status.latestVersion &&
          status.releaseUrl &&
          !isUpdateDismissed(status.latestVersion)
        ) {
          setReleaseModalOpen(true);
        }
      } catch {
        // Silent degradation
      }
    };

    void checkLatestRelease();
    const updateTimer = window.setInterval(() => {
      void checkLatestRelease();
    }, 6 * 60 * 60 * 1000);

    return () => {
      active = false;
      window.clearInterval(updateTimer);
    };
  }, [user?.role]);

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-canvas text-content-primary">
      {/* Top Navigation Bar */}
      <header className="z-40 flex h-18 w-full shrink-0 items-center justify-between border-b border-border-default bg-canvas/95 px-4 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="rounded-full p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content-primary cursor-pointer md:hidden"
            aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
          >
            {mobileNavOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate("/downloads")}
            className="flex items-center gap-2 cursor-pointer hover:opacity-85 transition-opacity"
          >
            <AppLogo size={30} showText={true} compactOnMobile={true} />
          </button>
        </div>

        {/* User Avatar & Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setUserMenuOpen((o) => !o)}
            className="h-9 w-9 rounded-full bg-accent text-accent-foreground font-semibold text-sm flex items-center justify-center cursor-pointer hover:opacity-90 transition-opacity uppercase shadow-xs"
            title="Account menu"
          >
            {user?.username?.charAt(0) || "A"}
          </button>

          {userMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setUserMenuOpen(false)}
              />
              <div className="absolute right-0 mt-2.5 w-60 rounded-3xl border border-border-default bg-elevated shadow-2xl z-40 p-2 text-sm">
                <div className="px-3.5 py-3 mb-1 rounded-2xl bg-surface">
                  <p className="font-semibold text-content-primary truncate">
                    {user?.username}
                  </p>
                  <p className="text-xs text-content-muted capitalize mt-0.5">
                    {user?.role} account
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    navigate("/settings?tab=profile");
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                  <span>Settings</span>
                </button>

                {user?.role === UserRole.ADMIN && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/admin");
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Administration</span>
                  </button>
                )}

                <div className="my-1.5 border-t border-border-subtle" />

                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    logout();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Body Below Navbar */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {mobileNavOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 top-18 z-30 bg-overlay backdrop-blur-sm md:hidden"
          />
        )}

        <Sidebar
          mobileOpen={mobileNavOpen}
          onNavigate={() => setMobileNavOpen(false)}
          serverHealth={serverHealth}
          serverOffline={serverOffline}
        />

        <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          {versionMismatchBackend && (
            <ServerMismatchBanner
              frontendVersion={
                typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0"
              }
              backendVersion={versionMismatchBackend}
              onReload={() => window.location.reload()}
            />
          )}
          <div
            ref={scrollContainerRef}
            onScroll={handleContainerScroll}
            className="flex-1 overflow-y-auto"
          >
            <Suspense
              fallback={
                <div className="flex h-full min-h-[240px] items-center justify-center p-8">
                  <div className="h-8 w-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>

      <ReleaseUpdateModal
        isOpen={releaseModalOpen}
        update={releaseUpdate}
        onCloseSession={() => setReleaseModalOpen(false)}
        onRemindLater={() => {
          snoozeUpdateReminder();
          setReleaseModalOpen(false);
        }}
        onIgnore={(version) => {
          ignoreUpdateVersion(version);
          setReleaseModalOpen(false);
        }}
      />
    </div>
  );
};
