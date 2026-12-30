"use server";
import { moneyCentavos } from "@/lib/money-precision";
import { manilaDateInput } from '@/lib/clear-timezone';

import { requireTabAccess } from "@/lib/permissions";
import { financialTenantContextForOfficer, withFinancialContextTransaction } from "@/lib/financial-transaction";
import { enqueueAccountingNotice, scheduleDigitalReceiptDispatch } from "@/lib/digital-receipts";
import { lockReceiptNumber } from "@/lib/receipt-number";
import { cleanOrNumber, getReceiptLines, receiptStatus } from "./receipt-data";

export async function resendCollectionsReceipt(
  department: string,
  receiptNumber: string,
  recipients: { student: boolean; officer: boolean },
): Promise<{ queued: number; message: string }> {
  const slug = String(department || "").trim().toLowerCase();
  const officer = await requireTabAccess("tab-payment", slug);
  const baseOr = cleanOrNumber(receiptNumber);
  if (!recipients || (recipients.student !== true && recipients.officer !== true)) {
    throw new Error("Select at least one recipient for the receipt email.");
  }
  const organizationId = String(officer.organizationId || "").trim();
  if (!organizationId) throw new Error("Department not found.");
  const tenantContext = financialTenantContextForOfficer(organizationId, officer, "tab-payment");

  // Keep the receipt snapshot, recipient identity, status validation and
  // transactional outbox insert behind one shared lock. A concurrent void
  // must not turn a valid-at-read-time receipt into a resend after reversal.
  const bucket = Math.floor(Date.now() / (5 * 60 * 1000));
  const eventKey = `payment-resend:${baseOr}:${bucket}`;
  const sent = await withFinancialContextTransaction(async tx => {
    await lockReceiptNumber(tx, organizationId, baseOr);
    const rows = await getReceiptLines(organizationId, baseOr, tx);
    if (!rows.length) throw new Error("Receipt not found for this department.");
    if (rows.filter(row => row.orNumber.toUpperCase() === baseOr).length !== 1) {
      throw new Error("Multiple receipt headers share this OR. Reconcile legacy records before resending.");
    }
    if (receiptStatus(rows) !== "Valid") {
      throw new Error("Voided or inconsistent receipts cannot be resent as valid payment receipts.");
    }
    if (new Set(rows.map(row => row.studentId)).size !== 1) {
      throw new Error("Receipt student identity is inconsistent. Contact an administrator.");
    }
    if (new Set(rows.map(row => `${row.academicYear}|${row.term}`)).size !== 1) {
      throw new Error("Receipt academic periods are inconsistent. Contact an administrator.");
    }

    const studentRecordId = rows[0]?.studentId;
    const student = studentRecordId
      ? await tx.student.findFirst({
          where: { id: studentRecordId, organizationId },
          select: { email: true, fullName: true },
        })
      : null;
    const studentEmail = recipients.student ? (student?.email || null) : null;
    const officerEmail = recipients.officer ? String(officer.email || "") : "";
    if (!studentEmail && !officerEmail) {
      throw new Error("There is no registered email address for the selected recipient. Update the student or officer profile first.");
    }

    const already = await tx.digitalReceiptDelivery.findFirst({
      where: { organizationId, eventKey }, select: { id: true },
    });
    if (already) {
      throw new Error("This receipt was already queued for resend recently. Please wait five minutes before requesting another copy.");
    }

    const total = rows.reduce((sum, row) => sum + moneyCentavos(row.amountPaid), 0) / 100;
    const payload = await enqueueAccountingNotice(tx, {
      organizationId,
      eventKey,
      documentType: "Official Payment Receipt",
      referenceNo: baseOr,
      academicYear: rows[0].academicYear,
      term: rows[0].term,
      amount: total,
      officerName: String(rows[0].encodedBy || "CLEAR Officer"),
      officerEmail,
      participantName: student?.fullName || rows[0].studentName,
      participantEmail: studentEmail,
      participantRole: "Student",
      details: [
        { label: "Original receipt date", value: manilaDateInput(rows[0].date) },
        { label: "Receipt copy", value: "Reissued electronic copy of the ORIGINAL posted receipt; not a new payment." },
        { label: "Payment breakdown", value: rows.map(row =>
          `${row.category} / ${row.itemDescription}: PHP ${row.amountPaid.toFixed(2)} → ${row.fundAllocation}`).join(" | ") },
        { label: "Resend requested by", value: String(officer.name || officer.email || "CLEAR Officer") },
      ],
    });
    await tx.systemLog.create({ data: {
      organizationId,
      user: String(officer.name || officer.email || "CLEAR Officer"),
      action: "RESEND_COLLECTIONS_RECEIPT",
      details: `Existing OR ${baseOr}; email copy queued for ${payload.queued} permitted recipient(s); no financial records changed.`,
    } });
    return payload.queued;
  }, tenantContext);

  if (sent > 0) scheduleDigitalReceiptDispatch(organizationId, eventKey);
  return { queued: sent, message: sent > 0
    ? `Queued ${sent} receipt email copy/copies. Delivery may take a moment.`
    : "No emails were queued because the selected recipients have opted out or have no eligible address. The receipt is still available for printing." };
}

