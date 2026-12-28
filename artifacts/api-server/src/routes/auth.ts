import { GetCurrentAuthUserResponse } from "@workspace/api-zod";
import { agentsTable, db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { JWT_SECRET } from "../lib/jwt-secret";

const router: IRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(128),
});

/**
 * POST /api/auth/login
 * Internal login endpoint that validates user credentials and issues a JWT token.
 */
router.post("/auth/login", async (req: Request, res: Response) => {
  try {
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Invalid email or password format." });
      return;
    }

    const { email, password } = parseResult.data;
    const normalizedEmail = email.trim().toLowerCase();

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, normalizedEmail))
      .limit(1);

    if (!user) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    if (user.isArchived) {
      res.status(403).json({ error: "This account has been archived. Contact an administrator." });
      return;
    }
    const [agent] = await db.select({ isArchived: agentsTable.isArchived })
      .from(agentsTable)
      .where(sql`lower(${agentsTable.email}) = ${normalizedEmail}`)
      .limit(1);
    if (agent?.isArchived) {
      res.status(403).json({ error: "This agent profile has been archived. Contact an administrator." });
      return;
    }

    if (typeof user.passwordHash !== "string" || !user.passwordHash) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const safeRole = String(user.role ?? "").trim().toLowerCase();
    if (!["agent", "admin", "supervisor"].includes(safeRole)) {
      res.status(403).json({ error: "This account does not have staff access." });
      return;
    }
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: safeRole,
      },
      JWT_SECRET,
      { expiresIn: "30d" },
    );

    const responseBody = {
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImageUrl: user.profileImageUrl,
        role: safeRole,
        mustChangePassword: user.mustChangePassword,
      },
    };
    res.json(responseBody);
  } catch (_err) {
    res.status(500).json({ error: "Internal server authentication error." });
  }
});

router.post("/auth/register", async (req: Request, res: Response) => {
  res.status(403).json({
    code: "INVITE_ONLY",
    error: "Public registration is disabled. Contact a SupportDesk administrator for an account.",
  });
});

router.get("/auth/user", (req: Request, res: Response) => {
  const responseBody = {
    user: req.isAuthenticated?.() ? req.user ?? null : null,
  };

  try {
    const parsed = GetCurrentAuthUserResponse.parse(responseBody);
    res.json({
      ...parsed,
      user: parsed.user
        ? {
          ...parsed.user,
          mustChangePassword: req.mustChangePassword ?? false,
          isSalesperson: req.isSalesperson ?? false,
          department: req.agent?.department ?? null,
        }
        : null,
    });
  } catch {
    res.status(500).json({ error: "Unable to load the authenticated user." });
  }
});

router.post("/auth/change-password", async (req: Request, res: Response) => {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "Authentication is required." });
    return;
  }

  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Enter your current password and a new password of at least 12 characters.",
    });
    return;
  }

  try {
    const [storedUser] = await db
      .select({ passwordHash: usersTable.passwordHash })
      .from(usersTable)
      .where(eq(usersTable.id, user.id))
      .limit(1);

    if (!storedUser?.passwordHash || !(await bcrypt.compare(parsed.data.currentPassword, storedUser.passwordHash))) {
      res.status(401).json({ error: "Your current password is incorrect." });
      return;
    }

    if (await bcrypt.compare(parsed.data.newPassword, storedUser.passwordHash)) {
      res.status(400).json({ error: "Choose a new password that differs from your current password." });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await db
      .update(usersTable)
      .set({ passwordHash, mustChangePassword: false, updatedAt: new Date() })
      .where(eq(usersTable.id, user.id));

    res.json({ message: "Password updated successfully.", mustChangePassword: false });
  } catch (_err) {
    res.status(500).json({ error: "Unable to update your password." });
  }
});

export default router;
