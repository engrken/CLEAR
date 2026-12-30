import { moneyCentavos, moneyNumber } from "@/lib/money-precision";
import { formatManilaDateTime24, manilaDateInput } from '@/lib/clear-timezone';
import { resolveReceiptBranding } from '@/lib/receipt-branding';
import "server-only";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { sendEmail } from "@/lib/mailer";
import { emailPreferenceUrl, getTransactionEmailPreference, mayDeliverToRole } from "@/lib/transaction-email-preferences";
import { withDigitalReceiptQueueContextTransaction, withOrganizationContextTransaction } from "@/lib/tenant-context";
import { lockReceiptNumber } from "@/lib/receipt-number";

/* Durable, tenant-scoped delivery outbox. Queue entries are inserted in the SAME
   transaction as the financial record. SMTP happens ONLY after commit. */
type Tx = Prisma.TransactionClient;
const emailOK = (v: unknown) => typeof v === "string" &&
  /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v.trim()) && v.length <= 254;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g,
  c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c] || c));
const pesos = (v: number) => `PHP ${Number(v).toFixed(2)}`;
const active = (v: string) => !/VOID|CANCEL|REJECT/i.test(v);

export type NoticeInput = {
  organizationId: string;
  eventKey: string; // Unique within a tenant and transaction; never a client-controlled key.
  documentType: string; // Payment Receipt, Remittance Rejection Notice, etc.
  referenceNo: string;
  academicYear: string;
  term: string;
  amount: number;
  officerName: string;
  officerEmail?: string | null; // From requireTabAccess(), not form input.
  participantName?: string;
  participantEmail?: string | null; // Looked up from Student/TenantUser DB.
  participantRole?: string;
  details?: Array<{label:string;value:string}>;
};

export async function enqueueAccountingNotice(tx: Tx, n: NoticeInput) {
  if (!Number.isFinite(n.amount) || n.amount < 0 || !n.eventKey || !n.referenceNo) {
    throw new Error("Invalid digital document attributes.");
  }
  const org = await tx.organization.findUnique({ where: { id: n.organizationId },
    select: { name: true, reportSchoolName: true, reportSchoolAddress: true } });
  if (!org) throw new Error("Receipt organization does not exist.");
  const branding = resolveReceiptBranding(org);
  const subject = `${n.documentType} ${n.referenceNo} — ${branding.schoolName}`;
  const common: Array<[string,string]> = [
    ...(branding.configuredSchoolName ? [["School / Institution", branding.schoolName] as [string,string]] : []),
    ["College / Department / Organization", branding.organizationName],
    ["Document", n.documentType], ["Reference", n.referenceNo],
    ["Academic year", n.academicYear], ["Period", n.term],
    [n.documentType === "Remittance Rejection Notice" ? "Submitted amount (not received)" : "Transaction amount", pesos(n.amount)], ["Processed by", n.officerName],
    ["Issued at (PHT)", formatManilaDateTime24(new Date())],
    ...((n.details || []).map(x => [x.label, x.value] as [string,string])),
  ];
  const recipients = new Map<string, string[]>();
  const add = (address: unknown, role: string) => {
    if (!emailOK(address)) return;
    const e = String(address).trim().toLowerCase();
    const roles = recipients.get(e) || [];
    if (!roles.includes(role)) roles.push(role);
    recipients.set(e, roles);
  };
  add(n.participantEmail, n.participantRole || "Student");
  add(n.officerEmail, "Processing Officer (Duplicate Copy)");
  if (recipients.size === 0) {
    // No customer/student or officer address exists; do NOT send to unverified
    // addresses supplied by a browser. Financial transaction remains valid.
    return { queued: 0 };
  }
  // Respect each recipient's opt-out at queue time. An officer opt-out never
  // suppresses the student's separate copy, and vice versa.
  const eligible: Array<{ email: string; roles: string[] }> = [];
  for (const [recipientEmail, roles] of recipients) {
    const role = roles.join(" + ");
    const settings = await getTransactionEmailPreference(tx, n.organizationId, recipientEmail);
    if (mayDeliverToRole(role, settings)) eligible.push({ email: recipientEmail, roles });
  }
  if (!eligible.length) return { queued: 0 };
  await tx.digitalReceiptDelivery.createMany({
    data: eligible.map(({ email: recipientEmail, roles }) => ({
      organizationId: n.organizationId,
      eventKey: n.eventKey,
      documentType: n.documentType,
      referenceNo: n.referenceNo,
      recipientEmail,
      recipientRole: roles.join(" + "),
      subject,
      html: `<!doctype html><html><body style="font:14px Arial,sans-serif;color:#152334;max-width:680px;margin:auto;line-height:1.5">
        <h2 style="color:#1268a5">${esc(branding.schoolName)}</h2>
        ${branding.showOrganizationLine ? `<p style="font-weight:600;margin:0 0 4px"><strong>College / Department / Organization:</strong> ${esc(branding.organizationName)}</p>` : ""}
        ${branding.schoolAddress ? `<p style="font-size:12px;color:#64748b;margin:0 0 12px">${esc(branding.schoolAddress)}</p>` : ""}
        <h3>${esc(n.documentType)}</h3>
        <p><b>Copy for:</b> ${esc(roles.join(" and "))}</p>
        ${n.participantName ? `<p><b>Student / Requestor:</b> ${esc(n.participantName)}</p>` : ""}
        <table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #cbd5e1">${common.map(([k,v]) =>
          `<tr><th align="left" style="background:#f1f5f9;border:1px solid #cbd5e1">${esc(k)}</th><td style="border:1px solid #cbd5e1">${esc(v)}</td></tr>`).join("")}</table>
        <p style="font-size:12px;color:#64748b">Automatically issued by CLEAR after the recorded transaction. Do not reply with credentials or payment details. This document does not substitute for an external bank or cashier receipt.</p>
        ${emailPreferenceUrl(n.organizationId, recipientEmail) ?
          `<p style="font-size:12px;color:#64748b">Optional emails: <a href="${esc(emailPreferenceUrl(n.organizationId, recipientEmail))}">Manage transaction email preferences</a>. Your receipt remains available in CLEAR even if you turn off emails.</p>` : ""}
        </body></html>`,
      status: "Pending", attempts: 0,
    })),
    skipDuplicates: true,
  });
  return { queued: eligible.length };
}

