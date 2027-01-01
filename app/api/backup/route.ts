import { formatManilaDateTime24 } from '@/lib/clear-timezone';
import { manilaDateInput } from '@/lib/clear-timezone';
// /app/api/backup/route.ts

import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { requireOrgAdmin } from '@/lib/permissions';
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
    let orgId = searchParams.get('orgId');
    const deptParam = searchParams.get('department');

    // Allow lookup by department subdomain (e.g., /api/backup?department=coe)
    if (!orgId && deptParam) {
      const orgBySubdomain = await prisma.organization.findFirst({
        where: { subdomain: { equals: deptParam.trim().toLowerCase(), mode: 'insensitive' } },
        select: { id: true },
      });
      orgId = orgBySubdomain?.id || null;
    }

    // Fallback to the logged-in user's organizationId if neither parameter is passed
    if (!orgId && user.organizationId) {
      orgId = String(user.organizationId);
    }

    if (!orgId) {
      return NextResponse.json(
        { success: false, message: 'Missing orgId or department parameter' },
        { status: 400 }
      );
    }

    // Organization lookup is a narrow registry bootstrap used only to resolve
    // the target slug. The actual tenant export is reauthorized and read in context.
    const organizationBootstrap = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, subdomain: true },
    });
    if (!organizationBootstrap) {
      return NextResponse.json({ success: false, message: 'Organization not found' }, { status: 404 });
    }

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

      // Backup export is a privileged data-exfiltration operation. Do not
      // return the encrypted snapshot unless its audit event commits with it.
      await tx.systemLog.create({
        data: {
          organizationId: orgId,
          user: cleanEmail,
          action: 'EXPORT_DATABASE_BACKUP',
          details: `Exported full database backup for ${organization.name}`,
        },
      });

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