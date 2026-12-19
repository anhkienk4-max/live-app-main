'use client'

import * as React from 'react'
import { Search, Clock, AlertTriangle, Eye, Edit2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ShiftStatusBadge } from '@/components/domain/ShiftStatusBadge'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import { agencyDisplayLabel, executionSourceDisplayLabel, shiftSourceWarning } from '@/lib/utils/executionSource'
import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { hasPermission } from '@/lib/permissions'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { useTranslation } from '@/lib/i18n'
import type { Shift, Brand, Platform, User, ShiftRegistration } from '@/lib/types/database.types'
import type { TimelineOverflowBadge } from '@/lib/utils/timeGrid'

export interface CalendarOverflowDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  badge: TimelineOverflowBadge<unknown> | null
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  registrations: ShiftRegistration[]
  currentUser?: User | null
  onShiftClick?: (shift: Shift) => void
  onEditShift?: (shift: Shift) => void
}

interface CalendarOverflowDialogBodyProps {
  badge: TimelineOverflowBadge<unknown>
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  registrations: ShiftRegistration[]
  currentUser?: User | null
  onShiftClick?: (shift: Shift) => void
  onEditShift?: (shift: Shift) => void
  search: string
  setSearch: (search: string) => void
  restoreListScroll: (node: HTMLDivElement | null) => void
  onListScroll: (event: React.UIEvent<HTMLDivElement>) => void
}

