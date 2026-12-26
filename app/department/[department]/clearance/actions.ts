"use server";

import { withOrganizationContextTransaction } from "@/lib/tenant-context";
import { requireTabAccess } from "@/lib/permissions";
import { loadPenaltyClearanceHistory } from "@/lib/penalty-clearance-history";

/** Read-only, authorized lookup for the selected student's penalty settlement history. */
export async function getClearancePenaltySettlementHistory(
  department: string,
  studentId: string,
) {
  const slug = decodeURIComponent(String(department || "")).trim().toLowerCase();
  const schoolId = String(studentId || "").trim();
  if (!slug || !schoolId || schoolId.length > 120) {
    throw new Error("A valid department and student ID are required.");
  }

  const officer = await requireTabAccess("tab-clearance", slug);
  const organizationId = String(officer.organizationId || "").trim();
  if (!organizationId) throw new Error("Department not found.");

  return withOrganizationContextTransaction(organizationId, async tx => {
    const student = await tx.student.findFirst({
      where: {
        organizationId,
        studentId: { equals: schoolId, mode: "insensitive" },
      },
      select: { id: true, studentId: true },
    });
    if (!student) throw new Error("Student was not found in this department.");
    return loadPenaltyClearanceHistory(organizationId, student.id, student.studentId, tx);
  });
}
