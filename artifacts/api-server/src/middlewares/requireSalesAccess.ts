import type { NextFunction, Request, Response } from "express";

export function requireSalesAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.()) {
    return res.status(401).json({ error: "Authentication required." });
  }

  if (req.user?.role === "admin" || req.user?.role === "supervisor" || req.isSalesperson) {
    return next();
  }

  return res.status(403).json({ error: "Sales access is not enabled for this account." });
}

export function restrictSalespersonToSales(req: Request, res: Response, next: NextFunction) {
  if (req.isSalesperson) {
    return res.status(403).json({ error: "This account can only access the SalesDesk." });
  }

  return next();
}
