import { Request, Response, NextFunction } from "express";
import { livePrisma, runWithRestoreSchema } from "../config/prisma";
import { ApiError } from "../utils/ApiError";

const SCHEMA_NAME_RE = /^sunsea_restore_[a-z0-9_]+$/;
const ALLOWED_VIEW_STATUSES = new Set(["ACTIVE", "FILE_ONLY_REMOVED"]);

// Small in-memory cache so navigating pages in Restore View avoids extra DB lookups
const sessionCache = new Map<string, { schemaName: string; expiresAt: number }>();
const CACHE_TTL_MS = 15_000;

export function invalidateRestoreSessionCache(restoreId?: string) {
  if (restoreId) {
    sessionCache.delete(restoreId);
  } else {
    sessionCache.clear();
  }
}

/**
 * Middleware mounted on `/api` that routes all ERP read traffic into an isolated
 * PostgreSQL schema when the `X-Restore-Id` header is present, while strictly
 * enforcing Read-Only mode (blocking POST/PUT/PATCH/DELETE).
 *
 * Auth (`/api/auth`) and Backup management (`/api/backup-restore`) routes are
 * exempted so login sessions and restore lifecycle actions always target Live DB.
 */
export const restoreContextMiddleware = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const rawHeader = req.headers["x-restore-id"];
  const restoreId = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim();

  if (!restoreId) {
    return next();
  }

  // Always keep auth & backup-restore management on the live database
  if (req.path.startsWith("/auth") || req.path.startsWith("/backup-restore")) {
    return next();
  }

  // Strict Read-Only enforcement inside View Restore mode
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    return next(
      new ApiError(
        403,
        "Read-only mode: cannot modify data while viewing a restored backup."
      )
    );
  }

  try {
    const cached = sessionCache.get(restoreId);
    let schemaName: string | null = null;

    if (cached && cached.expiresAt > Date.now()) {
      schemaName = cached.schemaName;
    } else {
      const session = await livePrisma.restoreSession.findUnique({
        where: { restoreId },
        select: {
          mode: true,
          status: true,
          schemaName: true,
        },
      });

      if (
        !session ||
        session.mode !== "VIEW_RESTORE" ||
        !ALLOWED_VIEW_STATUSES.has(session.status) ||
        !session.schemaName ||
        !SCHEMA_NAME_RE.test(session.schemaName)
      ) {
        sessionCache.delete(restoreId);
        return next(
          new ApiError(
            410,
            `Restore view "${restoreId}" is unavailable or its restored data was removed.`
          )
        );
      }

      schemaName = session.schemaName;
      sessionCache.set(restoreId, {
        schemaName,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
    }

    return runWithRestoreSchema({ restoreId, schemaName }, () => next());
  } catch (err) {
    return next(err);
  }
};
