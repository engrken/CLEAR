"use server";

import { revalidatePath } from "next/cache";
import { requireTenantMember } from "@/lib/permissions";
import { financialTenantContextForMember, withFinancialContextTransaction } from "@/lib/financial-transaction";
import { normalizePreferenceEmail } from "@/lib/transaction-email-preferences";

export async function saveMyEmailPreferences(department: string, formData: FormData) {
  const dep = String(department).trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(dep)) throw new Error("Invalid organization.");
  const member = await requireTenantMember(dep);
  const organizationId = String(member.organizationId || "").trim();
  const email = normalizePreferenceEmail(member.email);
  if (!organizationId || !email) throw new Error("An active officer account is required.");
  await withFinancialContextTransaction(tx => tx.transactionEmailPreference.upsert({
    where: { organizationId_email: { organizationId, email } },
    create: {
      organizationId, email,
      receiveParticipantEmails: formData.get("participant") === "on",
      receiveOfficerCopies: formData.get("officer") === "on",
    },
    update: {
      receiveParticipantEmails: formData.get("participant") === "on",
      receiveOfficerCopies: formData.get("officer") === "on",
    },
  }), financialTenantContextForMember(organizationId, member));
  revalidatePath(`/department/${dep}/email-preferences`);
}
