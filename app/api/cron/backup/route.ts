import { formatManilaDateTime24 } from '@/lib/clear-timezone';
// /app/api/cron/backup/route.ts

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withOrganizationContextTransaction } from '@/lib/tenant-context';
import { put } from '@vercel/blob';
import crypto, { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  // Compare the exact bearer header in constant time when lengths match.
  // The secret is a worker trigger credential, not a database/RLS principal.
  const secret = process.env.CRON_SECRET || '';
  const provided = Buffer.from(req.headers.get('authorization') || '', 'utf8');
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  if (!secret || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ success: false, message: 'Unauthorized cron request.' }, { status: 401 });
  }

  try {
    // Encrypt before uploading: Vercel Blob with public access is NOT a private backup vault.
    // Provide a stable 32-byte key in BACKUP_ENCRYPTION_KEY (64 hex digits or base64).
    const rawKey = process.env.BACKUP_ENCRYPTION_KEY || '';
    const key = /^[a-f\d]{64}$/i.test(rawKey)
      ? Buffer.from(rawKey, 'hex')
      : Buffer.from(rawKey, 'base64');
    if (key.length !== 32) {
      return NextResponse.json({ success: false, message: 'BACKUP_ENCRYPTION_KEY must be configured (32 bytes).' }, { status: 503 });
    }
    const organizations = await prisma.organization.findMany({ select: { id: true, subdomain: true } });
    const results = [];

    for (const org of organizations) {
      const orgId = org.id;

      // The cron secret authorizes only tenant enumeration. All tenant-owned
      // backup rows are read through a transaction-local organization context.
      const snapshot = await withOrganizationContextTransaction(orgId, async tx => {
        const organization = await tx.organization.findUnique({ where: { id: orgId } });
        if (!organization) return null;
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
      }, { timeoutMs: 60_000, maxWaitMs: 10_000 });
      if (!snapshot) continue;
      const {
        organization, students, enrollments, collections, collectionSetups,
        collectibles, funds, fundTransfers, realignments, penalties, cashAdvances,
        audits, expenseItems, onlineRemittances, cashierRemittances,
        voidTransactions, systemLogs, signatories, tenantUsers
      } = snapshot;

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

      const dateStr = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `backups/${org.subdomain}_backup_${dateStr}.encrypted.json`;
      const plaintext = Buffer.from(JSON.stringify(backupPayload), 'utf8');
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(orgId, 'utf8'));
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const envelope = {
        format: 'CLEAR_ENCRYPTED_BACKUP_V1',
        organizationId: orgId,
        algorithm: 'aes-256-gcm',
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
      };

      const blob = await put(filename, JSON.stringify(envelope), {
        access: 'public', // Public URL contains only authenticated ciphertext.
        contentType: 'application/json',
        addRandomSuffix: true,
      });

      await withOrganizationContextTransaction(orgId, tx => tx.systemLog.create({
        data: {
          organizationId: orgId,
          user: 'System Cron',
          action: 'AUTOMATED_DAILY_BACKUP',
          details: `Encrypted snapshot saved: ${filename}. Blob pathname: ${new URL(blob.url).pathname}`,
        },
      }));
      // Do not publish backup URLs in the cron response or plain-text system logs.
      results.push({ department: org.subdomain, encrypted: true });
    }

    return NextResponse.json({
      success: true,
      message: `Successfully generated daily backups for ${organizations.length} organizations.`,
      results,
    });

  } catch (error: any) {
    console.error('Automated Cron Backup Error:', error);
    return NextResponse.json({ success: false, message: 'Encrypted backup failed; review server logs.' }, { status: 500 });
  }
}