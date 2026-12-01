import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../lib/logger";
import { writeAuditEvent } from "../lib/audit";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const SENSITIVE_FIELD_NAMES = new Set([
  "password",
  "passwordhash",
  "currentpassword",
  "newpassword",
  "token",
  "authtoken",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "secret",
  "clientsecret",
]);

const routeInfo = (request: Request) => {
  const route = request.originalUrl.split("?")[0];
  const segments = route.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const resourceType = segments[0] || "api";
  const secondSegment = segments[1];
  const routeId = secondSegment && (/^\d+$/.test(secondSegment) || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(secondSegment))
    ? secondSegment
    : null;

  return { route, resourceType, routeId };
};

const getAction = (request: Request, resourceType: string) => {
  if (resourceType === "auth") {
    if (request.path.endsWith("/login")) return "login";
    if (request.path.endsWith("/register")) return "register";
    if (request.path.endsWith("/change-password")) return "password_change";
  }

  switch (request.method) {
    case "POST":
      return "create";
    case "PUT":
    case "PATCH":
      return "update";
    case "DELETE":
      return "delete";
    default:
      return "write";
  }
};

const getChangedFields = (request: Request) =>
  request.body && typeof request.body === "object" && !Array.isArray(request.body)
    ? Object.keys(request.body).filter((key) => !SENSITIVE_FIELD_NAMES.has(key.toLowerCase().replace(/[^a-z0-9]/g, ""))).sort()
    : [];

const getResourceIdentity = (body: unknown): { id: string | null; label: string | null; role: string | null } => {
  if (!body || typeof body !== "object") return { id: null, label: null, role: null };
  const response = body as Record<string, unknown>;
  const nested = ["user", "ticket", "organization", "contact", "agent", "stockItem", "article", "data"]
    .map((key) => response[key])
    .find((value) => value && typeof value === "object" && !Array.isArray(value)) as Record<string, unknown> | undefined;
  const entity = nested ?? response;
  const id = typeof entity.id === "string" || typeof entity.id === "number" ? String(entity.id) : null;
  const label = typeof entity.email === "string"
    ? entity.email
    : typeof entity.name === "string" ? entity.name : null;
  const role = typeof entity.role === "string" ? entity.role : null;
  return { id, label, role };
};

export async function auditMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!WRITE_METHODS.has(req.method)) {
    next();
    return;
  }

  const { route, resourceType, routeId } = routeInfo(req);
  if (req.method === "POST" && route.endsWith("/tickets/search")) {
    next();
    return;
  }

  const requestId = req.id ? String(req.id) : randomUUID();
  const action = getAction(req, resourceType);
  const actor = req.user;
  const subjectEmail = typeof req.body?.email === "string"
    ? req.body.email.trim().toLowerCase()
    : null;
  const commonEvent = {
    requestId,
    actorType: actor ? "user" : "anonymous",
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? null,
    actorRole: actor?.role ?? null,
    action,
    resourceType,
    resourceId: routeId,
    subjectEmail,
    route,
    httpMethod: req.method,
    changedFields: getChangedFields(req),
  };

  try {
    await writeAuditEvent({
      ...commonEvent,
      eventType: "request_started",
      statusCode: null,
      succeeded: null,
    });
  } catch (error) {
    logger.error({ err: error, requestId, route, actorUserId: actor?.id }, "Could not write audit start event; blocking mutation");
    res.status(503).json({ error: "Audit logging is unavailable; this request was not processed." });
    return;
  }

  let responseIdentity = { id: null as string | null, label: null as string | null, role: null as string | null };
  const originalJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    responseIdentity = getResourceIdentity(body);
    return originalJson(body);
  }) as Response["json"];

  res.once("finish", () => {
    void writeAuditEvent({
      ...commonEvent,
      eventType: "request_completed",
      resourceId: routeId ?? responseIdentity.id,
      subjectEmail: subjectEmail ?? (action === "register" || action === "login" ? responseIdentity.label : null),
      actorType: action === "login" && res.statusCode < 400 && responseIdentity.id ? "user" : commonEvent.actorType,
      actorUserId: action === "login" && res.statusCode < 400 ? responseIdentity.id : commonEvent.actorUserId,
      actorEmail: action === "login" && res.statusCode < 400 ? responseIdentity.label : commonEvent.actorEmail,
      actorRole: action === "login" && res.statusCode < 400 ? responseIdentity.role : commonEvent.actorRole,
      statusCode: res.statusCode,
      succeeded: res.statusCode < 400,
    }).catch((error: unknown) => {
      logger.error({ err: error, requestId, route, actorUserId: actor?.id }, "Could not write audit completion event");
    });
  });

  next();
}
