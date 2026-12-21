import fs from "fs";
import path from "path";
import zlib from "zlib";
import crypto from "crypto";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";

const MAGIC_LINE = "SUNSEA_ARCHIVE_V2";
const ZIP_MAGIC = 0x04034b50;

export interface ArchiveManifest {
  format: typeof MAGIC_LINE;
  backupCode: string;
  createdAt: string;
  createdBy?: string;
  createdByName?: string;
  appVersion: string;
  schemaVersion: string;
  scope: string;
  scopeDetails?: Record<string, any> | null;
  mode: string;
  encrypted: boolean;
  tableCount: number;
  rowCountTotal: number;
  tableRowCounts: Record<string, number>;
  uploadFileCount: number;
  checksumSha256: string;
}

export interface ArchiveTableData {
  name: string;
  columns: {
    name: string;
    dataType: string;
    udtName: string;
    isNullable: boolean;
  }[];
  rows: Record<string, any>[];
}

export interface ArchiveSequenceData {
  tableName: string;
  columnName: string;
  sequenceName: string;
  lastValue: string;
}

export interface ArchiveUploadEntry {
  relativePath: string;
  base64Content: string;
  size: number;
}

export interface ArchivePayload {
  manifest: ArchiveManifest;
  tables: ArchiveTableData[];
  sequences: ArchiveSequenceData[];
  uploads: ArchiveUploadEntry[];
}

export interface ArchiveEnvelopeHeader {
  format: typeof MAGIC_LINE;
  encrypted: boolean;
  salt?: string;
  iv?: string;
  authTag?: string;
  uploadsIv?: string;
  uploadsAuthTag?: string;
  hmacSignature: string;
  manifestSummary: {
    backupCode: string;
    createdAt: string;
    appVersion: string;
    schemaVersion: string;
    scope: string;
    scopeDetails?: Record<string, any> | null;
    mode: string;
    tableCount: number;
    rowCountTotal: number;
    uploadFileCount: number;
    checksumSha256: string;
  };
}

// ─── Minimal Dependency-Free Standard PKZIP Reader/Writer ─────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function getDosDateTime(d = new Date()): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  const date =
    ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const time =
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { time, date };
}

function buildZipBuffer(
  entries: { name: string; data: Buffer }[]
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  const { time, date } = getDosDateTime();

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, "/").replace(/^\/+/, "");
    const nameBuf = Buffer.from(cleanName, "utf8");
    const rawCrc = crc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data, { level: 6 });

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed 2.0
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(8, 8); // compression method: deflate
    lfh.writeUInt16LE(time, 10);
    lfh.writeUInt16LE(date, 12);
    lfh.writeUInt32LE(rawCrc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(entry.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra length

    localParts.push(lfh, nameBuf, compressed);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(8, 10); // deflate
    cdh.writeUInt16LE(time, 12);
    cdh.writeUInt16LE(date, 14);
    cdh.writeUInt32LE(rawCrc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(entry.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra length
    cdh.writeUInt16LE(0, 32); // comment length
    cdh.writeUInt16LE(0, 34); // disk number
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function readZipEntries(zipBuffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory signature backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new ApiError(400, "Corrupt .zip backup archive: missing End of Central Directory.");
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  const files = new Map<string, Buffer>();
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBuffer.length || zipBuffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new ApiError(400, "Corrupt .zip backup archive: invalid Central Directory entry.");
    }
    const method = zipBuffer.readUInt16LE(pos + 10);
    const compSize = zipBuffer.readUInt32LE(pos + 20);
    const nameLen = zipBuffer.readUInt16LE(pos + 28);
    const extraLen = zipBuffer.readUInt16LE(pos + 30);
    const commentLen = zipBuffer.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(pos + 42);

    const fileName = zipBuffer.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith("/")) continue;
    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== ZIP_MAGIC) {
      throw new ApiError(400, `Corrupt .zip entry "${fileName}": invalid Local File Header.`);
    }

    const lfhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = zipBuffer.subarray(dataStart, dataStart + compSize);

    let data: Buffer;
    if (method === 0) {
      data = rawSlice;
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawSlice);
    } else {
      throw new ApiError(400, `Unsupported ZIP compression method (${method}) for "${fileName}".`);
    }
    files.set(fileName, data);
  }

  return files;
}

// ─── Cryptography & HMAC Helpers ─────────────────────────────────────────────

function getHmacSecret(): string {
  return env.BACKUP_HMAC_SECRET || env.JWT_ACCESS_SECRET;
}

