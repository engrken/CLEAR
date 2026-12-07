"use server";

import { prisma } from "@/lib/prisma";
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

  await requireTabAccess("tab-clearance", slug);
  const organization = await prisma.organization.findUnique({
    where: { subdomain: slug },
    select: { id: true },
  });
  if (!organization) throw new Error("Department not found.");

  const student = await prisma.student.findFirst({
    where: {
      organizationId: organization.id,
      studentId: { equals: schoolId, mode: "insensitive" },
    },
    select: { id: true, studentId: true },
  });
  if (!student) throw new Error("Student was not found in this department.");

  return loadPenaltyClearanceHistory(organization.id, student.id, student.studentId);
}
