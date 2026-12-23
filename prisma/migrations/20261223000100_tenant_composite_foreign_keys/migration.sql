-- CLEAR tenant relationship integrity: prevent cross-organization foreign-key links.
-- Fail closed before schema changes; no tenant data is rewritten.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Enrollment" e JOIN "Student" s ON s.id=e."studentId" WHERE e."organizationId" <> s."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: Enrollment student'; END IF;
  IF EXISTS (SELECT 1 FROM "Collection" c JOIN "Student" s ON s.id=c."studentId" WHERE c."studentId" IS NOT NULL AND c."organizationId" <> s."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: Collection student'; END IF;
  IF EXISTS (SELECT 1 FROM "ExpenseItem" e JOIN "Audit" a ON a."auditId"=e."auditId" WHERE e."organizationId" <> a."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: ExpenseItem audit'; END IF;
  IF EXISTS (SELECT 1 FROM "MobileSession" m JOIN "TenantUser" u ON u.id=m."tenantUserId" WHERE m."organizationId" <> u."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: MobileSession tenant user'; END IF;
  IF EXISTS (SELECT 1 FROM "OfficerPagePresence" p JOIN "TenantUser" u ON u.id=p."tenantUserId" WHERE p."organizationId" <> u."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: OfficerPagePresence tenant user'; END IF;
  IF EXISTS (SELECT 1 FROM "ArrearPaymentLink" l JOIN "Collection" c ON c.id=l."receiptId" WHERE l."organizationId" <> c."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: ArrearPaymentLink receipt'; END IF;
  IF EXISTS (SELECT 1 FROM "PenaltySettlementEvent" e JOIN "Penalty" p ON p.id=e."penaltyRecordId" WHERE e."organizationId" <> p."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: PenaltySettlementEvent penalty'; END IF;
  IF EXISTS (SELECT 1 FROM "PenaltySettlementEvent" e JOIN "Collection" c ON c.id=e."receiptId" WHERE e."receiptId" IS NOT NULL AND e."organizationId" <> c."organizationId") THEN RAISE EXCEPTION 'CLEAR tenant integrity preflight failed: PenaltySettlementEvent receipt'; END IF;
END $$;

CREATE UNIQUE INDEX "Student_organizationId_id_key" ON "Student"("organizationId", "id");
CREATE UNIQUE INDEX "Collection_organizationId_id_key" ON "Collection"("organizationId", "id");
CREATE UNIQUE INDEX "Audit_organizationId_auditId_key" ON "Audit"("organizationId", "auditId");
CREATE UNIQUE INDEX "Penalty_organizationId_id_key" ON "Penalty"("organizationId", "id");
CREATE UNIQUE INDEX "TenantUser_organizationId_id_key" ON "TenantUser"("organizationId", "id");

CREATE INDEX "Enrollment_organizationId_studentId_idx" ON "Enrollment"("organizationId", "studentId");
CREATE INDEX "Collection_organizationId_studentId_idx" ON "Collection"("organizationId", "studentId");
CREATE INDEX "ExpenseItem_organizationId_auditId_idx" ON "ExpenseItem"("organizationId", "auditId");
CREATE INDEX "MobileSession_organizationId_tenantUserId_idx" ON "MobileSession"("organizationId", "tenantUserId");
CREATE INDEX "OfficerPagePresence_organizationId_tenantUserId_idx" ON "OfficerPagePresence"("organizationId", "tenantUserId");
CREATE INDEX "ArrearPaymentLink_organizationId_receiptId_idx" ON "ArrearPaymentLink"("organizationId", "receiptId");

ALTER TABLE "Enrollment" DROP CONSTRAINT "Enrollment_studentId_fkey";
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "Student"("organizationId", id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "Collection" DROP CONSTRAINT "Collection_studentId_fkey";
ALTER TABLE "Collection" ADD CONSTRAINT "Collection_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "Student"("organizationId", id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "ExpenseItem" DROP CONSTRAINT "ExpenseItem_auditId_fkey";
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_organizationId_auditId_fkey" FOREIGN KEY ("organizationId", "auditId") REFERENCES "Audit"("organizationId", "auditId") ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "MobileSession" DROP CONSTRAINT "MobileSession_tenantUserId_fkey";
ALTER TABLE "MobileSession" ADD CONSTRAINT "MobileSession_organizationId_tenantUserId_fkey" FOREIGN KEY ("organizationId", "tenantUserId") REFERENCES "TenantUser"("organizationId", id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "OfficerPagePresence" DROP CONSTRAINT "OfficerPagePresence_tenantUserId_fkey";
ALTER TABLE "OfficerPagePresence" ADD CONSTRAINT "OfficerPagePresence_organizationId_tenantUserId_fkey" FOREIGN KEY ("organizationId", "tenantUserId") REFERENCES "TenantUser"("organizationId", id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "ArrearPaymentLink" DROP CONSTRAINT "ArrearPaymentLink_receiptId_fkey";
ALTER TABLE "ArrearPaymentLink" ADD CONSTRAINT "ArrearPaymentLink_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "Collection"("organizationId", id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE "PenaltySettlementEvent" DROP CONSTRAINT "PenaltySettlementEvent_penaltyRecordId_fkey";
ALTER TABLE "PenaltySettlementEvent" ADD CONSTRAINT "PenaltySettlementEvent_organizationId_penaltyRecordId_fkey" FOREIGN KEY ("organizationId", "penaltyRecordId") REFERENCES "Penalty"("organizationId", id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE "PenaltySettlementEvent" DROP CONSTRAINT "PenaltySettlementEvent_receiptId_fkey";
ALTER TABLE "PenaltySettlementEvent" ADD CONSTRAINT "PenaltySettlementEvent_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "Collection"("organizationId", id) ON UPDATE CASCADE ON DELETE RESTRICT;

COMMIT;