function computeHmac(checksumSha256: string, manifest: ArchiveManifest): string {
  const canonical = [
    manifest.format,
    manifest.backupCode,
    manifest.createdAt,
    manifest.schemaVersion,
    manifest.scope,
    String(manifest.tableCount),
    String(manifest.rowCountTotal),
    checksumSha256,
  ].join("|");
  return crypto
    .createHmac("sha256", getHmacSecret())
    .update(canonical, "utf8")
    .digest("hex");
}

function deriveAesKey(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, Buffer.from(saltHex, "hex"), 32);
}

/**
 * Packages a complete archive payload into a standard BUSY-compatible `.zip` file:
 *   - manifest.json      (UTF-8 security header, checksum, HMAC & metadata)
 *   - database.json.gz   (or AES-256-GCM encrypted `database.enc`)
 *   - uploads/<path>     (or AES-256-GCM encrypted `uploads.enc` when password protected)
 */
export async function writeSunseaArchive(
  outputPath: string,
  payloadInput: Omit<ArchivePayload, "manifest"> & {
    manifest: Omit<ArchiveManifest, "format" | "checksumSha256">;
  },
  password?: string
): Promise<{ sizeBytes: number; header: ArchiveEnvelopeHeader }> {
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });

  const bodyForHash = JSON.stringify({
    tables: payloadInput.tables,
    sequences: payloadInput.sequences,
    uploads: payloadInput.uploads,
  });
  const checksumSha256 = crypto
    .createHash("sha256")
    .update(bodyForHash, "utf8")
    .digest("hex");

  const fullManifest: ArchiveManifest = {
    ...payloadInput.manifest,
    format: MAGIC_LINE,
    checksumSha256,
  };

  const hmacSignature = computeHmac(checksumSha256, fullManifest);

  const dbPayloadJson = Buffer.from(
    JSON.stringify({
      manifest: fullManifest,
      tables: payloadInput.tables,
      sequences: payloadInput.sequences,
    }),
    "utf8"
  );
  const dbCompressed = zlib.gzipSync(dbPayloadJson, { level: 6 });

  const hasPassword = Boolean(password && password.trim().length > 0);
  const zipEntries: { name: string; data: Buffer }[] = [];

  let salt: string | undefined;
  let iv: string | undefined;
  let authTag: string | undefined;
  let uploadsIv: string | undefined;
  let uploadsAuthTag: string | undefined;

  if (hasPassword && password) {
    salt = crypto.randomBytes(16).toString("hex");
    const key = deriveAesKey(password.trim(), salt);

    const dbIvBuf = crypto.randomBytes(12);
    iv = dbIvBuf.toString("hex");
    const dbCipher = crypto.createCipheriv("aes-256-gcm", key, dbIvBuf);
    const dbEnc = Buffer.concat([dbCipher.update(dbCompressed), dbCipher.final()]);
    authTag = dbCipher.getAuthTag().toString("hex");
    zipEntries.push({ name: "database.enc", data: dbEnc });

    if (payloadInput.uploads.length > 0) {
      const upJson = zlib.gzipSync(
        Buffer.from(JSON.stringify(payloadInput.uploads), "utf8"),
        { level: 6 }
      );
      const upIvBuf = crypto.randomBytes(12);
      uploadsIv = upIvBuf.toString("hex");
      const upCipher = crypto.createCipheriv("aes-256-gcm", key, upIvBuf);
      const upEnc = Buffer.concat([upCipher.update(upJson), upCipher.final()]);
      uploadsAuthTag = upCipher.getAuthTag().toString("hex");
      zipEntries.push({ name: "uploads.enc", data: upEnc });
    }
  } else {
    zipEntries.push({ name: "database.json.gz", data: dbCompressed });
    for (const u of payloadInput.uploads) {
      const cleanRel = u.relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
      zipEntries.push({
        name: `uploads/${cleanRel}`,
        data: Buffer.from(u.base64Content, "base64"),
      });
    }
  }

  const header: ArchiveEnvelopeHeader = {
    format: MAGIC_LINE,
    encrypted: hasPassword,
    ...(salt ? { salt } : {}),
    ...(iv ? { iv } : {}),
    ...(authTag ? { authTag } : {}),
    ...(uploadsIv ? { uploadsIv } : {}),
    ...(uploadsAuthTag ? { uploadsAuthTag } : {}),
    hmacSignature,
    manifestSummary: {
      backupCode: fullManifest.backupCode,
      createdAt: fullManifest.createdAt,
      appVersion: fullManifest.appVersion,
      schemaVersion: fullManifest.schemaVersion,
      scope: fullManifest.scope,
      scopeDetails: fullManifest.scopeDetails ?? null,
      mode: fullManifest.mode,
      tableCount: fullManifest.tableCount,
      rowCountTotal: fullManifest.rowCountTotal,
      uploadFileCount: fullManifest.uploadFileCount,
      checksumSha256,
    },
  };

  zipEntries.unshift({
    name: "manifest.json",
    data: Buffer.from(JSON.stringify(header, null, 2), "utf8"),
  });

  const zipBuffer = buildZipBuffer(zipEntries);
  await fs.promises.writeFile(outputPath, zipBuffer);

  return {
    sizeBytes: zipBuffer.length,
    header,
  };
}

