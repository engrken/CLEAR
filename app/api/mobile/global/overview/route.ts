// Read-only global overview. Admin identity and bearer session remain locked through all reads.
import { handler, preflight } from '@/lib/mobile/http';
import { withGlobalMobileAdminReadContext } from '@/lib/mobile/global-tenant';

export const GET = handler(async (req: Request) =>
  withGlobalMobileAdminReadContext(req, async (_identity, tx) => {
    const [orgs, adminCounts, officerRoles] = await Promise.all([
      tx.organization.findMany({
        select: {
          id: true, subdomain: true, name: true, type: true, status: true, activeAy: true, activeTerm: true,
          _count: { select: { students: true, tenantUsers: true } },
        },
        orderBy: [{ name: 'asc' }],
      }),
      tx.globalSuperAdmin.groupBy({ by: ['status'], _count: { _all: true } }),
      tx.tenantUser.groupBy({
        by: ['organizationId', 'role'],
        where: { status: 'Active' },
        _count: { _all: true },
      }),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      organizations: orgs.map(({ _count, id, ...org }) => ({
        ...org,
        studentsCount: _count.students,
        officersCount: _count.tenantUsers,
        // Role names are labels from TenantUser, not system-wide privileges.
        activeRoles: officerRoles
          .filter((r) => r.organizationId === id)
          .map((r) => ({ role: r.role, count: r._count._all }))
          .sort((a, b) => a.role.localeCompare(b.role)),
      })),
      globalAdmins: {
        active: adminCounts.find((g) => g.status === 'Active')?._count._all ?? 0,
        pending: adminCounts.find((g) => g.status === 'Pending')?._count._all ?? 0,
      },
    };
  })
);
export const OPTIONS = preflight;
