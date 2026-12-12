export function getBackLabel(pathname: string): string {
  if (pathname === "/dashboard" || pathname === "/") return "Back to Dashboard";
  if (pathname === "/downloads") return "Back to Downloads";
  if (pathname.startsWith("/files")) return "Back to File Manager";
  if (pathname.startsWith("/settings")) return "Back to Settings";
  if (pathname.startsWith("/admin")) return "Back to Admin";
  return "Back";
}
