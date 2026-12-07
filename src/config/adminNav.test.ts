import { describe, expect, it } from 'vitest';
import {
  ADMIN_ROUTES,
  filterAdminNavByRole,
  isAdminNavItemActive,
} from '@/config/adminNav';

describe('admin contact messages navigation', () => {
  it('expose la route Messages aux admins et super-admins seulement', () => {
    for (const role of ['admin', 'super_admin'] as const) {
      const items = filterAdminNavByRole(role).flatMap((group) => group.items);
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: 'Messages',
            path: ADMIN_ROUTES.contactMessages,
          }),
        ])
      );
    }

    const visitorItems = filterAdminNavByRole('user').flatMap(
      (group) => group.items
    );
    expect(visitorItems).toHaveLength(0);
  });

  it('marque le bon lien actif sans confondre les routes voisines', () => {
    const item = filterAdminNavByRole('admin')
      .flatMap((group) => group.items)
      .find((candidate) => candidate.path === ADMIN_ROUTES.contactMessages);

    expect(item).toBeDefined();
    expect(isAdminNavItemActive(item!, '/admin/messages')).toBe(true);
    expect(isAdminNavItemActive(item!, '/admin/customers')).toBe(false);
  });
});
