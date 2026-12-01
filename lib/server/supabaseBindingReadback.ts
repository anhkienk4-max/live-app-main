import type { AuthenticatedServerUser } from '@/lib/server/authGuards'

export type ServerBindingReadback = 'verified' | 'mismatch' | 'unavailable' | 'not_run'
export type ServerBindingRow = {
  id: string
  auth_user_id: string | null
  system_permission: string
  status: string
  account_status: string
  archived_at: string | null
  deleted_at: string | null
}
export type ServerBindingReader = (businessUserId: string) => Promise<ServerBindingRow | null>

// Only report the result of a read-only, exact actor identity comparison.
// Never return the actor ID, row, credentials or upstream error message.
export async function verifySupabaseBinding(
  configured: boolean,
  actor: AuthenticatedServerUser,
  read: ServerBindingReader,
): Promise<ServerBindingReadback> {
  if (!configured) return 'not_run'
  if (!actor.businessUserId || !actor.id || actor.systemPermission !== 'admin') return 'mismatch'
  try {
    const row = await read(actor.businessUserId)
    return row?.id === actor.businessUserId
      && row.auth_user_id === actor.id
      && row.system_permission === 'admin'
      && row.status === 'active'
      && row.account_status === 'active'
      && row.archived_at === null
      && row.deleted_at === null ? 'verified' : 'mismatch'
  } catch {
    return 'unavailable'
  }
}
