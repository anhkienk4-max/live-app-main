import type { SupabaseClient } from '@supabase/supabase-js'
import type { DashboardUpdate } from '@/lib/types/database.types'
import { createClient } from '@/lib/supabase/client'

type DashboardUpdateRepository = {
  getByShift(shiftId: string): Promise<DashboardUpdate[]>
  create(data: Omit<DashboardUpdate, 'id' | 'created_at' | 'updated_at'>): Promise<DashboardUpdate>
  remove(id: string, reason: string): Promise<boolean>
}

const LEGACY_PUBLIC_DASHBOARD_STORAGE_RE = /^\/storage\/v1\/object\/(?:public|sign)\/live-dashboard-images\/(dashboard\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+(?:\.(?:png|jpg|jpeg|webp))?)$/u

export function resolveDashboardScreenshotUrl(row: Record<string, unknown>): string | undefined {
  if (typeof row.screenshot_file_id === 'string' && row.screenshot_file_id.trim()) {
    return `/api/dashboard-screenshots?file_id=${encodeURIComponent(row.screenshot_file_id.trim())}`
  }
  if (typeof row.screenshot_storage_path === 'string' && row.screenshot_storage_path.trim()) {
    return `/api/dashboard-screenshots?storage_path=${encodeURIComponent(row.screenshot_storage_path.trim())}`
  }
  if (typeof row.screenshot_url === 'string' && row.screenshot_url.trim()) {
    const raw = row.screenshot_url.trim()
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        const match = parsed.pathname.match(LEGACY_PUBLIC_DASHBOARD_STORAGE_RE)
        if (match?.[1]) {
          return `/api/dashboard-screenshots?storage_path=${encodeURIComponent(match[1])}`
        }
      }
    } catch {
      // Relative or non-URL value; preserve below.
    }
    return raw
  }
  return undefined
}

export function dashboardUpdateFromRow(row: Record<string, unknown>): DashboardUpdate {
  const screenshotUrl = resolveDashboardScreenshotUrl(row)
  return {
    ...(row as unknown as DashboardUpdate),
    id: String(row.id),
    shift_id: String(row.shift_id),
    time: String(row.time),
    revenue: Number(row.revenue || 0),
    orders: Number(row.orders || 0),
    peak_viewers: Number(row.peak_viewers || 0),
    current_viewers: Number(row.current_viewers || 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    screenshot_url: screenshotUrl,
  }
}

export function createSupabaseDashboardUpdateRepository(client: SupabaseClient): DashboardUpdateRepository {
  return {
    async getByShift(shiftId) {
      const result = await client.from('dashboard_updates').select('*').eq('shift_id', shiftId).is('deleted_at', null).order('time', { ascending: false })
      if (result.error) throw new Error('Dashboard updates could not be loaded.')
      return (result.data || []).map(row => dashboardUpdateFromRow(row as Record<string, unknown>))
    },
    async create(data) {
      const result = await client.rpc('create_dashboard_update', {
        p_data: Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)),
      }).single()
      if (result.error || !result.data) throw new Error('Dashboard update could not be persisted.')
      return dashboardUpdateFromRow(result.data as Record<string, unknown>)
    },
    async remove(id, reason) {
      const result = await client.rpc('delete_dashboard_update', { p_update_id: id, p_reason: reason })
      if (result.error) throw new Error('Dashboard update could not be removed.')
      return result.data === true
    },
  }
}

let browserRepository: DashboardUpdateRepository | null = null
let testRepository: DashboardUpdateRepository | undefined

export function getSupabaseDashboardUpdateRepository() {
  if (testRepository) return testRepository
  if (!browserRepository) browserRepository = createSupabaseDashboardUpdateRepository(createClient())
  return browserRepository
}

export function setSupabaseDashboardUpdateRepositoryForTests(repository: DashboardUpdateRepository | undefined) {
  testRepository = repository
}
