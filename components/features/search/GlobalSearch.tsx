'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import { getCollectionPage } from '@/lib/services/operationsPageService'
import type { Brand, Campaign, Report, Shift, User as StaffUser } from '@/lib/types/database.types'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { filterNav, NAVIGATION_GROUPS, UNIFIED_NAVIGATION_CATALOG } from '@/lib/ui/role-ux'
import {
  V40IconCalendar,
  V40IconClose,
  V40IconFileText,
  V40IconLayers,
  V40IconPlus,
  V40IconSearch,
  V40IconTag,
  V40IconUpload,
  V40IconUser,
  V40RouteIcon,
} from '@/components/v40/V40Icons'

type SearchResult = {
  id: string
  type: 'shift' | 'staff' | 'brand' | 'campaign' | 'report' | 'action'
  title: string
  subtitle: string
  url: string
  badge?: string
}

const normalize = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')

// Every request is filtered and capped by the authenticated collection endpoint.
export async function searchCollections(query: string, role: 'admin' | 'leader' | 'member', signal?: AbortSignal) {
  const filters = { search: query.trim() }
  const page = { page: 1, pageSize: 10 as const, filters }
  const [shifts, staff, brands, campaigns, reports] = await Promise.all([
    getCollectionPage<Shift>('shifts', page, signal),
    role === 'admin' ? getCollectionPage<StaffUser>('staff', page, signal) : Promise.resolve(null),
    getCollectionPage<Brand>('brands', page, signal),
    getCollectionPage<Campaign>('campaigns', page, signal),
    getCollectionPage<Report>('reports', page, signal),
  ])
  return {
    shifts: shifts.items,
    staff: staff?.items ?? [],
    brands: brands.items,
    campaigns: campaigns.items,
    reports: reports.items,
  }
}