// The OR is the base receipt number; split package allocations are summarized
// under ONE digital receipt instead of issuing multiple contradictory amounts.
export async function enqueuePaymentReceipt(tx: Tx, args: {
  organizationId: string; orNumber: string; officerName: string; officerEmail?: string | null;
  source?: "COLLECTION" | "APPROVED_REMITTANCE" | "HISTORICAL_ARREAR";
}) {
  const orNumber = args.orNumber.trim().toUpperCase();
  const rows = await tx.collection.findMany({ where: { organizationId: args.organizationId,
    OR: [{ orNumber }, { orNumber: { startsWith: `${orNumber}-P` } }],
  }, orderBy: { orNumber: "asc" } });
  if (!rows.length || !rows.some(r => r.orNumber === orNumber)) throw new Error("Posted OR cannot be found for digital receipt.");
  if (rows.some(r => !active(r.status) || !active(r.paymentType))) {
    throw new Error("Voided receipt cannot generate a digital receipt.");
  }
  if (new Set(rows.map(r => r.studentId)).size !== 1) throw new Error("OR rows reference different students.");
  const studentId = rows[0].studentId;
  const student = studentId ? await tx.student.findFirst({
    where: { organizationId: args.organizationId, id: studentId }, select: { email: true, fullName: true },
  }) : null;
  const totalCents = rows.reduce((sum,r) => sum + moneyCentavos(r.amountPaid), 0);
  return enqueueAccountingNotice(tx, {
    organizationId: args.organizationId, eventKey: `payment:${orNumber}`,
    documentType: "Official Payment Receipt", referenceNo: orNumber,
    academicYear: rows[0].academicYear, term: rows[0].term,
    amount: totalCents/100, officerName: args.officerName, officerEmail: args.officerEmail,
    participantName: student?.fullName || rows[0].studentName,
    participantEmail: student?.email, participantRole: "Student",
    details: [
      ["Payment source", args.source || "COLLECTION"],
      ["Payment date", manilaDateInput(rows[0].date)],
      ["Payment breakdown", rows.map(r => `${r.category} / ${r.itemDescription}: ${pesos(moneyNumber(r.amountPaid))} → ${r.fundAllocation}`).join(" | ")],
      ["Outstanding on receipt", pesos(rows.reduce((s,r) => s+moneyNumber(r.balanceDue), 0))],
    ].map(([label,value]) => ({label, value})),
  });
}