// ─── Legacy .sunsea Envelope Fallback Reader ──────────────────────────────────

function splitLegacyEnvelope(fileBuffer: Buffer): {
  header: ArchiveEnvelopeHeader;
  payloadBytes: Buffer;
} {
  const firstNl = fileBuffer.indexOf(0x0a);
  if (firstNl === -1) {
    throw new ApiError(400, "Invalid backup file format.");
  }

  const magic = fileBuffer.subarray(0, firstNl).toString("utf8").trim();
  if (magic !== MAGIC_LINE) {
    throw new ApiError(
      400,
      "Unrecognized backup archive. Upload a valid SUNSEA .zip (or legacy .sunsea) backup."
    );
  }

  const secondNl = fileBuffer.indexOf(0x0a, firstNl + 1);
  if (secondNl === -1) {
    throw new ApiError(400, "Corrupt backup archive: incomplete manifest header.");
  }

  let header: ArchiveEnvelopeHeader;
  try {
    header = JSON.parse(fileBuffer.subarray(firstNl + 1, secondNl).toString("utf8"));
  } catch {
    throw new ApiError(400, "Corrupt backup archive: invalid JSON manifest.");
  }

  if (
    header?.format !== MAGIC_LINE ||
    !header.hmacSignature ||
    !header.manifestSummary?.checksumSha256
  ) {
    throw new ApiError(400, "Corrupt backup archive: incomplete security metadata.");
  }

  return {
    header,
    payloadBytes: fileBuffer.subarray(secondNl + 1),
  };
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf.readUInt32LE(0) === ZIP_MAGIC;
}

/**
 * Inspects a `.zip` (or legacy `.sunsea`) backup archive header without decrypting payload bytes.
 */
export async function inspectSunseaArchive(
  filePath: string
): Promise<ArchiveEnvelopeHeader> {
  if (!fs.existsSync(filePath)) {
    throw new ApiError(404, "Backup archive file not found on disk.");
  }

  const fileBuf = await fs.promises.readFile(filePath);
  if (isZipBuffer(fileBuf)) {
    const entries = readZipEntries(fileBuf);
    const manifestBuf = entries.get("manifest.json");
    if (!manifestBuf) {
      throw new ApiError(
        400,
        "ZIP archive is not a valid SUNSEA ERP backup (missing manifest.json)."
      );
    }
    let header: ArchiveEnvelopeHeader;
    try {
      header = JSON.parse(manifestBuf.toString("utf8"));
    } catch {
      throw new ApiError(400, "Corrupt manifest.json inside .zip archive.");
    }
    if (
      header?.format !== MAGIC_LINE ||
      !header.hmacSignature ||
      !header.manifestSummary?.checksumSha256
    ) {
      throw new ApiError(400, "Invalid security metadata in ZIP manifest.json.");
    }
    return header;
  }

  const { header } = splitLegacyEnvelope(fileBuf);
  return header;
}

/**
 * Fully decrypts (if encrypted), decompresses, verifies SHA-256 checksum & HMAC
 * signature, and returns the verified payload for both `.zip` and legacy `.sunsea`.
 */
