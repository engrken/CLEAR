"use server";
import { withFinancialContextTransaction } from "@/lib/financial-transaction";
import { verifyEmailPreferenceLink } from "@/lib/transaction-email-preferences";
import { redirect } from "next/navigation";

export async function saveEmailLinkPreferences(formData: FormData) {
  const token = String(formData.get("token") || "");
  const recipient = verifyEmailPreferenceLink(token);
  if (!recipient) throw new Error("This preferences link has expired. Please use a recent email.");
  await withFinancialContextTransaction(tx => tx.transactionEmailPreference.upsert({
    where: { organizationId_email: { organizationId: recipient.org, email: recipient.email } },
    create: {
      organizationId: recipient.org, email: recipient.email,
      receiveParticipantEmails: formData.get("participant") === "on",
      receiveOfficerCopies: formData.get("officer") === "on",
    },
    update: {
      receiveParticipantEmails: formData.get("participant") === "on",
      receiveOfficerCopies: formData.get("officer") === "on",
    },
  }), { organizationId: recipient.org, authority: { kind: "public" } });
  redirect(`/email/preferences?token=${encodeURIComponent(token)}&saved=1`);
}
