import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaCloudUploadAlt,
  FaCheckCircle,
  FaLock,
  FaEye,
  FaEyeSlash,
  FaExclamationTriangle,
  FaShieldAlt,
  FaFileArchive,
  FaServer,
  FaSync,
} from "react-icons/fa";
import BackupRestoreHeader from "../components/BackupRestoreHeader";
import CustomButton from "../../../components/ui/Button/Button";
import TextInput from "../../../components/form/TextInput/TextInput";
import backupRestoreService, {
  triggerBackupOverviewRefresh,
  type ServerArchiveFile,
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
  const [showPassword, setShowPassword] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyFileResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [launchingView, setLaunchingView] = useState(false);
  const [sourceMode, setSourceMode] = useState<"DEVICE" | "SERVER">("DEVICE");
  const [folderFilter, setFolderFilter] = useState<"ALL" | "archives" | "safety">("ALL");
  const [serverFiles, setServerFiles] = useState<ServerArchiveFile[]>([]);
  const [loadingServerFiles, setLoadingServerFiles] = useState(false);
  const [inspectingPath, setInspectingPath] = useState<string | null>(null);

  const loadServerFiles = useCallback(async () => {
    setLoadingServerFiles(true);
    try {
      const list = await backupRestoreService.listServerFiles(
        folderFilter === "ALL" ? undefined : folderFilter
      );
      setServerFiles(list);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load server backup folders");
    } finally {
      setLoadingServerFiles(false);
    }
  }, [folderFilter]);

  useEffect(() => {
    if (sourceMode === "SERVER") {
      loadServerFiles();
    }
  }, [sourceMode, loadServerFiles]);

  const handleInspectServerFile = async (file: ServerArchiveFile) => {
    setInspectingPath(file.serverPath);
    setPassword("");
    setVerifyResult(null);
    try {
      setUploadedInfo({
        uploadedPath: file.serverPath,
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
      });
      const verified = await backupRestoreService.verifyBackupFile({
        uploadedPath: file.serverPath,
      });
      setVerifyResult(verified);
      if (verified.requiresPassword) {
        toast.info(`Selected ${file.fileName}. Enter Backup Password to unlock & verify.`);
      } else {
        toast.success(`Verified ${file.fileName} from server ${file.folder}/ folder!`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to inspect server archive");
    } finally {
      setInspectingPath(null);
    }
  };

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
        {/* Step 1: Dropzone Uploader OR Live Server Folders */}
        <div className="lg:col-span-6 bg-card rounded-2xl border border-line-soft p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-3.5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                {sourceMode === "SERVER" ? <FaServer size={18} /> : <FaCloudUploadAlt size={18} />}
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  Step 1 — Select Archive Source
                </h2>
                <p className="text-xs text-ink-subtle">
                  {sourceMode === "SERVER"
                    ? "Browse live server archives/ & safety/ folders directly"
                    : "Accepts BUSY-style .DAT, .zip, and legacy .sunsea archives"}
                </p>
              </div>
            </div>

            <div className="bg-card-2 border border-line p-1 rounded-xl inline-flex gap-1">
              <button
                type="button"
                onClick={() => {
                  if (sourceMode !== "DEVICE") {
                    setSourceMode("DEVICE");
                    setUploadedInfo(null);
                    setVerifyResult(null);
                    setPassword("");
                    setUploadProgress(0);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  sourceMode === "DEVICE"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => {
                  if (sourceMode !== "SERVER") {
                    setSourceMode("SERVER");
                    setSelectedFile(null);
                    setUploadedInfo(null);
                    setVerifyResult(null);
                    setPassword("");
                    setUploadProgress(0);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  sourceMode === "SERVER"
                    ? "bg-teal-600 text-white shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Server Folders
              </button>
            </div>
          </div>

          {sourceMode === "DEVICE" ? (
            <>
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

              <CustomButton
                text={uploading ? "Uploading & Inspecting..." : "Upload & Verify Archive"}
                icon={FaCloudUploadAlt}
                variant="primary"
                size="md"
                width="100%"
                disabled={!selectedFile || uploading}
                onClick={handleUploadAndInspect}
              />
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex gap-1 bg-card-2 border border-line p-1 rounded-xl">
                  {(["ALL", "archives", "safety"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFolderFilter(tab)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        folderFilter === tab
                          ? "bg-teal-600 text-white"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {tab === "ALL" ? "All Folders" : `${tab}/`}
                    </button>
                  ))}
                </div>
                <CustomButton
                  text="Refresh"
                  icon={FaSync}
                  variant="secondary"
                  size="sm"
                  disabled={loadingServerFiles}
                  onClick={loadServerFiles}
                />
              </div>

              <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                {loadingServerFiles ? (
                  <div className="py-10 text-center text-xs text-ink-subtle">
                    Scanning server backup folders...
                  </div>
                ) : serverFiles.length === 0 ? (
                  <div className="py-10 text-center text-xs text-ink-subtle border border-dashed border-line rounded-xl">
                    No `.DAT` files found in server `archives/` or `safety/` folders.
                  </div>
                ) : (
                  serverFiles.map((file) => {
                    const isSelected = uploadedInfo?.uploadedPath === file.serverPath;
                    const isBusy = inspectingPath === file.serverPath;
                    return (
                      <div
                        key={file.serverPath}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                          isSelected
                            ? "border-teal-500 bg-teal-500/10"
                            : "border-line bg-card-2/70 hover:bg-card-2"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                file.folder === "safety"
                                  ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                                  : "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                              }`}
                            >
                              {file.folder}/
                            </span>
                            {file.encrypted && <FaLock className="text-amber-500 text-[10px]" />}
                            <span className="text-xs font-mono font-bold text-ink truncate">
                              {file.fileName}
                            </span>
                          </div>
                          <div className="text-[11px] text-ink-subtle mt-1 flex items-center gap-2">
                            <span>{(file.sizeBytes / 1024).toFixed(1)} KB</span>
                            <span>·</span>
                            <span>{new Date(file.modifiedAt).toLocaleString("en-IN")}</span>
                          </div>
                        </div>
                        <CustomButton
                          text={isBusy ? "Checking..." : isSelected ? "Selected" : "Inspect"}
                          variant={isSelected ? "secondary" : "primary"}
                          size="sm"
                          disabled={inspectingPath !== null}
                          onClick={() => handleInspectServerFile(file)}
                        />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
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
                <div className="space-y-2.5 p-4 rounded-xl bg-card-2/60 border border-line">
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <TextInput
                        label="Archive Password Required (AES-256-GCM)"
                        name="uploadArchivePassword"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && password.trim() && !verifying) {
                            handleVerifyWithPassword();
                          }
                        }}
                        placeholder="Enter backup password..."
                        inputClassName="!bg-card !border-line"
                        icon={<FaLock className="text-amber-600 dark:text-amber-400" />}
                        trailingIcon={
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="text-ink-subtle hover:text-ink p-1 cursor-pointer"
                          >
                            {showPassword ? <FaEyeSlash className="text-sm" /> : <FaEye className="text-sm" />}
                          </button>
                        }
                      />
                    </div>
                    <CustomButton
                      text={verifying ? "Checking..." : "Unlock"}
                      variant="primary"
                      size="md"
                      disabled={verifying || !password.trim()}
                      onClick={handleVerifyWithPassword}
                    />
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

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex-1">
                      <CustomButton
                        text={
                          launchingView
                            ? "Creating Isolated View..."
                            : "Open in View Restore (Safe)"
                        }
                        icon={FaEye}
                        variant="primary"
                        size="md"
                        width="100%"
                        disabled={launchingView}
                        onClick={handleLaunchViewRestore}
                      />
                    </div>

                    <CustomButton
                      text="Go to Full Restore"
                      variant="danger"
                      size="md"
                      onClick={() =>
                        navigate("/backup-restore/restore", {
                          state: {
                            uploadedPath: uploadedInfo?.uploadedPath,
                            fileName: uploadedInfo?.fileName,
                          },
                        })
                      }
                    />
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
