import type { NextFunction, Request, Response } from "express";

const STAFF_ROLES = new Set(["agent", "admin", "supervisor"]);

export function requireStaff(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.()) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  if (!req.user || !STAFF_ROLES.has(req.user.role)) {
    res.status(403).json({ error: "Staff access required" });
    return;
  }

  next();
}
