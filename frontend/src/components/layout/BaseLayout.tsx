import { useState, useEffect, useCallback } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';

import { useAppSelector } from '../../hooks/reduxHooks';
import Navbar from '../common/Navbar';
import Sidebar from '../common/sidebar/Sidebar';
import HorizontalNav from '../common/sidebar/HorizontalNav';
import Footer from '../common/Footer';
import ShortcutPanel from '../ui/ShortcutPanel/ShortcutPanel';
import Calculator from '../ui/Calculator/Calculator';
import { useGlobalShortcuts } from '../../hooks/useGlobalShortcuts';
import { getImageUrl } from "../../utils/ImageUrls";
import { getActiveRestoreId, exitRestoreView } from '../../utils/restoreViewContext';
import backupRestoreService, { type RestoreSessionInfo } from '../../services/backupRestoreService';

const BaseLayout = () => {
  const [showSidebar, setShowSidebar] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAppSelector((state) => state.auth);
  const { data: company } = useAppSelector((state) => state.company);
  const activeRestoreId = getActiveRestoreId();
  const [restoreInfo, setRestoreInfo] = useState<RestoreSessionInfo | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeRestoreId) {
      setRestoreInfo(null);
      setRestoreError(null);
      return;
    }
    let cancelled = false;
    backupRestoreService
      .getRestoreSessionInfo(activeRestoreId)
      .then((info) => {
        if (cancelled) return;
        if (info.mode !== 'VIEW_RESTORE' || (info.status !== 'ACTIVE' && info.status !== 'FILE_ONLY_REMOVED')) {
          setRestoreError('This restored snapshot has been removed or is no longer active.');
        } else {
          setRestoreInfo(info);
          setRestoreError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRestoreError(`Restore session "${activeRestoreId}" was not found or has been deleted.`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeRestoreId]);

  // ── Shortcut panel: closed by default, opens only when toggled ──
  const [panelOpen, setPanelOpen] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.removeItem('shortcut_panel_open');
    } catch (_) {}
  }, []);

  const handleTogglePanel = useCallback(() => {
    setPanelOpen((prev) => !prev);
  }, []);

  // ── Calculator ──────────────────────────────────────────────────
  const [calcOpen, setCalcOpen] = useState(false);
  const handleOpenCalculator = useCallback(() => setCalcOpen(true), []);

  // ── Global keyboard shortcuts ───────────────────────────────────
  const handleToggleSidebar = useCallback(() => {
    if (window.innerWidth < 992) {
      setShowSidebar((prev) => !prev);
    } else {
      handleTogglePanel();
    }
  }, [handleTogglePanel]);

  const { activeKey } = useGlobalShortcuts({
    onTogglePanel: handleTogglePanel,
    onToggleSidebar: handleToggleSidebar,
    onOpenCalculator: handleOpenCalculator,
  });

  // ── Company favicon ─────────────────────────────────────────────
  useEffect(() => {
    if (company?.faviconUrl) {
      let link: HTMLLinkElement | null = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = getImageUrl(company.faviconUrl);
    }
  }, [company?.faviconUrl]);

  // Auto-close mobile sidebar drawer and shortcut panel on page navigation
  useEffect(() => {
    setShowSidebar(false);
    setPanelOpen(false);
  }, [location.pathname]);

  return (
    <div className="flex h-screen overflow-hidden">

      {/* Mobile Sidebar Overlay */}
      {showSidebar && (
        <div
          className="fixed inset-0 bg-black/50 z-40 min-[992px]:hidden"
          onClick={() => setShowSidebar(false)}
        />
      )}

      {/* Mobile Sidebar Drawer */}
      <div
        className={`fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out min-[992px]:hidden ${
          showSidebar ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar onClose={() => setShowSidebar(false)} />
      </div>

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">

        {/* Top Navbar (Mobile/Tablet only: <= 991px) */}
        <div className="min-[992px]:hidden relative z-30">
          <Navbar
            onMenuClick={() => setShowSidebar(true)}
            user={user}
            onProfileClick={() => navigate('/company/view')}
          />
        </div>

        {/* Horizontal Navigation (Large screens) */}
        <HorizontalNav />

        {/* Active Restore View Read-Only Snapshot Bar */}
        {activeRestoreId && (
          <div className="bg-gradient-to-r from-amber-500/12 via-amber-500/6 to-teal-500/10 dark:from-amber-500/15 dark:via-slate-900/60 dark:to-teal-500/10 border-b border-amber-500/25 px-3 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-2 text-ink min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wider shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                Read-Only Snapshot
              </span>
              {restoreError ? (
                <span className="text-rose-600 dark:text-rose-400 font-semibold truncate">
                  {restoreError}
                </span>
              ) : (
                <>
                  <span className="text-ink-muted font-medium truncate">
                    Backup of{" "}
                    <strong className="text-ink font-semibold">
                      {restoreInfo?.backupCreatedAt
                        ? new Date(restoreInfo.backupCreatedAt).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "..."}
                    </strong>
                  </span>
                  {restoreInfo?.sourceFileName && (
                    <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md bg-card-2 border border-line text-[11px] font-mono text-ink-muted truncate max-w-[320px]">
                      {restoreInfo.sourceFileName}
                    </span>
                  )}
                  {restoreInfo?.scope && (
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-teal-500/10 border border-teal-500/25 text-teal-700 dark:text-teal-300 text-[10px] font-bold">
                      {restoreInfo.scope}
                      {restoreInfo.rowCountTotal > 0
                        ? ` · ${restoreInfo.rowCountTotal.toLocaleString("en-IN")} rows`
                        : ""}
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden lg:inline text-[11px] text-ink-subtle font-medium">
                Live ERP database is untouched
              </span>
              <button
                type="button"
                onClick={() => exitRestoreView()}
                className="min-[992px]:hidden px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer transition-colors shrink-0"
              >
                Exit Restore View
              </button>
            </div>
          </div>
        )}

        {/* Content row: main + shortcut panel side by side */}
        <div className="flex flex-1 min-h-0 overflow-hidden">

          {/* Main Content */}
          <main className="flex-1 h-full w-full min-w-0 overflow-y-auto bg-page">
            <div className="layout-content-wrapper w-full max-w-[1920px] mx-auto px-3 sm:px-4 md:px-6 lg:px-8  h-full flex flex-col">
              {restoreError ? (
                <div className="my-12 mx-auto max-w-lg rounded-2xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-card p-6 text-center shadow-lg">
                  <h2 className="text-lg font-bold text-rose-600 dark:text-rose-400 mb-2">
                    Restore Snapshot Unavailable
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
                    {restoreError}
                  </p>
                  <button
                    type="button"
                    onClick={() => exitRestoreView()}
                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold cursor-pointer"
                  >
                    Return to Live ERP
                  </button>
                </div>
              ) : (
                <Outlet />
              )}
            </div>
          </main>

          {/* Shortcut Panel — right side */}
          <ShortcutPanel
            activeKey={activeKey}
            isOpen={panelOpen}
            onToggle={handleTogglePanel}
            onOpenCalculator={handleOpenCalculator}
          />
        </div>

        <Footer />
      </div>

      {/* Floating Calculator (F10) */}
      {calcOpen && <Calculator onClose={() => setCalcOpen(false)} />}
    </div>
  );
};

export default BaseLayout;