export async function readAndVerifySunseaArchive(
  filePath: string,
  password?: string
): Promise<{ header: ArchiveEnvelopeHeader; payload: ArchivePayload }> {
  if (!fs.existsSync(filePath)) {
    throw new ApiError(404, "Backup archive file not found on disk.");
  }

  const raw = await fs.promises.readFile(filePath);
  let header: ArchiveEnvelopeHeader;
  let payload: ArchivePayload;

  if (isZipBuffer(raw)) {
    const entries = readZipEntries(raw);
    const manifestBuf = entries.get("manifest.json");
    if (!manifestBuf) {
      throw new ApiError(
        400,
        "ZIP archive is not a valid SUNSEA ERP backup (missing manifest.json)."
      );
    }
    try {
      header = JSON.parse(manifestBuf.toString("utf8"));
    } catch {
      throw new ApiError(400, "Corrupt manifest.json inside .zip archive.");
    }

    if (
      header?.format !== MAGIC_LINE ||
      !header.hmacSignature ||
      !header.manifestSummary?.checksumSha256
    ) {
      throw new ApiError(400, "Invalid security metadata in ZIP manifest.json.");
    }

    let dbCompressed: Buffer;
    let uploads: ArchiveUploadEntry[] = [];

    if (header.encrypted) {
      if (!password || !password.trim()) {
        throw new ApiError(
          400,
          "This backup is encrypted. Please enter the Backup Password."
        );
      }
      if (!header.salt || !header.iv || !header.authTag) {
        throw new ApiError(400, "Encrypted archive is missing cryptographic parameters.");
      }
      const encDb = entries.get("database.enc");
      if (!encDb) {
        throw new ApiError(400, "Corrupt encrypted ZIP archive: missing database.enc.");
      }
      try {
        const key = deriveAesKey(password.trim(), header.salt);
        const decipher = crypto.createDecipheriv(
          "aes-256-gcm",
          key,
          Buffer.from(header.iv, "hex")
        );
        decipher.setAuthTag(Buffer.from(header.authTag, "hex"));
        dbCompressed = Buffer.concat([decipher.update(encDb), decipher.final()]);

        const encUploads = entries.get("uploads.enc");
        if (encUploads && header.uploadsIv && header.uploadsAuthTag) {
          const upDecipher = crypto.createDecipheriv(
            "aes-256-gcm",
            key,
            Buffer.from(header.uploadsIv, "hex")
          );
          upDecipher.setAuthTag(Buffer.from(header.uploadsAuthTag, "hex"));
          const upGzip = Buffer.concat([
            upDecipher.update(encUploads),
            upDecipher.final(),
          ]);
          uploads = JSON.parse(zlib.gunzipSync(upGzip).toString("utf8"));
        }
      } catch {
        throw new ApiError(
          401,
          "Incorrect Backup Password or corrupted encrypted archive."
        );
      }
    } else {
      const dbGz = entries.get("database.json.gz");
      if (!dbGz) {
        throw new ApiError(400, "Corrupt ZIP backup: missing database.json.gz.");
      }
      dbCompressed = dbGz;

      for (const [name, buf] of entries.entries()) {
        if (name.startsWith("uploads/")) {
          uploads.push({
            relativePath: name.slice("uploads/".length),
            base64Content: buf.toString("base64"),
            size: buf.length,
          });
        }
      }
    }

    let dbObj: {
      manifest: ArchiveManifest;
      tables: ArchiveTableData[];
      sequences: ArchiveSequenceData[];
    };
    try {
      dbObj = JSON.parse(zlib.gunzipSync(dbCompressed).toString("utf8"));
    } catch {
      throw new ApiError(400, "Failed to decompress database payload inside .zip archive.");
    }

    payload = {
      manifest: dbObj.manifest,
      tables: dbObj.tables,
      sequences: dbObj.sequences,
      uploads,
    };
  } else {
    // Legacy .sunsea container fallback
    const split = splitLegacyEnvelope(raw);
    header = split.header;
    let compressedBytes = split.payloadBytes;

    if (header.encrypted) {
      if (!password || !password.trim()) {
        throw new ApiError(
          400,
          "This backup is encrypted. Please enter the Backup Password."
        );
      }
      if (!header.salt || !header.iv || !header.authTag) {
        throw new ApiError(400, "Encrypted archive is missing cryptographic parameters.");
      }
      try {
        const key = deriveAesKey(password.trim(), header.salt);
        const decipher = crypto.createDecipheriv(
          "aes-256-gcm",
          key,
          Buffer.from(header.iv, "hex")
        );
        decipher.setAuthTag(Buffer.from(header.authTag, "hex"));
        compressedBytes = Buffer.concat([
          decipher.update(compressedBytes),
          decipher.final(),
        ]);
      } catch {
        throw new ApiError(
          401,
          "Incorrect Backup Password or corrupted encrypted archive."
        );
      }
    }

    try {
      payload = JSON.parse(zlib.gunzipSync(compressedBytes).toString("utf8"));
    } catch {
      throw new ApiError(400, "Failed to decompress legacy backup archive.");
    }
  }

  // Recompute SHA-256 checksum of data + verify HMAC signature
  const recomputedSha256 = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        tables: payload.tables,
        sequences: payload.sequences,
        uploads: payload.uploads,
      }),
      "utf8"
    )
    .digest("hex");

  if (recomputedSha256 !== payload.manifest?.checksumSha256) {
    throw new ApiError(
      400,
      "Checksum mismatch: backup archive appears corrupted or modified."
    );
  }

  const expectedHmac = computeHmac(recomputedSha256, payload.manifest);
  const actualBuf = Buffer.from(header.hmacSignature, "hex");
  const expectedBuf = Buffer.from(expectedHmac, "hex");
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new ApiError(
      400,
      "HMAC signature verification failed: archive was tampered with or created with a different server key."
    );
  }

  return { header, payload };
}
