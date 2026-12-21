import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaCloudUploadAlt,
  FaCheckCircle,
  FaLock,
  FaEye,
  FaExclamationTriangle,
  FaShieldAlt,
  FaFileArchive,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type VerifyFileResult,
} from "../../../services/backupRestoreService";
import { enterRestoreView } from "../../../utils/restoreViewContext";

const UploadBackupPage: React.FC = () => {
  const navigate = useNavigate();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadedInfo, setUploadedInfo] = useState<{
    uploadedPath: string;
    fileName: string;
    sizeBytes: number;
  } | null>(null);
  const [password, setPassword] = useState("");
  const [verifyResult, setVerifyResult] = useState<VerifyFileResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [launchingView, setLaunchingView] = useState(false);

  const handleUploadAndInspect = async () => {
    if (!selectedFile) {
      toast.warning("Select a .DAT backup archive first.");
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    setVerifyResult(null);

    try {
      const res = await backupRestoreService.uploadBackupArchive(
        selectedFile,
        (pct) => setUploadProgress(pct)
      );
      setUploadedInfo({
        uploadedPath: res.uploadedPath,
        fileName: res.fileName,
        sizeBytes: res.sizeBytes,
      });

      const verified = await backupRestoreService.verifyBackupFile({
        uploadedPath: res.uploadedPath,
      });
      setVerifyResult(verified);
      if (verified.requiresPassword) {
        toast.info("Archive uploaded. Enter Backup Password to unlock & verify.");
      } else {
        toast.success("Archive uploaded & HMAC signature verified!");
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleVerifyWithPassword = async () => {
    if (!uploadedInfo) return;
    setVerifying(true);
    try {
      const verified = await backupRestoreService.verifyBackupFile({
        uploadedPath: uploadedInfo.uploadedPath,
        password,
      });
      setVerifyResult(verified);
      toast.success("Encrypted archive decrypted & HMAC verified!");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Verification failed");
    } finally {
      setVerifying(false);
    }
  };

  const handleLaunchViewRestore = async () => {
    if (!uploadedInfo) return;
    setLaunchingView(true);
    try {
      const session = await backupRestoreService.startViewRestore({
        uploadedPath: uploadedInfo.uploadedPath,
        sourceFileName: uploadedInfo.fileName,
        password: password || undefined,
      });
      toast.success(`Restored into isolated View (${session.restoreId})`);
      triggerBackupOverviewRefresh();
      enterRestoreView(session.restoreId, "/dashboard");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "View Restore failed");
    } finally {
      setLaunchingView(false);
    }
  };

  return (
    <div className="bg-page py-3 sm:py-4 space-y-5">
      <BackupRestoreHeader
        title="Upload & Inspect Backup (.DAT)"
        subtitle="Automatic 5 MB chunked streaming upload for large archives with HMAC signature, SHA-256 & schema verification."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Step 1: Dropzone Uploader */}
        <div className="lg:col-span-6 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-line-soft pb-3.5">
            <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
              <FaCloudUploadAlt size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Step 1 — Select & Upload Archive
              </h2>
              <p className="text-xs text-ink-subtle">
                Accepts BUSY-style .DAT, .zip, and legacy .sunsea archives
              </p>
            </div>
          </div>

          <label className="block border-2 border-dashed border-line hover:border-teal-500 rounded-2xl bg-card-2/50 hover:bg-card-2 p-8 text-center cursor-pointer transition-all group">
            <div className="h-14 w-14 mx-auto mb-3 rounded-2xl bg-teal-500/10 text-teal-500 flex items-center justify-center group-hover:scale-105 transition-transform">
              <FaFileArchive size={26} />
            </div>
            <div className="text-sm font-extrabold text-ink">
              {selectedFile
                ? selectedFile.name
                : "Click to choose a .DAT backup archive"}
            </div>
            <div className="text-xs text-ink-subtle mt-1.5">
              {selectedFile
                ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · ${
                    selectedFile.size > 8 * 1024 * 1024
                      ? "5 MB Chunked Streaming"
                      : "Direct Upload"
                  }`
                : "Supports encrypted & unencrypted archives (up to 1 GB chunked)"}
            </div>
            <input
              type="file"
              accept=".dat,.DAT,.zip,.sunsea"
              className="hidden"
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] || null);
                setUploadedInfo(null);
                setVerifyResult(null);
                setUploadProgress(0);
              }}
            />
          </label>

          {uploading && (
            <div className="p-3.5 rounded-xl bg-card-2 border border-line space-y-2">
              <div className="flex justify-between text-xs font-bold text-ink">
                <span>Uploading archive...</span>
                <span className="font-mono text-teal-500">{uploadProgress}%</span>
              </div>
              <div className="w-full h-2.5 bg-page rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={!selectedFile || uploading}
            onClick={handleUploadAndInspect}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors shadow-xs"
          >
            {uploading ? "Uploading & Inspecting..." : "Upload & Verify Archive"}
          </button>
        </div>

        {/* Step 2: Verification & Launch Panel */}
        <div className="lg:col-span-6 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-line-soft pb-3.5">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
              <FaShieldAlt size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Step 2 — Manifest & Security Verification
              </h2>
              <p className="text-xs text-ink-subtle">
                Tamper detection & schema compatibility preview before restoring
              </p>
            </div>
          </div>

          {!verifyResult ? (
            <div className="py-14 text-center text-xs text-ink-subtle">
              Upload a `.DAT` backup archive on the left to inspect its manifest, HMAC signature, and schema fingerprint.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs bg-card-2 p-4 rounded-xl border border-line">
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold text-ink-subtle block">
                    Backup Code
                  </span>
                  <span className="font-mono font-extrabold text-ink">
                    {verifyResult.manifest.backupCode}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold text-ink-subtle block">
                    Created At
                  </span>
                  <span className="font-semibold text-ink">
                    {new Date(verifyResult.manifest.createdAt).toLocaleString("en-IN")}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold text-ink-subtle block">
                    Scope / Mode
                  </span>
                  <span className="font-bold text-ink">
                    {verifyResult.manifest.scope} ({verifyResult.manifest.mode})
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-bold text-ink-subtle block">
                    Snapshot Footprint
                  </span>
                  <span className="font-mono font-bold text-ink">
                    {verifyResult.manifest.tableCount} tables ·{" "}
                    {verifyResult.manifest.rowCountTotal.toLocaleString("en-IN")} rows
                  </span>
                </div>
              </div>

              {!verifyResult.schemaCompatible && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs">
                  <FaExclamationTriangle className="mt-0.5 shrink-0" />
                  <span>
                    Schema fingerprint differs (`{verifyResult.manifest.schemaVersion}` vs current `{verifyResult.currentSchemaVersion}`). View Restore adapts missing/extra columns safely.
                  </span>
                </div>
              )}

              {verifyResult.requiresPassword && !verifyResult.verified && (
                <div className="space-y-2.5 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30">
                  <label className="block text-xs font-bold text-amber-400">
                    <FaLock className="inline mr-1.5" /> Archive Password Required (AES-256-GCM)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter backup password..."
                      className="flex-1 px-3 py-2 rounded-xl border border-line bg-card-2 text-ink text-sm focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      disabled={verifying || !password.trim()}
                      onClick={handleVerifyWithPassword}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {verifying ? "Checking..." : "Unlock"}
                    </button>
                  </div>
                </div>
              )}

              {verifyResult.verified && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-bold">
                    <FaCheckCircle />
                    <span>
                      HMAC Signature & SHA-256 Checksum Verified — Genuine Untampered Archive
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={launchingView}
                      onClick={handleLaunchViewRestore}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs"
                    >
                      <FaEye />
                      <span>
                        {launchingView
                          ? "Creating Isolated View..."
                          : "Open in View Restore (Safe)"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        navigate("/backup-restore/restore", {
                          state: {
                            uploadedPath: uploadedInfo?.uploadedPath,
                            fileName: uploadedInfo?.fileName,
                          },
                        })
                      }
                      className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 hover:bg-rose-500/20 text-xs font-bold cursor-pointer"
                    >
                      Go to Full Restore
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default UploadBackupPage;
