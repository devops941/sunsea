import {
  Request,
  Response,
  NextFunction,
} from "express";
import jwt from "jsonwebtoken";

import { ApiError } from "../utils/ApiError";
import { env } from "../config/env";
import { JwtPayload } from "../types/auth.types";
import { livePrisma } from "../config/prisma";

export const authMiddleware = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  try {
    let token: string | undefined;

    const authHeader = req.headers.authorization;

    if (
      authHeader &&
      authHeader.startsWith("Bearer ")
    ) {
      token = authHeader.split(" ")[1];
    }

    if (!token && req.cookies?.accessToken) {
      token = req.cookies.accessToken;
    }

    if (!token) {
      return next(
        new ApiError(
          401,
          "Access token is required"
        )
      );
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(
        token,
        env.JWT_ACCESS_SECRET
      ) as JwtPayload;
    } catch (jwtErr: any) {
      console.warn(
        `[Auth] JWT verification failed (${jwtErr?.name || "Error"}): ${jwtErr?.message || "unknown"}`
      );
      return next(
        new ApiError(
          401,
          "Invalid or Expired Token"
        )
      );
    }

    if (
      !decoded?.userId ||
      !Array.isArray(decoded?.permissions) ||
      !decoded?.sessionId
    ) {
      return next(
        new ApiError(
          401,
          "Invalid token payload"
        )
      );
    }

    const isAdmin = decoded.userId.startsWith("admin_");
    
    // Verify the specific session is still active
    const session = await livePrisma.userSession.findFirst({
      where: {
        id: decoded.sessionId,
        ...(isAdmin 
          ? { adminId: BigInt(decoded.userId.replace("admin_", "")) }
          : { userId: decoded.userId }
        ),
        isActive: true,
        expiresAt: { gt: new Date() }
      }
    });

    if (!session) {
      return next(
        new ApiError(401, "Session expired or invalid")
      );
    }
    
    // Verify user/admin account is still active
    if (isAdmin) {
      const adminId = BigInt(decoded.userId.replace("admin_", ""));
      const admin = await livePrisma.admin.findUnique({
        where: { id: adminId },
        select: { status: true }
      });
      if (!admin || admin.status !== "active") {
        return next(new ApiError(401, "Admin account is suspended or inactive"));
      }
    } else {
      const user = await livePrisma.user.findUnique({
        where: { userId: decoded.userId },
        select: { status: true, roleId: true }
      });

      if (!user || user.status !== "active") {
        return next(new ApiError(401, "Account is suspended or inactive"));
      }

      if (user.roleId) {
        const rolePermissions = await livePrisma.rolePermission.findMany({
          where: { roleId: user.roleId },
          select: { permission: { select: { key: true } } }
        });
        decoded.permissions = rolePermissions.map((p) => p.permission.key);
      }
    }

    req.user = decoded;

    return next();
  } catch (err) {
    // Do not turn transient DB/network errors into 401 (which logs the user out)
    return next(err);
  }
};