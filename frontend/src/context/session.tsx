import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, ApiError, getCafeId, setCafeId, type Audience } from '../api/client';
import { Failed, Skeleton } from '../components/ui';

export interface CafeRef { id: string; name: string; slug: string; logoUrl: string; status: string; role: 'CAFE_OWNER' | 'CAFE_STAFF'; permissions: string[] }
export interface User { id: string; role: 'SUPER_ADMIN' | 'CAFE_OWNER' | 'CAFE_STAFF' | 'CUSTOMER'; name: string; email?: string; phone?: string; marketingOptIn: boolean; cafes: CafeRef[] }

export function useMe(audience: Audience) {
  return useQuery({
    queryKey: ['me', audience],
    queryFn: async () => {
      const marker = audience === 'customer' ? 'lb_cs=' : 'lb_s=';
      if (!document.cookie.split('; ').some((c) => c.startsWith(marker))) return null;
      try {
        return (await api<{ user: User }>(`/auth/me?audience=${audience}`, { audience })).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useSession() {
  const client = useQueryClient();
  return {
    signedIn(user: User) {
      client.clear();
      client.setQueryData(['me', user.role === 'CUSTOMER' ? 'customer' : 'business'], user);
      if (user.cafes[0]) setCafeId(user.cafes[0].id);
    },
    async signOut(audience: Audience) {
      if (audience === 'business') localStorage.removeItem('lb.mode');
      await api('/auth/logout', { method: 'POST', body: { audience } }).catch(() => {});
      client.clear();
      client.setQueryData(['me', audience], null);
    },
  };
}

/** A chef with no billing rights goes straight to the kitchen screen. */
const isChef = (user: User) => user.role === 'CAFE_STAFF' && user.cafes[0]?.permissions.includes('kitchen') && !user.cafes[0]?.permissions.includes('pos');

export const homeFor = (user: User) =>
  isChef(user) ? '/billing/kitchen' : user.role === 'SUPER_ADMIN' ? '/super-admin/dashboard' : user.role === 'CAFE_OWNER' ? '/owner/dashboard' : '/staff/dashboard';

export function activeCafe(user: User): CafeRef | undefined {
  return user.cafes.find((c) => c.id === getCafeId()) ?? user.cafes[0];
}

/** Client-side guard for navigation; the API enforces the same rules. */
export function Guard({ roles, children }: { roles: User['role'][]; children: (user: User) => ReactNode }) {
  const me = useMe('business');
  const location = useLocation();
  if (me.isPending) return <div style={{ padding: 48 }}><Skeleton /></div>;
  if (me.error) return <Failed error={me.error} retry={() => void me.refetch()} />;
  if (!me.data) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (!roles.includes(me.data.role)) return <Navigate to={homeFor(me.data)} replace />;
  return <>{children(me.data)}</>;
}
