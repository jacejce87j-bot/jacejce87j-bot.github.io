import type { AuthUser } from "@workspace/api-zod";
import { agentsTable, db, usersTable, type Agent } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../lib/jwt-secret";
import { writeAuditEvent } from "../lib/audit";
import { logger } from "../lib/logger";

declare global {
  namespace Express {
    interface User extends AuthUser {}

    interface Request {
      isAuthenticated(): this is AuthedRequest;
      user?: User;
      agent?: Agent | null;
      isSalesperson?: boolean;
      mustChangePassword?: boolean;
    }

    interface AuthedRequest {
      user: User;
    }
  }
}

interface JWTPayload {
  id: string;
}

function getAuthRole(value: unknown): AuthUser["role"] | null {
  switch (String(value ?? "").trim().toLowerCase()) {
    case "agent":
      return "agent";
    case "admin":
      return "admin";
    case "supervisor":
      return "supervisor";
    default:
      return null;
  }
}

/**
 * In-house authentication middleware.
 * Verifies standard 'Authorization: Bearer <token>' headers
 * and syncs identity state to the local DB user & agent tables.
 */
export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  req.isAuthenticated = function (this: Request) {
    return this.user != null;
  } as Request["isAuthenticated"];

  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query?.token === "string" ? req.query.token :
    typeof req.query?.auth_token === "string" ? req.query.auth_token :
    typeof req.query?.authToken === "string" ? req.query.authToken : null;
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
  const token = bearerToken || queryToken;

  if (!token) {
    next();
    return;
  }

  let decoded: JWTPayload;
  try {
    decoded = jwt.verify(token, JWT_SECRET) as JWTPayload;
  } catch {
    next();
    return;
  }

  if (!decoded?.id) {
    next();
    return;
  }

  try {
    const [dbUser] = await db.select().from(usersTable).where(eq(usersTable.id, decoded.id)).limit(1);
    if (!dbUser) {
      next();
      return;
    }
    if (dbUser.isArchived) {
      res.status(401).json({ error: "Account archived." });
      return;
    }
    const normalizedRole = getAuthRole(dbUser.role);
    if (!normalizedRole) {
      logger.warn({ userId: dbUser.id, role: dbUser.role }, "Rejecting account with an unsupported role");
      res.status(403).json({ error: "Account role is not permitted." });
      return;
    }

    req.user = {
      id: dbUser.id,
      email: dbUser.email,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      profileImageUrl: dbUser.profileImageUrl,
      role: normalizedRole,
    };
    req.mustChangePassword = dbUser.mustChangePassword;

    if (
      req.mustChangePassword &&
      !(req.method === "GET" && req.path === "/api/auth/user") &&
      !(req.method === "POST" && req.path === "/api/auth/change-password")
    ) {
      await writeAuditEvent({
        requestId: req.id ? String(req.id) : null,
        actorType: "user",
        actorUserId: dbUser.id,
        actorEmail: dbUser.email,
        actorRole: normalizedRole,
        eventType: "security_blocked",
        action: "password_change_required",
        resourceType: "users",
        resourceId: dbUser.id,
        subjectEmail: dbUser.email,
        route: req.originalUrl.split("?")[0],
        httpMethod: req.method,
        statusCode: 403,
        succeeded: false,
        changedFields: [],
      });
      res.status(403).json({
        code: "PASSWORD_CHANGE_REQUIRED",
        error: "You must change your password before continuing.",
      });
      return;
    }

    if (dbUser.email) {
      const [agent] = await db
        .select()
        .from(agentsTable)
        .where(sql`lower(${agentsTable.email}) = ${dbUser.email.trim().toLowerCase()}`)
        .limit(1);

      req.agent = agent ?? null;
      if (agent?.isArchived) {
        res.status(401).json({ error: "Agent profile archived." });
        return;
      }
      req.isSalesperson = Boolean(normalizedRole === "agent" && agent?.isSalesperson && !agent.isArchived);

      if (agent && !agent.isOnline && !agent.isArchived) {
        const requestId = req.id ? String(req.id) : null;
        const auditBase = {
          requestId,
          actorType: "user",
          actorUserId: dbUser.id,
          actorEmail: dbUser.email,
          actorRole: normalizedRole,
          action: "presence_online",
          resourceType: "agents",
          resourceId: String(agent.id),
          subjectEmail: dbUser.email,
          route: req.originalUrl.split("?")[0],
          httpMethod: req.method,
          changedFields: ["isOnline"],
        };
        await writeAuditEvent({
          ...auditBase,
          eventType: "request_started",
          statusCode: null,
          succeeded: null,
        });
        const [updatedAgent] = await db
          .update(agentsTable)
          .set({ isOnline: true })
          .where(and(eq(agentsTable.id, agent.id), eq(agentsTable.isOnline, false)))
          .returning({ id: agentsTable.id });
        await writeAuditEvent({
          ...auditBase,
          eventType: "request_completed",
          statusCode: 200,
          succeeded: Boolean(updatedAgent),
        });
      }
    } else {
      req.agent = null;
      req.isSalesperson = false;
    }
  } catch (error) {
    logger.error({ err: error, userId: decoded.id }, "Unable to load or audit authenticated account");
    res.status(500).json({ error: "Unable to load the authenticated account." });
    return;
  }

  next();
}