function CalendarOverflowDialogBody({
  badge,
  brands,
  platforms,
  users,
  registrations,
  currentUser = null,
  onShiftClick,
  onEditShift,
  search,
  setSearch,
  restoreListScroll,
  onListScroll,
}: CalendarOverflowDialogBodyProps) {
  const { language, t } = useTranslation()

  // Extract raw shifts from cluster or overflow
  const rawList: Shift[] = (badge.allClusterShifts || []).map(item => {
    if (typeof item === 'object' && item !== null && 'shift' in item) {
      const candidate = (item as { shift?: unknown }).shift
      if (candidate && typeof candidate === 'object' && 'id' in candidate) {
        return candidate as Shift
      }
    }
    return item as Shift
  })

  // Filter shifts by search query
  const filteredShifts = rawList.filter(shift => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    const brand = brands.find(b => b.id === shift.brand_id)?.name?.toLowerCase() || ''
    const platform = platforms.find(p => p.id === shift.platform_id)?.name?.toLowerCase() || ''
    const shiftRegistrations = registrations.filter(row => row.shift_id === shift.id)
    const staff = (['host', 'support', 'technical'] as const).flatMap(role =>
      resolveStaffingLabelsForRole(shift, shiftRegistrations, users, role, t)
        .filter(label => !label.isUnassigned).map(label => label.name.toLowerCase()),
    ).join(' ')
    const title = (shift.title || '').toLowerCase()
    const studio = (shift.studio || '').toLowerCase()
    const status = (shift.status || '').toLowerCase()
    return brand.includes(q) || platform.includes(q) || staff.includes(q) || title.includes(q) || studio.includes(q) || status.includes(q)
  })

  const getBrand = (id: string) => brands.find(b => b.id === id)
  const getPlatform = (id: string) => platforms.find(p => p.id === id)

  const canEdit = currentUser && hasPermission(currentUser, 'shifts.edit')

  return (
    <>
      {/* Header */}
      <DialogHeader className="p-4 sm:p-5 border-b bg-slate-50/70 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Clock className="size-4 text-blue-600 shrink-0" aria-hidden="true" />
              <DialogTitle className="text-base sm:text-lg font-bold text-slate-900">
                {badge.timeLabel} · {rawList.length} {language === 'vi' ? 'ca livestream' : 'livestreams'}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {language === 'vi'
                ? 'Danh sách các ca livestream đồng thời hoặc giao nhau trong khung giờ này.'
                : 'Concurrent and overlapping shifts scheduled within this time window.'}
            </DialogDescription>
          </div>
        </div>

        {/* Quick Search Input */}
        {rawList.length > 3 && (
          <div className="relative mt-3">
            <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" aria-hidden="true" />
            <Input
              type="text"
              placeholder={language === 'vi' ? 'Tìm theo nhãn hàng, host, sàn...' : 'Search brand, host, platform...'}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-white"
              autoFocus={false}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        )}
      </DialogHeader>

      {/* Scrollable Shift List */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3" ref={restoreListScroll} onScroll={onListScroll}>
        {filteredShifts.length === 0 ? (
          <div className="text-center py-8 text-xs text-muted-foreground">
            {search ? 'Không tìm thấy ca nào khớp với từ khóa tìm kiếm.' : 'Không có ca nào trong khung giờ này.'}
          </div>
        ) : (
          filteredShifts.map((shift) => {
            const brand = getBrand(shift.brand_id)
            const platform = getPlatform(shift.platform_id)
            const shiftRegistrations = registrations.filter(row => row.shift_id === shift.id)
            const capacities = getShiftRoleCapacities(shift, shiftRegistrations)
            const missing = capacities.filter(capacity => capacity.remaining > 0)
            const platformName = platform?.name || 'Livestream'
            const agency = agencyDisplayLabel(shift.agency_code)
            const source = executionSourceDisplayLabel(shift.execution_source, language)

            return (
              <div
                key={shift.id}
                className="rounded-lg border bg-card p-3 transition-colors hover:bg-muted/30"
                style={shiftBrandStyle(shift.brand_id, brand)}
                data-shift-brand={shift.brand_id}
                data-testid={`overflow-shift-item-${shift.id}`}
              >
                {/* Top Row: Brand + Platform + Status */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BrandLogo
                      brandId={shift.brand_id}
                      brandName={brand?.name || 'Brand'}
                      logoUrl={brand?.logo_url}
                      size={32}
                      className="rounded-md shadow-xs shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-bold text-slate-900">
                        {shift.title || brand?.name || 'Livestream Shift'}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="text-xs font-medium text-foreground">{brand?.name || '—'}</span>
                        <span className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {platformName}
                        </span>
                        {shift.studio && (
                          <span className="text-[11px] text-muted-foreground truncate">
                            · {shift.studio}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <ShiftStatusBadge status={shift.status} className="text-[10px]" />
                  </div>
                </div>

                {/* Middle Row: Time Window & Shortage Status */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 px-2.5 py-1.5 rounded-md border border-slate-100">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <Clock className="size-3.5 text-slate-400" aria-hidden="true" />
                    <span>{formatShiftTimeRange(shift)}</span>
                  </div>

                  {missing.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="size-3" /> {t('needsStaffing')}: {missing.map(capacity => `${t(capacity.role)} ${capacity.remaining}`).join(', ')}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{[shift.date, agency, source].filter(Boolean).join(' · ')}</p>
                {shiftSourceWarning(shift, language) && <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">{shiftSourceWarning(shift, language)}</p>}
                <div className="mt-2 grid gap-2 sm:grid-cols-3 text-xs" data-testid={`overflow-staffing-${shift.id}`}>
                  {capacities.map(capacity => {
                    const labels = resolveStaffingLabelsForRole(shift, shiftRegistrations, users, capacity.role, t).filter(label => !label.isUnassigned)
                    return <div key={capacity.role} className="min-w-0 rounded-md border p-2">
                      <div className="flex justify-between gap-2 font-medium"><span>{t(capacity.role)}</span><span>{capacity.approved}/{capacity.required}</span></div>
                      <p className="mt-1 break-words text-muted-foreground">{labels.map(label => label.isImportedOnly ? `${label.name} (${t('scheduleStaffingName')})` : label.name).join(', ') || (capacity.required ? t('notAssigned') : (language === 'vi' ? 'Không yêu cầu' : 'Not required'))}</p>
                      {capacity.pending > 0 && <p className="text-muted-foreground">{t('pending')}: {capacity.pending}</p>}
                    </div>
                  })}
                </div>

                {/* Action Buttons Row */}
                <div className="mt-2.5 flex items-center justify-end gap-2 pt-2 border-t border-slate-100/80">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs font-medium"
                    onClick={() => onShiftClick?.(shift)}
                  >
                    <Eye className="size-3.5 mr-1" /> {language === 'vi' ? 'Xem chi tiết' : 'View Details'}
                  </Button>
                  {canEdit && onEditShift && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-medium"
                      onClick={() => onEditShift(shift)}
                    >
                      <Edit2 className="size-3.5 mr-1" /> {language === 'vi' ? 'Sửa ca' : 'Edit Shift'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </>
  )
}

export function CalendarOverflowDialog(props: CalendarOverflowDialogProps) {
  if (!props.badge) return null
  return <CalendarOverflowDialogState key={props.badge.id} {...props} badge={props.badge} />
}

function CalendarOverflowDialogState({
  open,
  onOpenChange,
  badge,
  brands,
  platforms,
  users,
  registrations,
  currentUser = null,
  onShiftClick,
  onEditShift,
}: CalendarOverflowDialogProps & { badge: TimelineOverflowBadge<unknown> }) {
  const [search, setSearch] = React.useState('')
  const listScroll = React.useRef(0)
  const restoreListScroll = React.useCallback((node: HTMLDivElement | null) => {
    if (node) node.scrollTop = listScroll.current
  }, [])
  const onListScroll = React.useCallback((event: React.UIEvent<HTMLDivElement>) => {
    listScroll.current = event.currentTarget.scrollTop
  }, [])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
        <CalendarOverflowDialogBody
          key={badge.id}
          badge={badge}
          brands={brands}
          platforms={platforms}
          users={users}
          registrations={registrations}
          currentUser={currentUser}
          onShiftClick={onShiftClick}
          onEditShift={onEditShift}
          search={search}
          setSearch={setSearch}
          restoreListScroll={restoreListScroll}
          onListScroll={onListScroll}
        />
      </DialogContent>
    </Dialog>
  )
}
