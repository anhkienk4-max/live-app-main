'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import { Search, Calendar, User, Briefcase, Tag, FileText, Upload } from 'lucide-react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { getCollectionPage } from '@/lib/services/operationsPageService'
import type { Brand, Campaign, Report, Shift, User as StaffUser } from '@/lib/types/database.types'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { NAVIGATION_GROUPS, UNIFIED_NAVIGATION_CATALOG } from '@/lib/ui/role-ux'

type SearchResult = {
  id: string
  type: 'shift' | 'staff' | 'brand' | 'campaign' | 'report' | 'action'
  title: string
  subtitle: string
  url: string
  icon: React.ReactNode
  badge?: string
}

const normalize = (value: string) => value.trim().toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ')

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
  return { shifts: shifts.items, staff: staff?.items ?? [], brands: brands.items, campaigns: campaigns.items, reports: reports.items }
}

export function GlobalSearch() {
  const { t } = useTranslation()
  const router = useRouter()
  const { currentUser, loading: userLoading } = useCurrentUser()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState<SearchResult[]>([])
  const [resultsKey, setResultsKey] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState(false)
  const role = resolveSystemPermission(currentUser)
  const resultKey = `${currentUser?.id ?? ''}:${role}:${query}`
  const visibleResults = currentUser && !userLoading && resultsKey === resultKey ? results : []

  React.useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen(true)
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [])

  React.useEffect(() => {
    if (!open || userLoading || !currentUser) return
    const controller = new AbortController()
    let timer: number | undefined
    const frame = window.requestAnimationFrame(() => {
    const canViewShifts = hasPermission(currentUser, 'shifts.view_open') || hasPermission(currentUser, 'shifts.view_assigned')
    const canAssignStaff = hasPermission(currentUser, 'shifts.assign_staff')
    const canImportShifts = hasPermission(currentUser, 'shifts.import')
    const canViewStaff = hasPermission(currentUser, 'staff.manage')
    const canViewReports = hasPermission(currentUser, 'reports.submit') || hasPermission(currentUser, 'reports.review')
    const actions: SearchResult[] = []
    const addAction = (id: string, title: string, subtitle: string, url: string, icon: React.ReactNode) => {
      actions.push({ id, type: 'action', title, subtitle, url, icon })
    }
    for (const item of UNIFIED_NAVIGATION_CATALOG) {
      const Icon = item.icon
      const title = t((item.labelKey ?? item.name.toLowerCase()) as Parameters<typeof t>[0])
      const group = NAVIGATION_GROUPS.find(value => value.id === item.group)
      addAction(`nav:${item.href}`, title, group ? t(group.labelKey) : t('navMain'), item.href, <Icon className="h-4 w-4" />)
    }
    if (canImportShifts) addAction('import', t('openImportSchedule'), t('importShifts'), '/calendar?action=import', <Upload className="h-4 w-4" />)
    if (canAssignStaff) addAction('create', t('createShift'), t('newShift'), '/calendar?action=create', <Calendar className="h-4 w-4" />)
    const q = normalize(query)
    if (!q) {
      setResults(actions)
      setResultsKey(resultKey)
      setError(false)
      setLoading(false)
      return
    }
    const matchingActions = actions.filter(action => normalize(action.title).includes(q) || normalize(action.subtitle).includes(q))
    if (query.trim().length > 256) {
      setResults([])
      setResultsKey(resultKey)
      setError(true)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(false)
    timer = window.setTimeout(() => {
      void searchCollections(query, role, controller.signal).then(data => {
        if (controller.signal.aborted) return
        const found: SearchResult[] = []
        if (canViewShifts) data.shifts.slice(0, 5).forEach(shift => found.push({
          id: shift.id, type: 'shift', title: shift.title || 'Shift',
          subtitle: `${shift.date} · ${formatShiftTimeRange(shift)}`, url: '/calendar',
          icon: <Calendar className="h-4 w-4" />, badge: shift.status,
        }))
        if (canViewStaff) data.staff.slice(0, 5).forEach(staff => found.push({
          id: staff.id, type: 'staff', title: staff.full_name, subtitle: staff.email,
          url: '/staff', icon: <User className="h-4 w-4" />, badge: staff.role,
        }))
        data.brands.slice(0, 3).forEach(brand => found.push({
          id: brand.id, type: 'brand', title: brand.name, subtitle: t('brand'),
          url: '/brands', icon: <Briefcase className="h-4 w-4" />,
        }))
        data.campaigns.slice(0, 3).forEach(campaign => found.push({
          id: campaign.id, type: 'campaign', title: campaign.name,
          subtitle: `${format(new Date(campaign.start_date), 'MMM d')} - ${format(new Date(campaign.end_date), 'MMM d')}`,
          url: '/campaigns', icon: <Tag className="h-4 w-4" />,
        }))
        if (canViewReports) data.reports.slice(0, 3).forEach(report => found.push({
          id: report.id, type: 'report', title: `${t('report')} ${report.id.slice(0, 8)}`,
          subtitle: t('report'), url: '/reports', icon: <FileText className="h-4 w-4" />,
          badge: report.status || (report.metrics_confirmed ? t('confirmed') : t('draft')),
        }))
        setResults([...found, ...matchingActions].slice(0, 18))
        setResultsKey(resultKey)
        setLoading(false)
      }).catch(() => {
        if (!controller.signal.aborted) {
          setResults([])
          setResultsKey(resultKey)
          setError(true)
          setLoading(false)
        }
      })
    }, 250)
    })
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); controller.abort() }
  }, [open, query, currentUser, userLoading, role, resultKey, t])

  const handleSelect = (result: SearchResult) => {
    setOpen(false)
    setQuery('')
    router.push(result.url)
  }

  return <>
    <button
      onClick={() => setOpen(true)}
      type="button"
      className="top-search"
      aria-label={t('search')}
    >
      <Search aria-hidden="true" />
      <span className="search-text">{languageSearchPlaceholder(t)}</span>
      <kbd>Ctrl / ⌘ K</kbd>
    </button>
    <button
      onClick={() => setOpen(true)}
      type="button"
      className="btn icon ghost top-global"
      aria-label={t('search')}
    >
      <Search aria-hidden="true" />
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="md" className="command-dialog gap-0 p-0 overflow-hidden">
        <div className="p-3 border-b border-[#e2e8f0] bg-white">
          <div className="command-input">
            <Search aria-hidden="true" />
            <Input
              placeholder="Tìm ca, nhân sự, thương hiệu, chiến dịch…"
              value={query}
              onChange={event => setQuery(event.target.value)}
              className="border-0 bg-transparent shadow-none focus-visible:ring-0"
              autoFocus
            />
          </div>
        </div>
        <div className="command-results p-2 bg-white" aria-live="polite">
          {userLoading ? <div className="text-center py-8 text-slate-600">{t('loading')}</div>
            : !currentUser ? <div className="text-center py-8 text-slate-600">Sign in to search.</div>
            : loading ? <div className="text-center py-8 text-slate-600">{t('loading')}</div>
            : error && resultsKey === resultKey ? <div role="alert" className="text-center py-8 text-red-700">Search failed. Please try again.</div>
            : visibleResults.length === 0 && query ? <div className="text-center py-8 text-slate-600">No results found for &quot;{query}&quot;</div>
            : visibleResults.length === 0 ? <div className="text-center py-8 text-slate-500">Start typing to search</div>
            : <div className="space-y-1">{visibleResults.map(result => <button key={result.type + '-' + result.id}
              onClick={() => handleSelect(result)} type="button"
              className="command-item">
              <span className="flex items-center justify-center w-8 h-8 bg-[#f1f5fa] rounded-lg">{result.icon}</span>
              <span className="flex-1 min-w-0"><b>{result.title}</b>
                <small>{result.subtitle}</small></span>
              {result.badge && <Badge variant="secondary" className="text-xs">{result.badge}</Badge>}
            </button>)}</div>}
        </div>
      </DialogContent>
    </Dialog>
  </>
}

function languageSearchPlaceholder(t: ReturnType<typeof useTranslation>['t']) {
  return t('search') === 'Tìm kiếm' ? 'Tìm ca, nhân sự, thương hiệu, chiến dịch…' : 'Search shifts, staff, brands, campaigns…'
}