/** Queue discovery exposes only opaque delivery metadata under a dedicated
 * worker scope. Each message body and tenant record is then reloaded inside
 * its organization context. SMTP remains outside all database transactions.
 *
 * Delivery is at-least-once: a process crash after SMTP accepts a message but
 * before the SENT state commits can cause a duplicate email on recovery.
 */
type DueReceiptCandidate = {
  id: string;
  organizationId: string;
  documentType: string;
  referenceNo: string;
  status: string;
  nextAttemptAt: Date;
  attempts: number;
};

type ReceiptClaim =
  | { kind: "lost" }
  | { kind: "suppressed" }
  | { kind: "cancelled" }
  | {
      kind: "send";
      job: {
        id: string;
        organizationId: string;
        documentType: string;
        referenceNo: string;
        recipientEmail: string;
        subject: string;
        html: string;
        attempts: number;
      };
      leaseUntil: Date;
    };

export async function dispatchDigitalReceipts(options: {
  organizationId?: string;
  eventKey?: string;
  limit?: number;
} = {}) {
  const limit = Math.min(50, Math.max(1, Math.trunc(options.limit || 20)));
  const now = new Date();
  const where = {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.eventKey ? { eventKey: options.eventKey } : {}),
    status: "Pending",
    nextAttemptAt: { lte: now },
    attempts: { lt: 1 },
  };
  const select = {
    id: true,
    organizationId: true,
    documentType: true,
    referenceNo: true,
    status: true,
    nextAttemptAt: true,
    attempts: true,
  } as const;

  // The global cron branch reads queue metadata only, inside the dedicated
  // app.current_worker_scope capability. Inline dispatch for one known tenant
  // uses the ordinary organization context instead.
  const due: DueReceiptCandidate[] = options.organizationId
    ? await withOrganizationContextTransaction(options.organizationId, tx =>
        tx.digitalReceiptDelivery.findMany({
          where,
          select,
          orderBy: { createdAt: "asc" },
          take: limit,
        })
      )
    : await withDigitalReceiptQueueContextTransaction(tx =>
        tx.digitalReceiptDelivery.findMany({
          where,
          select,
          orderBy: { createdAt: "asc" },
          take: limit,
        })
      );

  let sent = 0;
  let failed = 0;
  let suppressed = 0;
  let cancelled = 0;
  let lostClaims = 0;

  for (const candidate of due) {
    const leaseUntil = new Date(Date.now() + 3 * 60 * 1000);
    const claim = await withOrganizationContextTransaction(candidate.organizationId, async (tx): Promise<ReceiptClaim> => {
      const candidateWhere = {
        id: candidate.id,
        organizationId: candidate.organizationId,
        status: "Pending",
        nextAttemptAt: candidate.nextAttemptAt,
        attempts: candidate.attempts,
      };
      // Full content is available only after tenant context is set.
      let current = await tx.digitalReceiptDelivery.findFirst({
        where: candidateWhere,
        select: {
          id: true,
          organizationId: true,
          documentType: true,
          referenceNo: true,
          recipientEmail: true,
          recipientRole: true,
          subject: true,
          html: true,
        },
      });
      if (!current) return { kind: "lost" };

      if (current.documentType === "Official Payment Receipt") {
        // The same base-OR lock is used by receipt resend/retry and void.
        // Re-read after obtaining it: a void may have committed while this
        // worker was waiting for the receipt lock.
        await lockReceiptNumber(tx, candidate.organizationId, current.referenceNo);
        const latest = await tx.digitalReceiptDelivery.findFirst({
          where: candidateWhere,
          select: {
            id: true,
            organizationId: true,
            documentType: true,
            referenceNo: true,
            recipientEmail: true,
            recipientRole: true,
            subject: true,
            html: true,
          },
        });
        if (!latest) return { kind: "lost" };
        current = latest;
      }

      // Conditional state transition is the atomic claim. Competing workers
      // may both discover metadata, but only one can move Pending -> Sending.
      const claimed = await tx.digitalReceiptDelivery.updateMany({
        where: candidateWhere,
        data: {
          status: "Sending",
          attempts: { increment: 1 },
          nextAttemptAt: leaseUntil,
        },
      });
      if (claimed.count !== 1) return { kind: "lost" };

      const attempts = candidate.attempts + 1;
      const claimedWhere = {
        id: current.id,
        organizationId: current.organizationId,
        status: "Sending",
        attempts,
        nextAttemptAt: leaseUntil,
      };

      // Preferences can change after enqueue; check again immediately before
      // the external side effect, but read them under the owning organization.
      const preference = await getTransactionEmailPreference(
        tx,
        current.organizationId,
        current.recipientEmail
      );
      if (!mayDeliverToRole(current.recipientRole, preference)) {
        await tx.digitalReceiptDelivery.updateMany({
          where: claimedWhere,
          data: {
            status: "Suppressed",
            lastError: "Recipient opted out of routine transaction email",
          },
        });
        return { kind: "suppressed" };
      }

      if (current.documentType === "Official Payment Receipt") {
        const receiptLines = await tx.collection.findMany({
          where: {
            organizationId: current.organizationId,
            OR: [
              { orNumber: current.referenceNo },
              { orNumber: { startsWith: `${current.referenceNo}-P` } },
            ],
          },
          select: { status: true, paymentType: true },
        });
        if (!receiptLines.length ||
            receiptLines.some(line => !active(line.status) || !active(line.paymentType))) {
          await tx.digitalReceiptDelivery.updateMany({
            where: claimedWhere,
            data: {
              status: "Cancelled",
              lastError: "Payment receipt voided before email delivery",
            },
          });
          return { kind: "cancelled" };
        }
      }

      return {
        kind: "send",
        job: {
          id: current.id,
          organizationId: current.organizationId,
          documentType: current.documentType,
          referenceNo: current.referenceNo,
          recipientEmail: current.recipientEmail,
          subject: current.subject,
          html: current.html,
          attempts,
        },
        leaseUntil,
      };
    });

    if (claim.kind === "lost") {
      lostClaims++;
      continue;
    }
    if (claim.kind === "suppressed") {
      suppressed++;
      continue;
    }
    if (claim.kind === "cancelled") {
      cancelled++;
      continue;
    }

    // SMTP is intentionally outside the tenant transaction. No database
    // callback that may be retried or rolled back performs external I/O.
    try {
      await sendEmail({
        to: claim.job.recipientEmail,
        subject: claim.job.subject,
        html: claim.job.html,
      });
    } catch (error) {
      failed++;
      await withOrganizationContextTransaction(claim.job.organizationId, async tx => {
        await tx.digitalReceiptDelivery.updateMany({
          where: {
            id: claim.job.id,
            organizationId: claim.job.organizationId,
            status: "Sending",
            attempts: claim.job.attempts,
            nextAttemptAt: claim.leaseUntil,
          },
          data: {
            status: "Failed",
            lastError: String(error instanceof Error ? error.message : error).slice(0, 350),
            nextAttemptAt: new Date(),
          },
        });
      });
      continue;
    }

    const marked = await withOrganizationContextTransaction(claim.job.organizationId, tx =>
      tx.digitalReceiptDelivery.updateMany({
        where: {
          id: claim.job.id,
          organizationId: claim.job.organizationId,
          status: "Sending",
          attempts: claim.job.attempts,
          nextAttemptAt: claim.leaseUntil,
        },
        data: { status: "Sent", sentAt: new Date(), lastError: null },
      })
    );
    if (marked.count === 1) sent++;
    else lostClaims++;
  }

  return { examined: due.length, sent, failed, suppressed, cancelled, lostClaims };
}
export function scheduleDigitalReceiptDispatch(organizationId: string, eventKey: string) {
  // Next.js 16 after() runs after the response. A protected cron retries any
  // unsent rows. It never changes a successful financial transaction.
  try { after(async () => {
    try { await dispatchDigitalReceipts({ organizationId, eventKey, limit: 5 }); }
    catch (err) { console.error("Digital receipt dispatch failed:", err); }
  }); } catch (err) { console.error("Digital receipt deferred; scheduled retry required:", err); }
}
