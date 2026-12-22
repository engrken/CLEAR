/**
 * Pure policy helpers for the environment-configured bootstrap administrator.
 * Keeping the configured identity reserved after disabling it prevents it from
 * silently falling back to ordinary tenant authentication.
 */
export function matchesConfiguredBootstrapEmail(
  email: unknown,
  configuredEmail: unknown,
): boolean {
  const candidate = String(email ?? "").trim().toLowerCase();
  const configured = String(configuredEmail ?? "").trim().toLowerCase();
  return Boolean(candidate && configured && candidate === configured);
}

export function isBootstrapAdminEnabled(setting: string | undefined): boolean {
  // Backward-compatible default. Set BOOTSTRAP_SUPER_ADMIN_ENABLED=false only
  // after at least one replacement database-backed Global Super Admin is ready.
  return String(setting ?? "").trim().toLowerCase() !== "false";
}
