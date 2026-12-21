/**
 * Restore View URL & Session Context Utilities
 *
 * When viewing restored data, URLs carry the generated restore ID prefix:
 *   Live URL   : http://localhost:5173/dashboard
 *   Restore URL: http://localhost:5173/rst-20261218-a1b2c3/dashboard
 */

export const RESTORE_ID_SEGMENT_RE = /^\/(rst-[a-zA-Z0-9_-]+)(\/.*)?$/;

export function getActiveRestoreId(
  pathname: string = typeof window !== "undefined" ? window.location.pathname : ""
): string | null {
  const match = pathname.match(RESTORE_ID_SEGMENT_RE);
  return match ? match[1] : null;
}

export function isRestoreViewActive(): boolean {
  return getActiveRestoreId() !== null;
}

export function getRouterBasename(): string | undefined {
  const id = getActiveRestoreId();
  return id ? `/${id}` : undefined;
}

export function buildRestoreViewUrl(restoreId: string, subPath = "/dashboard"): string {
  const normalizedSub = subPath.startsWith("/") ? subPath : `/${subPath}`;
  return `/${restoreId}${normalizedSub}`;
}

export function buildLiveExitUrl(
  pathname: string = typeof window !== "undefined" ? window.location.pathname : "/dashboard"
): string {
  const match = pathname.match(RESTORE_ID_SEGMENT_RE);
  if (!match) return "/dashboard";
  const rest = match[2] || "/dashboard";
  if (rest === "/" || rest === "") return "/dashboard";
  return rest;
}

export function enterRestoreView(restoreId: string, subPath = "/dashboard"): void {
  window.location.assign(buildRestoreViewUrl(restoreId, subPath));
}

export function exitRestoreView(): void {
  const target = buildLiveExitUrl(window.location.pathname);
  window.location.assign(target);
}
