export type AdminPermission =
  | "companies.view"
  | "companies.manage"
  | "b2b"
  | "appointments"
  | "integrations"
  | "handoffs"
  | "support"
  | "costs"
  | "prompt-lab"
  | "salesforce";

type AdminUser = {
  isSuperAdmin?: boolean;
  isSuperStaff?: boolean;
  adminPermissions?: string[];
} | null | undefined;

/** Super Admin or Super Staff: belongs in the /admin portal, not a tenant workspace. */
export function isPlatformUser(user: AdminUser): boolean {
  return !!(user?.isSuperAdmin || user?.isSuperStaff);
}

export function canAdmin(user: AdminUser, ...permissions: AdminPermission[]): boolean {
  return permissions.some((p) => user?.adminPermissions?.includes(p));
}
