import { formatManilaDateTime24 } from '@/lib/clear-timezone';
import { manilaDateInput } from '@/lib/clear-timezone';
// /app/api/backup/route.ts

import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { requireOrgAdmin, resolveSessionOrganizationTarget } from '@/lib/permissions';
import { financialTenantContextForOfficer, withFinancialContextTransaction } from '@/lib/financial-transaction';
import { encryptClearBackup, MissingBackupKeyError } from '@/lib/backup-security';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const user = session.user as any;
    const cleanEmail = String(user.email).trim().toLowerCase();

    const { searchParams } = new URL(req.url);
    const requestedOrgId = searchParams.get('orgId');
    const deptParam = searchParams.get('department');
    if (!requestedOrgId && !deptParam && !user.organizationId) {
      return NextResponse.json(
        { success: false, message: 'Missing orgId or department parameter' },
        { status: 400 }
      );
    }

    // Resolve a tenant target only from the signed-in tenant identity. A
    // Global Super Admin resolves an explicit target inside global context.
    const organizationBootstrap = await resolveSessionOrganizationTarget(
      user,
      { organizationId: requestedOrgId, department: deptParam }
    );
    if (!organizationBootstrap) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: the requested organization is outside your authorized scope.' },
        { status: 403 }
      );
    }
    const orgId = organizationBootstrap.id;

    let access: Awaited<ReturnType<typeof requireOrgAdmin>>;
    try {
      access = await requireOrgAdmin(organizationBootstrap.subdomain);
    } catch {
      return NextResponse.json({ success: false, message: 'Forbidden: active organization administrator or verified Global Super Admin access required.' }, { status: 403 });
    }

    // Tenant-owned data and the audit record are read/written using one
    // organization context. Global Super Admin remains a distinct authority.
    const backupData = await withFinancialContextTransaction(async tx => {
      const organization = await tx.organization.findUnique({ where: { id: orgId } });
      if (!organization) throw new Error('Organization not found.');

      const [
        students,
        enrollments,
        collections,
        collectionSetups,
        collectibles,
        funds,
        fundTransfers,
        realignments,
        penalties,
        cashAdvances,
        audits,
        expenseItems,
        onlineRemittances,
        cashierRemittances,
        voidTransactions,
        systemLogs,
        signatories,
        tenantUsers
      ] = await Promise.all([
        tx.student.findMany({ where: { organizationId: orgId } }),
        tx.enrollment.findMany({ where: { organizationId: orgId } }),
        tx.collection.findMany({ where: { organizationId: orgId } }),
        tx.collectionSetup.findMany({ where: { organizationId: orgId } }),
        tx.collectible.findMany({ where: { organizationId: orgId } }),
        tx.fund.findMany({ where: { organizationId: orgId } }),
        tx.fundTransfer.findMany({ where: { organizationId: orgId } }),
        tx.fundRealignment.findMany({ where: { organizationId: orgId } }),
        tx.penalty.findMany({ where: { organizationId: orgId } }),
        tx.cashAdvance.findMany({ where: { organizationId: orgId } }),
        tx.audit.findMany({ where: { organizationId: orgId } }),
        tx.expenseItem.findMany({ where: { organizationId: orgId } }),
        tx.onlineRemittance.findMany({ where: { organizationId: orgId } }),
        tx.cashierRemittance.findMany({ where: { organizationId: orgId } }),
        tx.voidTransaction.findMany({ where: { organizationId: orgId } }),
        tx.systemLog.findMany({ where: { organizationId: orgId } }),
        tx.signatory.findMany({ where: { organizationId: orgId } }),
        tx.tenantUser.findMany({
          where: { organizationId: orgId },
          select: { userId: true, fullName: true, username: true, email: true, role: true, status: true },
        }),
      ]);

      await tx.systemLog.create({
        data: {
          organizationId: orgId,
          user: cleanEmail || 'System Admin',
          action: 'EXPORT_DATABASE_BACKUP',
          details: `Exported full database backup for ${organization.name}`,
        },
      }).catch(() => {});

      return {
        organization,
        students,
        enrollments,
        collections,
        collectionSetups,
        collectibles,
        funds,
        fundTransfers,
        realignments,
        penalties,
        cashAdvances,
        audits,
        expenseItems,
        onlineRemittances,
        cashierRemittances,
        voidTransactions,
        systemLogs,
        signatories,
        tenantUsers,
      };
    }, financialTenantContextForOfficer(orgId, access, 'tab-overview'), {
      timeoutMs: 60_000,
      maxWaitMs: 10_000,
    });

    const {
      organization, students, enrollments, collections, collectionSetups,
      collectibles, funds, fundTransfers, realignments, penalties, cashAdvances,
      audits, expenseItems, onlineRemittances, cashierRemittances, voidTransactions,
      systemLogs, signatories, tenantUsers,
    } = backupData;

    const exportedAtInstant = new Date();
    const backupPayload = {
      version: '1.0',
      exportedAt: exportedAtInstant.toISOString(),
      exportedAtManila: formatManilaDateTime24(exportedAtInstant),
      organization,
      metrics: {
        studentsCount: students.length,
        collectionsCount: collections.length,
        auditsCount: audits.length,
      },
      data: {
        students,
        enrollments,
        collections,
        collectionSetups,
        collectibles,
        funds,
        fundTransfers,
        realignments,
        penalties,
        cashAdvances,
        audits,
        expenseItems,
        onlineRemittances,
        cashierRemittances,
        voidTransactions,
        systemLogs,
        signatories,
        tenantUsers,
      },
    };

    // Never offer a plaintext financial snapshot as a downloadable backup.
    // AES-256-GCM provides confidentiality AND authenticated integrity.
    const encrypted = encryptClearBackup(backupPayload, orgId);
    const dateStr = manilaDateInput();
    const filename = `CLEAR_Backup_${organization.subdomain}_${dateStr}.encrypted.json`;

    return new NextResponse(JSON.stringify(encrypted), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });

  } catch (error: any) {
    console.error('Backup Export Error:', error instanceof MissingBackupKeyError ? 'Missing backup encryption key' : error);
    return NextResponse.json(
      { success: false, message: error instanceof MissingBackupKeyError ? 'Backup encryption key is not configured.' : 'Backup export failed.' },
      { status: error instanceof MissingBackupKeyError ? 503 : 500 }
    );
  }
}