export async function retryFailedCollectionsReceipt(
  department: string,
  receiptNumber: string,
): Promise<{ queued: boolean; message: string }> {
  const slug = String(department || "").trim().toLowerCase();
  const officer = await requireTabAccess("tab-payment", slug);
  const baseOr = cleanOrNumber(receiptNumber);
  const organizationId = String(officer.organizationId || "").trim();
  if (!organizationId) throw new Error("Department not found.");
  const tenantContext = financialTenantContextForOfficer(organizationId, officer, "tab-payment");

  // The validity check and delivery reset must share the receipt lock and
  // transaction. A separate preflight allowed a concurrent void to complete
  // before this action requeued a failed email for an already-voided receipt.
  const retried = await withFinancialContextTransaction(async tx => {
    await lockReceiptNumber(tx, organizationId, baseOr);
    const rows = await getReceiptLines(organizationId, baseOr, tx);
    if (!rows.length || receiptStatus(rows) !== "Valid" ||
        rows.filter(row => row.orNumber.toUpperCase() === baseOr).length !== 1) {
      throw new Error("Only a valid, consistent posted receipt can have its email retried.");
    }
    if (new Set(rows.map(row => row.studentId)).size !== 1 ||
        new Set(rows.map(row => `${row.academicYear}|${row.term}`)).size !== 1) {
      throw new Error("Receipt identity or academic-period data is inconsistent. Contact an administrator.");
    }

    const retryAt = new Date();
    const candidates = await tx.digitalReceiptDelivery.findMany({
      where: {
        organizationId,
        referenceNo: baseOr,
        documentType: "Official Payment Receipt",
        attempts: { gt: 0 },
        OR: [
          { status: { in: ["Failed", "Pending"] } },
          { status: "Sending", nextAttemptAt: { lte: retryAt } },
        ],
      },
      select: { id: true, eventKey: true, status: true, attempts: true, nextAttemptAt: true },
      orderBy: { createdAt: "desc" },
    });
    const changed: typeof candidates = [];
    for (const item of candidates) {
      const update = await tx.digitalReceiptDelivery.updateMany({
        where: { id: item.id, organizationId,
          status: item.status, attempts: item.attempts, nextAttemptAt: item.nextAttemptAt },
        data: { status: "Pending", attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (update.count === 1) changed.push(item);
    }
    if (!changed.length) return [];
    await tx.systemLog.create({ data: {
      organizationId,
      user: String(officer.name || officer.email || "CLEAR Officer"),
      action: "RETRY_FAILED_COLLECTIONS_RECEIPT",
      details: `Manual retry requested for existing OR ${baseOr}; ${changed.length} delivery record(s) requeued; no financial records changed.`,
    } });
    return changed;
  }, tenantContext);

  if (!retried.length) return { queued: false, message: "No previously attempted failed email deliveries are eligible for retry. Refresh Receipt History." };
  for (const eventKey of [...new Set(retried.map(item => item.eventKey))]) {
    scheduleDigitalReceiptDispatch(organizationId, eventKey);
  }
  return { queued: true, message: `Manually queued ${retried.length} failed receipt email delivery/deliveries. The original receipt and payment were not changed.` };
}
