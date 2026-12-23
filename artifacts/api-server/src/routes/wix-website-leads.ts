import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { and, eq, sql } from "drizzle-orm";
import {
  agentsTable,
  db,
  salesCustomerLeadCompaniesTable,
  salesLeadsTable,
  wixWebsiteLeadSubmissionsTable,
} from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";

const router = Router();
const provider = "wix";
const source = "Orion website";
const defaultOwnerEmail = "leads@oriontracking.co.za";

class WixWebsiteLeadOwnerUnavailableError extends Error {}
class WixSubmissionInProgressError extends Error {}

const submissionSchema = z
  .object({
    submissionId: z.string().trim().min(1).max(255),
    name: z.string().trim().min(1).max(240),
    company: z.string().trim().min(1).max(240),
    email: z.string().trim().email().max(320).optional().nullable(),
    phone: z.string().trim().max(80).optional().nullable(),
    message: z.string().trim().max(5000).optional().nullable(),
  })
  .strict();

function isValidIntegrationSecret(
  providedSecret: string,
  expectedSecret: string,
) {
  const provided = Buffer.from(providedSecret);
  const expected = Buffer.from(expectedSecret);
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

router.post("/website-leads", async (req, res) => {
  const integrationSecret = process.env.WIX_WEBSITE_LEAD_SECRET;
  if (!integrationSecret || integrationSecret.length < 32) {
    logger.error("Wix website lead integration secret is missing or too short");
    return res
      .status(503)
      .json({ error: "Website lead intake is not configured." });
  }

  const authorization = req.get("authorization") ?? "";
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (
    !bearerMatch ||
    !isValidIntegrationSecret(bearerMatch[1], integrationSecret)
  ) {
    return res.status(401).json({ error: "Invalid integration credentials." });
  }

  const parsed = submissionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error:
        "Provide a submission ID, contact name, and company. Email, phone, and message must be valid when supplied.",
      details: parsed.error.issues,
    });
  }

  const submission = {
    submissionId: parsed.data.submissionId,
    name: parsed.data.name,
    company: parsed.data.company,
    email: parsed.data.email?.toLowerCase() ?? null,
    phone: parsed.data.phone ?? null,
    message: parsed.data.message ?? null,
  };
  const ownerEmail = (
    process.env.WIX_WEBSITE_LEAD_OWNER_EMAIL || defaultOwnerEmail
  )
    .trim()
    .toLowerCase();

  try {
    const result = await db.transaction(async (tx) => {
      const [claim] = await tx
        .insert(wixWebsiteLeadSubmissionsTable)
        .values({
          provider,
          submissionId: submission.submissionId,
          leadId: null,
        })
        .onConflictDoNothing()
        .returning({ id: wixWebsiteLeadSubmissionsTable.id });

      if (!claim) {
        const [existingSubmission] = await tx
          .select({
            leadId: wixWebsiteLeadSubmissionsTable.leadId,
          })
          .from(wixWebsiteLeadSubmissionsTable)
          .where(
            and(
              eq(wixWebsiteLeadSubmissionsTable.provider, provider),
              eq(
                wixWebsiteLeadSubmissionsTable.submissionId,
                submission.submissionId,
              ),
            ),
          )
          .limit(1);

        if (!existingSubmission?.leadId) {
          throw new WixSubmissionInProgressError(
            "Wix submission ID is already being processed.",
          );
        }
        return { leadId: existingSubmission.leadId, duplicate: true };
      }

      const [owner] = await tx
        .select({
          id: agentsTable.id,
        })
        .from(agentsTable)
        .where(
          and(
            sql`lower(btrim(${agentsTable.email})) = ${ownerEmail}`,
            eq(agentsTable.isSalesperson, true),
            eq(agentsTable.isArchived, false),
          ),
        )
        .limit(1);

      if (!owner) {
        throw new WixWebsiteLeadOwnerUnavailableError(
          "Wix website lead owner is not an active SalesDesk salesperson.",
        );
      }

      await tx
        .insert(salesCustomerLeadCompaniesTable)
        .values({ name: submission.company })
        .onConflictDoNothing();
      const [leadCompany] = await tx
        .select({
          id: salesCustomerLeadCompaniesTable.id,
          name: salesCustomerLeadCompaniesTable.name,
        })
        .from(salesCustomerLeadCompaniesTable)
        .where(
          sql`lower(btrim(${salesCustomerLeadCompaniesTable.name})) = ${submission.company.toLowerCase()}`,
        )
        .limit(1);

      if (!leadCompany) {
        throw new Error("Unable to resolve the submitted company.");
      }

      const [lead] = await tx
        .insert(salesLeadsTable)
        .values({
          name: submission.name,
          company: leadCompany.name,
          customerLeadCompanyId: leadCompany.id,
          email: submission.email,
          cellphone: submission.phone,
          phone: submission.phone,
          notes: submission.message,
          source,
          ownerAgentId: owner.id,
          createdByUserId: null,
        })
        .returning({ id: salesLeadsTable.id });

      await tx
        .update(wixWebsiteLeadSubmissionsTable)
        .set({ leadId: lead.id })
        .where(eq(wixWebsiteLeadSubmissionsTable.id, claim.id));

      return { leadId: lead.id, duplicate: false };
    });

    const [lead] = await db
      .select({
        id: salesLeadsTable.id,
        name: salesLeadsTable.name,
        company: salesLeadsTable.company,
        email: salesLeadsTable.email,
        phone: salesLeadsTable.phone,
        source: salesLeadsTable.source,
        status: salesLeadsTable.status,
        ownerAgentId: salesLeadsTable.ownerAgentId,
      })
      .from(salesLeadsTable)
      .where(eq(salesLeadsTable.id, result.leadId))
      .limit(1);

    if (!lead) {
      logger.error(
        { leadId: result.leadId },
        "Wix submission refers to a missing CRM lead",
      );
      return res
        .status(500)
        .json({ error: "The website lead could not be loaded." });
    }

    return res.status(result.duplicate ? 200 : 201).json({
      data: lead,
      duplicate: result.duplicate,
    });
  } catch (error) {
    if (error instanceof WixWebsiteLeadOwnerUnavailableError) {
      logger.error({ ownerEmail }, "Wix website lead owner is unavailable");
      return res.status(503).json({
        error:
          "Website lead intake is temporarily unavailable; contact an administrator.",
      });
    }
    if (error instanceof WixSubmissionInProgressError) {
      return res.status(503).json({
        error:
          "This website submission is still being processed; retry with the same submission ID.",
      });
    }
    logger.error({ err: error }, "Could not create Wix website lead");
    return res
      .status(500)
      .json({ error: "Unable to process the website submission." });
  }
});

export default router;
