export const POSTURE_SQL = Object.freeze({
  identity: `
    SELECT
      current_database() AS database_name,
      current_user AS runtime_role,
      session_user AS login_role,
      current_schema() AS active_schema,
      current_setting('transaction_read_only') AS transaction_read_only
  `,
  runtimeRole: `
    SELECT
      rolname,
      rolsuper AS is_superuser,
      rolbypassrls AS bypasses_rls,
      rolcreaterole AS can_create_roles,
      rolcreatedb AS can_create_databases,
      rolinherit AS inherits_roles,
      rolcanlogin AS can_login,
      rolreplication AS can_replicate,
      rolconnlimit AS connection_limit
    FROM pg_roles
    WHERE rolname = current_user
  `,
  memberships: `
    SELECT
      granted.rolname AS granted_role,
      member.rolname AS member_role,
      membership.admin_option
    FROM pg_auth_members AS membership
    JOIN pg_roles AS granted ON granted.oid = membership.roleid
    JOIN pg_roles AS member ON member.oid = membership.member
    WHERE member.rolname = current_user
    ORDER BY granted.rolname
  `,
  effectiveMemberships: `
    SELECT
      candidate_role.rolname AS effective_role,
      pg_has_role(current_user, candidate_role.oid, 'MEMBER') AS is_member,
      pg_has_role(current_user, candidate_role.oid, 'USAGE') AS privileges_inherited
    FROM pg_roles AS candidate_role
    WHERE candidate_role.rolname <> current_user
      AND pg_has_role(current_user, candidate_role.oid, 'MEMBER')
    ORDER BY candidate_role.rolname
  `,
  schemas: `
    SELECT
      namespace.nspname AS schema_name,
      pg_get_userbyid(namespace.nspowner) AS owner_role,
      has_schema_privilege(current_user, namespace.oid, 'USAGE') AS can_use,
      has_schema_privilege(current_user, namespace.oid, 'CREATE') AS can_create
    FROM pg_namespace AS namespace
    WHERE namespace.nspname NOT LIKE 'pg_%'
      AND namespace.nspname <> 'information_schema'
    ORDER BY namespace.nspname
  `,
  databasePrivileges: `
    SELECT
      db.datname AS database_name,
      pg_get_userbyid(db.datdba) AS owner_role,
      has_database_privilege(current_user, db.oid, 'CONNECT') AS can_connect,
      has_database_privilege(current_user, db.oid, 'CREATE') AS can_create,
      has_database_privilege(current_user, db.oid, 'TEMP') AS can_create_temp
    FROM pg_database AS db
    WHERE db.datname = current_database()
  `,
  routines: `
    SELECT
      namespace.nspname AS schema_name,
      routine.proname AS routine_name,
      routine.prokind AS routine_kind,
      pg_get_userbyid(routine.proowner) AS owner_role,
      routine.prosecdef AS security_definer,
      routine.proconfig AS routine_settings,
      pg_get_function_identity_arguments(routine.oid) AS identity_arguments,
      has_function_privilege(current_user, routine.oid, 'EXECUTE') AS can_execute
    FROM pg_proc AS routine
    JOIN pg_namespace AS namespace ON namespace.oid = routine.pronamespace
    WHERE namespace.nspname NOT LIKE 'pg_%'
      AND namespace.nspname <> 'information_schema'
    ORDER BY namespace.nspname, routine.proname, identity_arguments
  `,
  defaultPrivileges: `
    SELECT
      namespace.nspname AS schema_name,
      owner_role.rolname AS owner_role,
      defaults.defaclobjtype AS object_type,
      COALESCE(grantee_role.rolname, 'PUBLIC') AS grantee,
      acl_entry.privilege_type,
      acl_entry.is_grantable
    FROM pg_default_acl AS defaults
    JOIN pg_roles AS owner_role ON owner_role.oid = defaults.defaclrole
    LEFT JOIN pg_namespace AS namespace ON namespace.oid = defaults.defaclnamespace
    CROSS JOIN LATERAL aclexplode(
      COALESCE(defaults.defaclacl, acldefault(defaults.defaclobjtype, defaults.defaclrole))
    ) AS expanded
    LEFT JOIN pg_roles AS grantee_role ON grantee_role.oid = expanded.grantee
    CROSS JOIN LATERAL (
      SELECT
        CASE expanded.privilege_type
          WHEN 'r' THEN 'SELECT'
          WHEN 'a' THEN 'INSERT'
          WHEN 'w' THEN 'UPDATE'
          WHEN 'd' THEN 'DELETE'
          WHEN 'D' THEN 'TRUNCATE'
          WHEN 'x' THEN 'REFERENCES'
          WHEN 't' THEN 'TRIGGER'
          WHEN 'U' THEN 'USAGE'
          WHEN 'X' THEN 'EXECUTE'
          WHEN 'C' THEN 'CREATE'
          WHEN 'c' THEN 'CONNECT'
          WHEN 'T' THEN 'TEMPORARY'
          ELSE expanded.privilege_type::text
        END AS privilege_type,
        expanded.is_grantable
    ) AS acl_entry
    ORDER BY schema_name, owner_role.rolname, object_type, grantee, acl_entry.privilege_type
  `,
  tables: `
    SELECT
      namespace.nspname AS schema_name,
      relation.relname AS table_name,
      pg_get_userbyid(relation.relowner) AS owner_role,
      relation.relkind AS relation_kind,
      relation.reloptions AS relation_options,
      relation.relrowsecurity AS rls_enabled,
      relation.relforcerowsecurity AS rls_forced,
      EXISTS (
        SELECT 1 FROM pg_attribute AS attribute
        WHERE attribute.attrelid = relation.oid
          AND attribute.attname = 'schoolId'
          AND attribute.attnum > 0
          AND NOT attribute.attisdropped
      ) AS has_school_id,
      EXISTS (
        SELECT 1 FROM pg_attribute AS attribute
        WHERE attribute.attrelid = relation.oid
          AND attribute.attname = 'organizationId'
          AND attribute.attnum > 0
          AND NOT attribute.attisdropped
      ) AS has_organization_id,
      (
        SELECT count(*)::int
        FROM pg_policies AS policy
        WHERE policy.schemaname = namespace.nspname
          AND policy.tablename = relation.relname
      ) AS policy_count,
      has_table_privilege(current_user, relation.oid, 'SELECT') AS can_select,
      has_table_privilege(current_user, relation.oid, 'INSERT') AS can_insert,
      has_table_privilege(current_user, relation.oid, 'UPDATE') AS can_update,
      has_table_privilege(current_user, relation.oid, 'DELETE') AS can_delete,
      has_table_privilege(current_user, relation.oid, 'TRUNCATE') AS can_truncate,
      has_table_privilege(current_user, relation.oid, 'REFERENCES') AS can_reference,
      has_table_privilege(current_user, relation.oid, 'TRIGGER') AS can_trigger
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relkind IN ('r', 'p', 'v', 'm')
    ORDER BY namespace.nspname, relation.relname
  `,
  policies: `
    SELECT
      schemaname AS schema_name,
      tablename AS table_name,
      policyname AS policy_name,
      permissive,
      roles,
      cmd AS command,
      qual AS using_expression,
      with_check AS check_expression
    FROM pg_policies
    WHERE schemaname = 'public'
    ORDER BY tablename, policyname
  `,
  grants: `
    SELECT
      grantee,
      table_schema AS schema_name,
      table_name,
      privilege_type,
      is_grantable
    FROM information_schema.table_privileges
    WHERE table_schema = 'public'
      AND grantee IN (current_user, 'PUBLIC')
    ORDER BY table_name, grantee, privilege_type
  `,
  sequences: `
    SELECT
      schemaname AS schema_name,
      sequencename AS sequence_name,
      sequenceowner AS owner_role,
      has_sequence_privilege(
        current_user,
        format('%I.%I', schemaname, sequencename),
        'USAGE'
      ) AS can_use,
      has_sequence_privilege(
        current_user,
        format('%I.%I', schemaname, sequencename),
        'SELECT'
      ) AS can_select,
      has_sequence_privilege(
        current_user,
        format('%I.%I', schemaname, sequencename),
        'UPDATE'
      ) AS can_update
    FROM pg_sequences
    WHERE schemaname = 'public'
    ORDER BY sequencename
  `
});

