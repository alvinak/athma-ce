import { useMemo } from 'react';
import { getSession } from '@/lib/api/client';
import { decodeAccessToken } from '@/lib/auth/tokens';

/**
 * Whether the signed-in user's token carries a permission. Display only: the
 * dental API enforces permissions itself.
 */
export function useHasPermission(code: string): boolean {
  return useMemo(() => {
    const permissions = decodeAccessToken(getSession().accessToken)?.permissions ?? [];
    return permissions.includes(code);
  }, [code]);
}
