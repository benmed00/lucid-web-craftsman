import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';

import { useAuth } from '@/context/AuthContext';
import { canSuperAdmin, logAccessDenied } from '@/lib/rbac';
import { ADMIN_ROUTES } from '@/config/adminNav';

/**
 * Route guard for super-admin-only admin pages (settings, error reports).
 * The database enforces the same rule; this keeps other admins from landing
 * on a page whose data they are not allowed to load.
 */
export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { role, isLoading } = useAuth();
  if (isLoading) return null;
  if (!canSuperAdmin(role)) {
    logAccessDenied(role, 'super_admin_route');
    return <Navigate to={ADMIN_ROUTES.dashboard} replace />;
  }
  return <>{children}</>;
}

export default RequireSuperAdmin;
