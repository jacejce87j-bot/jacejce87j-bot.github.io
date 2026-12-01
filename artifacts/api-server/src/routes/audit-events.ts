import { db, auditEventsTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import { Router } from "express";
import { requireAdmin } from "../middlewares/requireAdmin";

const router = Router();

router.get("/", requireAdmin, async (req, res) => {
  const requestedPage = Number(req.query.page ?? 1);
  const requestedLimit = Number(req.query.limit ?? 50);
  if (
    !Number.isSafeInteger(requestedPage) || requestedPage < 1
    || !Number.isSafeInteger(requestedLimit) || requestedLimit < 1
  ) {
    return res.status(400).json({ error: "Page and limit must be positive integers." });
  }

  const limit = Math.min(requestedLimit, 200);
  const offset = (requestedPage - 1) * limit;
  const events = await db.select().from(auditEventsTable)
    .orderBy(desc(auditEventsTable.createdAt), desc(auditEventsTable.id))
    .limit(limit)
    .offset(offset);

  res.json({
    data: events.map((event) => ({
      ...event,
      createdAt: event.createdAt.toISOString(),
    })),
    page: requestedPage,
    limit,
  });
});

export default router;
