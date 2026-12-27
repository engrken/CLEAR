"use server";
import { moneyCentavos } from "@/lib/money-precision";
import { manilaDateInput } from '@/lib/clear-timezone';

import { requireTabAccess } from "@/lib/permissions";
import { financialTenantContextForOfficer, withFinancialContextTransaction } from "@/lib/financial-transaction";
import { enqueueAccountingNotice, scheduleDigitalReceiptDispatch } from "@/lib/digital-receipts";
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
  const { rows, student } = await withFinancialContextTransaction(async tx => {
    const rows = await getReceiptLines(organizationId, baseOr, tx);
    const studentRecordId = rows[0]?.studentId;
    const student = studentRecordId
      ? await tx.student.findFirst({
          where: { id: studentRecordId, organizationId },
          select: { email: true, fullName: true }
        })
      : null;
    return { rows, student };
  }, tenantContext);
  if (!rows.length) throw new Error("Receipt not found for this department.");
  if (rows.filter((r) => r.orNumber.toUpperCase() === baseOr).length !== 1) {
    throw new Error("Multiple receipt headers share this OR. Reconcile legacy records before resending.");
  }
  if (receiptStatus(rows) !== "Valid") {
    throw new Error("Voided or inconsistent receipts cannot be resent as valid payment receipts.");
  }
  if (new Set(rows.map((r) => r.studentId)).size !== 1) {
    throw new Error("Receipt student identity is inconsistent. Contact an administrator.");
  }
  if (new Set(rows.map((r) => `${r.academicYear}|${r.term}`)).size !== 1) {
    throw new Error("Receipt academic periods are inconsistent. Contact an administrator.");
  }
  const studentEmail = recipients.student ? (student?.email || null) : null;
  const officerEmail = recipients.officer ? String(officer.email || "") : "";
  if (!studentEmail && !officerEmail) {
    throw new Error("There is no registered email address for the selected recipient. Update the student or officer profile first.");
  }

  // One resend per receipt per 5-minute window; never regenerate the OR itself.
  // The unique outbox constraint also handles simultaneous requests.
  const bucket = Math.floor(Date.now() / (5 * 60 * 1000));
  const eventKey = `payment-resend:${baseOr}:${bucket}`;
  const sent = await withFinancialContextTransaction(async (tx) => {
    const already = await tx.digitalReceiptDelivery.findFirst({
      where: { organizationId: organizationId, eventKey }, select: { id: true },
    });
    if (already) throw new Error("This receipt was already queued for resend recently. Please wait five minutes before requesting another copy.");
    // Recheck immediately before enqueue, in case the OR changed during processing.
    const lines = await tx.collection.findMany({ where: {
      organizationId: organizationId,
      OR: [{ orNumber: baseOr }, { orNumber: { startsWith: `${baseOr}-P` } }],
    }, select: { orNumber: true, status: true, paymentType: true } });
    const exact = lines.filter((line) => line.orNumber.toUpperCase() === baseOr ||
      new RegExp(`^${baseOr}-P\\d+$`, "i").test(line.orNumber));
    if (exact.filter(r => r.orNumber.toUpperCase() === baseOr).length !== 1 || receiptStatus(exact) !== "Valid") {
      throw new Error("The receipt status changed. Refresh Receipt History.");
    }
    const total = rows.reduce((sum, row) => sum + moneyCentavos(row.amountPaid), 0) / 100;
    const payload = await enqueueAccountingNotice(tx, {
      organizationId: organizationId,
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
      organizationId: organizationId,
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


/** Explicitly retry failed delivery records without creating a new receipt or
 * changing financial records. Tenant, permission, and status are rechecked
 * atomically; every operator action is recorded in the system log. */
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
  const rows = await withFinancialContextTransaction(
    tx => getReceiptLines(organizationId, baseOr, tx),
    tenantContext
  );
  if (!rows.length || receiptStatus(rows) !== "Valid" ||
      rows.filter(r => r.orNumber.toUpperCase() === baseOr).length !== 1) {
    throw new Error("Only a valid, consistent posted receipt can have its email retried.");
  }
  const retried = await withFinancialContextTransaction(async tx => {
    const candidates = await tx.digitalReceiptDelivery.findMany({
      where: { organizationId: organizationId, referenceNo: baseOr,
        documentType: "Official Payment Receipt",
        status: { in: ["Failed", "Pending", "Sending"] }, attempts: { gt: 0 } },
      select: { id: true, eventKey: true, status: true, attempts: true },
      orderBy: { createdAt: "desc" },
    });
    const changed: typeof candidates = [];
    for (const item of candidates) {
      const update = await tx.digitalReceiptDelivery.updateMany({
        where: { id: item.id, organizationId: organizationId,
          status: item.status, attempts: item.attempts },
        data: { status: "Pending", attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (update.count === 1) changed.push(item);
    }
    if (!changed.length) return [];
    await tx.systemLog.create({ data: {
      organizationId: organizationId,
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
