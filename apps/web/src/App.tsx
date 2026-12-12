import React, { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./common/components/layout/AppLayout";
import { PageTitleSync } from "./common/hooks/usePageTitle";
import { useAuth } from "./context/AuthContext";

function lazyView<T extends Record<string, React.ComponentType>>(
  loader: () => Promise<T>,
  exportName: keyof T,
) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as React.ComponentType };
  });
}

const LoginView = lazyView(() => import("./features/auth/LoginView"), "LoginView");
const DashboardView = lazyView(
  () => import("./features/dashboard/DashboardView"),
  "DashboardView",
);
const DownloadsView = lazyView(
  () => import("./features/downloads/DownloadsView"),
  "DownloadsView",
);
const WatchesView = lazyView(
  () => import("./features/watches/WatchesView"),
  "WatchesView",
);
const FileManagerView = lazyView(
  () => import("./features/files/FileManagerView"),
  "FileManagerView",
);
const SiteProfilesView = lazyView(
  () => import("./features/site-profiles/SiteProfilesView"),
  "SiteProfilesView",
);
const ProxiesView = lazyView(
  () => import("./features/proxies/ProxiesView"),
  "ProxiesView",
);
const SettingsView = lazyView(
  () => import("./features/settings/SettingsView"),
  "SettingsView",
);
const AdminView = lazyView(() => import("./features/admin/AdminView"), "AdminView");

const RouteFallback: React.FC = () => (
  <div className="flex h-screen items-center justify-center bg-canvas">
    <div className="h-8 w-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
  </div>
);

export const App: React.FC = () => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <RouteFallback />;
  }

  return (
    <BrowserRouter>
      <PageTitleSync />
      <Suspense fallback={<RouteFallback />}>
        {!user ? (
          <Routes>
            <Route path="/login" element={<LoginView />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        ) : (
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardView />} />
              <Route path="/downloads" element={<DownloadsView />} />
              <Route path="/watches" element={<WatchesView />} />
              <Route path="/files" element={<FileManagerView />} />
              <Route path="/site-profiles" element={<SiteProfilesView />} />
              <Route path="/proxies" element={<ProxiesView />} />
              <Route path="/settings" element={<SettingsView />} />
              <Route path="/admin" element={<AdminView />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Routes>
        )}
      </Suspense>
    </BrowserRouter>
  );
};
