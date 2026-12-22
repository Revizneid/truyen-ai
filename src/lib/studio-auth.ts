/**
 * Pure server-side page access guard that redirects unauthenticated users before any data loading runs.
 */
export async function assertAdminPageAccess(deps: {
  isAuthEnabled: () => boolean;
  isAuthenticated: () => Promise<boolean>;
  onRedirect: (path: string) => never;
}): Promise<{ authEnabled: boolean }> {
  const authEnabled = deps.isAuthEnabled();
  if (authEnabled) {
    const authenticated = await deps.isAuthenticated();
    if (!authenticated) {
      deps.onRedirect("/admin/login");
    }
  }
  return { authEnabled };
}

