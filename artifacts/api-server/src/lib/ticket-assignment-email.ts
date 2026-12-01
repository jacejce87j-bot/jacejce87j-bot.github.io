import nodemailer from "nodemailer";
import { logger } from "./logger";

export async function notifyTicketAssignee({
  ticketId,
  ticketSubject,
  assigneeName,
  assigneeEmail,
}: {
  ticketId: number;
  ticketSubject: string;
  assigneeName: string;
  assigneeEmail: string | null;
}) {
  if (!assigneeEmail) {
    logger.warn({ ticketId, assigneeName }, "Skipping ticket assignment email because assignee has no email address");
    return;
  }

  const smtpHost = process.env.SMTP_HOST;
  if (!smtpHost) {
    logger.warn({ ticketId, recipient: assigneeEmail }, "Skipping ticket assignment email because SMTP_HOST is not configured");
    return;
  }

  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure: (process.env.SMTP_SECURE || "false").toLowerCase() === "true" || port === 465,
      auth: process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
    const fromAddress = process.env.EMAIL_FROM || process.env.SMTP_USER || "no-reply@supportdesk.local";
    const appBaseUrl = process.env.APP_URL || "http://localhost:5173";
    const ticketUrl = `${appBaseUrl.replace(/\/$/, "")}/tickets/${ticketId}`;

    await transporter.sendMail({
      from: fromAddress,
      to: assigneeEmail,
      subject: `Ticket assigned to you: #${ticketId} - ${ticketSubject}`,
      text: [
        `Hi ${assigneeName || "there"},`,
        "",
        `Ticket #${ticketId} has been assigned to you.`,
        `Subject: ${ticketSubject}`,
        "",
        `View ticket: ${ticketUrl}`,
        "",
        "SupportDesk",
      ].join("\n"),
    });
  } catch (error) {
    logger.error({ err: error, ticketId, recipient: assigneeEmail }, "Failed to send ticket assignment email");
  }
}