export function GlobalSearch() {
  const { language, t } = useTranslation()
  const router = useRouter()
  const { currentUser, loading: userLoading } = useCurrentUser()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState<SearchResult[]>([])
  const [resultsKey, setResultsKey] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const role = resolveSystemPermission(currentUser)
  const resultKey = `${currentUser?.id ?? ''}:${role}:${query}`
  const visibleResults = currentUser && !userLoading && resultsKey === resultKey ? results : []

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen(prev => !prev)
      } else if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    const onCustomOpen = () => setOpen(true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('v40:open-global-search', onCustomOpen)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('v40:open-global-search', onCustomOpen)
    }
  }, [])

  React.useEffect(() => {
    if (open) {
      window.requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  React.useEffect(() => {
    if (!open || userLoading || !currentUser) return
    const controller = new AbortController()
    let timer: number | undefined

    const frame = window.requestAnimationFrame(() => {
      const canViewShifts = hasPermission(currentUser, 'shifts.view_open') || hasPermission(currentUser, 'shifts.view_assigned')
      const canImportShifts = hasPermission(currentUser, 'shifts.import')
      const canCreateShift = hasPermission(currentUser, 'shifts.edit')
      const canViewStaff = hasPermission(currentUser, 'staff.manage')
      const canViewReports = hasPermission(currentUser, 'reports.submit') || hasPermission(currentUser, 'reports.review')

      const q = normalize(query)
      const navItems: SearchResult[] = filterNav(UNIFIED_NAVIGATION_CATALOG, currentUser)
        .filter(item => item.accessStatus !== 'restricted' && item.accessStatus !== 'unavailable')
        .map(item => {
          const label = item.labelKey ? t(item.labelKey as TranslationKey) : item.name
          const group = NAVIGATION_GROUPS.find(g => g.id === item.group)
          const groupLabel = group ? t(group.labelKey) : ''
          return {
            id: `nav:${item.href}:${item.name}`,
            type: 'action' as const,
            title: label,
            subtitle: groupLabel,
            url: item.href,
            badge: groupLabel,
          }
        })

      const quickActions: SearchResult[] = [
        ...(canCreateShift ? [{ id: 'act:create-shift', type: 'action' as const, title: language === 'vi' ? 'Tạo ca livestream mới' : 'Create new shift', subtitle: language === 'vi' ? 'Thao tác lịch' : 'Schedule action', url: '/shifts?create=1', badge: language === 'vi' ? 'Thao tác' : 'Action' }] : []),
        ...(canImportShifts ? [{ id: 'act:import', type: 'action' as const, title: language === 'vi' ? 'Mở Lịch import' : 'Open Import Schedule', subtitle: language === 'vi' ? 'Thao tác lịch' : 'Schedule action', url: '/calendar?tab=import', badge: language === 'vi' ? 'Import' : 'Import' }] : []),
      ]

      const matchedStatic = [...quickActions, ...navItems].filter(item =>
        !q || normalize(`${item.title} ${item.subtitle} ${item.url}`).includes(q)
      )

      if (!q || q.length < 2) {
        setResults(matchedStatic.slice(0, 14))
        setResultsKey(resultKey)
        setLoading(false)
        setError(false)
        return
      }

      setResults(matchedStatic.slice(0, 14))
      setResultsKey(resultKey)
      setLoading(true)
      setError(false)
      timer = window.setTimeout(async () => {
        try {
          const collections = await searchCollections(query, role, controller.signal)
          if (controller.signal.aborted) return
          const dynamic: SearchResult[] = [
            ...(canViewShifts ? collections.shifts.map(s => ({
              id: `shift:${s.id}`,
              type: 'shift' as const,
              title: s.title || `${s.date} ${formatShiftTimeRange(s)}`,
              subtitle: `${s.date} · ${formatShiftTimeRange(s)}`,
              url: `/calendar?date=${s.date}&shift_id=${encodeURIComponent(s.id)}`,
              badge: language === 'vi' ? 'Ca trực' : 'Shift',
            })) : []),
            ...(canViewStaff ? collections.staff.map(u => ({
              id: `staff:${u.id}`,
              type: 'staff' as const,
              title: u.full_name || u.email,
              subtitle: u.email,
              url: '/staff',
              badge: language === 'vi' ? 'Nhân sự' : 'Staff',
            })) : []),
            ...collections.brands.map(b => ({
              id: `brand:${b.id}`,
              type: 'brand' as const,
              title: b.name,
              subtitle: b.category || (language === 'vi' ? 'Thương hiệu' : 'Brand'),
              url: '/brands',
              badge: language === 'vi' ? 'Thương hiệu' : 'Brand',
            })),
            ...collections.campaigns.map(c => ({
              id: `campaign:${c.id}`,
              type: 'campaign' as const,
              title: c.name,
              subtitle: c.status || (language === 'vi' ? 'Chiến dịch' : 'Campaign'),
              url: '/campaigns',
              badge: language === 'vi' ? 'Chiến dịch' : 'Campaign',
            })),
            ...(canViewReports ? collections.reports.map(r => ({
              id: `report:${r.id}`,
              type: 'report' as const,
              title: `${language === 'vi' ? 'Báo cáo' : 'Report'} #${r.id.slice(0, 8)}`,
              subtitle: r.updated_at ? format(new Date(r.updated_at), 'dd/MM/yyyy') : '',
              url: '/reports',
              badge: language === 'vi' ? 'Báo cáo' : 'Report',
            })) : []),
          ]
          setResults([...matchedStatic.slice(0, 6), ...dynamic].slice(0, 18))
          setResultsKey(resultKey)
          setLoading(false)
        } catch {
          if (controller.signal.aborted) return
          setResults(matchedStatic.slice(0, 10))
          setResultsKey(resultKey)
          setLoading(false)
          setError(true)
        }
      }, 220)
    })

    return () => {
      window.cancelAnimationFrame(frame)
      if (timer) window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, currentUser, userLoading, role, resultKey, language, t])

  const selectResult = (item: SearchResult) => {
    setOpen(false)
    setQuery('')
    router.push(item.url)
  }

  const iconFor = (item: SearchResult) => {
    if (item.id === 'act:create-shift') return <V40IconPlus />
    if (item.id === 'act:import') return <V40IconUpload />
    if (item.type === 'action') return <V40RouteIcon href={item.url} />
    if (item.type === 'shift') return <V40IconCalendar />
    if (item.type === 'staff') return <V40IconUser />
    if (item.type === 'brand') return <V40IconTag />
    if (item.type === 'campaign') return <V40IconLayers />
    return <V40IconFileText />
  }

  const placeholder = language === 'vi'
    ? 'Tìm ca, nhân sự, thương hiệu, chiến dịch…'
    : 'Search shifts, staff, brands, campaigns…'

  return (
    <>
      <button
        type="button"
        className="top-search"
        aria-label={language === 'vi' ? 'Tìm kiếm toàn app' : 'Global search'}
        data-testid="global-search-trigger"
        onClick={() => setOpen(true)}
      >
        <V40IconSearch />
        <span className="search-text">{placeholder}</span>
        <kbd>Ctrl / ⌘ K</kbd>
      </button>

      <button
        type="button"
        className="btn icon ghost top-global"
        aria-label={language === 'vi' ? 'Tìm kiếm toàn app' : 'Global search'}
        title={language === 'vi' ? 'Tìm kiếm toàn app' : 'Global search'}
        onClick={() => setOpen(true)}
      >
        <V40IconSearch />
      </button>

      {open && (
        <div
          className="v40-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={language === 'vi' ? 'Tìm kiếm toàn ứng dụng' : 'Global search'}
          data-testid="global-search-dialog"
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}
        >
          <div className="v40-modal-card">
            <div className="v40-cmd-input-wrap">
              <V40IconSearch style={{ color: '#64748b' }} />
              <input
                ref={inputRef}
                type="search"
                className="v40-cmd-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                data-testid="global-search-input"
              />
              <button
                type="button"
                className="btn icon ghost small"
                aria-label={t('close')}
                onClick={() => setOpen(false)}
              >
                <V40IconClose />
              </button>
            </div>

            <div className="v40-modal-body" style={{ padding: '10px 12px', gap: 6 }}>
              {loading && (
                <div className="v40-empty-row">
                  {language === 'vi' ? 'Đang tìm kiếm dữ liệu...' : 'Searching live data...'}
                </div>
              )}
              {error && (
                <div className="v40-warn-banner" style={{ marginBottom: 4 }}>
                  <span>{language === 'vi' ? 'Không tải được một phần dữ liệu tìm kiếm, đang hiển thị điều hướng nhanh.' : 'Some search collections failed; showing quick navigation.'}</span>
                </div>
              )}
              {!loading && visibleResults.length === 0 && (
                <div className="v40-empty-row">
                  {language === 'vi' ? 'Không tìm thấy kết quả phù hợp.' : 'No matching results.'}
                </div>
              )}
              <div className="v40-cmd-group">
                {visibleResults.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className="v40-cmd-item"
                    onClick={() => selectResult(item)}
                  >
                    <span style={{ color: '#2563eb' }}>{iconFor(item)}</span>
                    <span className="v40-cmd-item-text">
                      <b>{item.title}</b>
                      <small>{item.subtitle}</small>
                    </span>
                    {item.badge && <span className="x-tag blue">{item.badge}</span>}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