export function summarizeTenantPosture({ tables = [], policies = [], memberships = [], effectiveMemberships = [], grants = [], sequences = [], schemas = [], databasePrivileges = [], routines = [], defaultPrivileges = [] }) {
  const isTable = table => table.relation_kind === undefined || table.relation_kind === "r" || table.relation_kind === "p";
  const directTenantKeyRelations = tables.filter(table =>
    table.has_school_id === true || table.has_organization_id === true
  );
  const directTenantKeyTables = directTenantKeyRelations.filter(isTable);
  const rlsEnabledTables = tables.filter(table => isTable(table) && table.rls_enabled === true);
  const rlsForcedTables = tables.filter(table => isTable(table) && table.rls_forced === true);
  const missingPolicies = directTenantKeyTables.filter(table => Number(table.policy_count ?? 0) === 0);
  const missingRls = directTenantKeyTables.filter(table => table.rls_enabled !== true);

  return {
    publicTableCount: tables.filter(isTable).length,
    publicViewCount: tables.filter(table => table.relation_kind === "v").length,
    publicMaterializedViewCount: tables.filter(table => table.relation_kind === "m").length,
    directTenantKeyRelationCount: directTenantKeyRelations.length,
    directTenantKeyTableCount: directTenantKeyTables.length,
    rlsEnabledTableCount: rlsEnabledTables.length,
    rlsForcedTableCount: rlsForcedTables.length,
    directTenantKeyTablesMissingRls: missingRls.map(table => table.table_name),
    directTenantKeyTablesMissingPolicies: missingPolicies.map(table => table.table_name),
    policyCount: policies.length,
    directRoleMembershipCount: memberships.length,
    effectiveRoleMembershipCount: effectiveMemberships.length,
    visibleTableGrantCount: grants.length,
    publicSequenceCount: sequences.length,
    schemaCount: schemas.length,
    schemaCreatePrivilegeCount: schemas.filter(schema => schema.can_create === true).length,
    routineCount: routines.length,
    securityDefinerRoutineCount: routines.filter(routine => routine.security_definer === true).length,
    defaultPrivilegeCount: defaultPrivileges.length,
    databaseCreatePrivilege: databasePrivileges[0]?.can_create === true,
    databaseTempPrivilege: databasePrivileges[0]?.can_create_temp === true
  };
}

export async function collectTenantPosture(transaction) {
  const query = async name => transaction.$queryRawUnsafe(POSTURE_SQL[name]);
  const identityRows = await query('identity');
  const identity = identityRows[0] ?? null;

  if (!identity || identity.transaction_read_only !== 'on') {
    throw new Error('Tenant posture audit requires an active read-only PostgreSQL transaction.');
  }

  const runtimeRoleRows = await query('runtimeRole');
  const memberships = await query('memberships');
  const effectiveMemberships = await query('effectiveMemberships');
  const tables = await query('tables');
  const policies = await query('policies');
  const grants = await query('grants');
  const sequences = await query('sequences');
  const schemas = await query('schemas');
  const databasePrivileges = await query('databasePrivileges');
  const routines = await query('routines');
  const defaultPrivileges = await query('defaultPrivileges');

  const report = {
    identity, runtimeRole: runtimeRoleRows[0] ?? null, memberships, effectiveMemberships,
    tables, policies, grants, sequences, schemas, databasePrivileges, routines, defaultPrivileges
  };
  report.summary = summarizeTenantPosture(report);
  return report;
}
