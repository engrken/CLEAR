-- Rehearsal only. NOT a Prisma migration: do not apply to Production.
-- Restricts each organization-keyed table to the transaction's organization.
-- A custom setting can be set by anyone able to run SQL, so this guards against
-- missing query filters, not against SQL injection or a stolen credential.
-- Generated from prisma/schema.prisma.
BEGIN;
ALTER TABLE "Signatory" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Signatory"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Student" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Student"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Enrollment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Enrollment"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Fund" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Fund"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "PaymentRequest" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "PaymentRequest"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Collection" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Collection"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "CollectionSetup" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "CollectionSetup"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Penalty" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Penalty"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "CashAdvance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "CashAdvance"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Audit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Audit"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "ExpenseItem" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "ExpenseItem"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "Collectible" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "Collectible"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "OnlineRemittance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "OnlineRemittance"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "FundTransfer" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "FundTransfer"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "SystemLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "SystemLog"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "TenantUser" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "TenantUser"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "VoidTransaction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "VoidTransaction"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "FundRealignment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "FundRealignment"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "CashierRemittance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "CashierRemittance"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "OfficerPagePresence" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "OfficerPagePresence"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "MobileSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "MobileSession"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "AcademicPeriodConfig" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "AcademicPeriodConfig"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "AcademicPeriodTransition" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "AcademicPeriodTransition"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "ArrearPaymentLink" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "ArrearPaymentLink"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "PenaltySettlementEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "PenaltySettlementEvent"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "DigitalReceiptDelivery" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "DigitalReceiptDelivery"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
ALTER TABLE "TransactionEmailPreference" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "TransactionEmailPreference"
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
COMMIT;
