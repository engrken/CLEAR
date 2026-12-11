/** Server-only transaction guard for financial writes by academic period. */
import type { Prisma } from "@prisma/client";
import { configurationForYear, isValidPeriod, type CalendarByYear } from "./academic-periods";

export async function assertAcademicPeriod(
  db: Pick<Prisma.TransactionClient, "academicPeriodConfig" | "academicPeriodTransition">,
  organizationId: string,
  ay: string,
  term: string,
): Promise<void> {
  const rows = await db.academicPeriodConfig.findMany({
    where: { organizationId }, select: { academicYear: true, mode: true, includeSummer: true },
  });
  const calendars: CalendarByYear = Object.fromEntries(rows.map(x => [x.academicYear, {
    mode: x.mode as "Semester" | "Trimester" | "FullYear", includeSummer: x.includeSummer,
  }]));
  const closed = await db.academicPeriodTransition.findFirst({
    where: { organizationId, sourceAY: ay, sourceTerm: term, status: "Closed" },
    select: { destinationAY: true, destinationTerm: true },
  });
  if (closed) throw new Error(
    `Accounting period ${term} (${ay}) is closed. New transactions belong to ${closed.destinationTerm} (${closed.destinationAY}).`
  );
  if (!isValidPeriod(ay, term, configurationForYear(ay, calendars))) {
    throw new Error(`Academic period ${term} (${ay}) is not enabled for this organization. Update System Setup or select a valid period.`);
  }
}


/**
 * Normal cashier and public payment writes are permitted only for the active
 * period or the specifically activated prior period that remains open for
 * collections. This prevents a modified request from posting into arbitrary
 * unclosed historical terms.
 */
export async function assertOpenCollectionPeriod(
  db: Pick<Prisma.TransactionClient, "academicPeriodConfig" | "academicPeriodTransition" | "organization">,
  organizationId: string,
  ay: string,
  term: string,
): Promise<void> {
  await assertAcademicPeriod(db, organizationId, ay, term);
  const [organization, transition] = await Promise.all([
    db.organization.findUnique({
      where: { id: organizationId },
      select: { activeAy: true, activeTerm: true },
    }),
    db.academicPeriodTransition.findUnique({
      where: { organizationId_sourceAY_sourceTerm: {
        organizationId, sourceAY: ay, sourceTerm: term,
      } },
      select: { status: true, destinationAY: true, destinationTerm: true },
    }),
  ]);
  if (!organization) throw new Error("Organization not found.");
  if (organization.activeAy === ay && organization.activeTerm === term) return;
  const explicitlyOpenPrevious =
    ["OpenForCollections", "Reopened"].includes(String(transition?.status || "")) &&
    transition?.destinationAY === organization.activeAy &&
    transition?.destinationTerm === organization.activeTerm;
  if (!explicitlyOpenPrevious) {
    throw new Error(
      `Regular collections are not available for ${term} (${ay}). Select the active term or the previous term explicitly left open for collections.`
    );
  }
}
