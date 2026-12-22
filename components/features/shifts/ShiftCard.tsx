'use client'

import * as React from 'react'
import { Shift, User, OperationalRole } from '@/lib/types/database.types'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { formatShiftTimeRange, getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { ShiftStatusBadge } from '@/components/domain/ShiftStatusBadge'
import { OperationalStatusStrip } from '@/components/ui/operational-status'
import { OperationalAttention, deriveShiftAttention } from '@/lib/ui/operational-attention'
import { cn } from '@/lib/utils'
import { ShiftBrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { useTranslation } from '@/lib/i18n'
import { CalendarFilterContext } from '@/lib/utils/calendarFilters'
import { shiftSourceWarning } from '@/lib/utils/executionSource'

export interface ShiftCardProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  shift: Shift
  users?: User[]
  variant?: 'compact' | 'month' | 'standard' | 'expanded' | 'embedded'
  context?: CalendarFilterContext
  isToday?: boolean
  showDate?: boolean
  selected?: boolean
}

export const ShiftCard = React.forwardRef<HTMLButtonElement, ShiftCardProps>(
  ({ shift, users = [], variant = 'standard', context, showDate, selected, className, isToday, ...props }, ref) => {
    const { t, language } = useTranslation()
    const sourceWarning = shiftSourceWarning(shift, language)
    const warningBadge = sourceWarning && <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">{sourceWarning}</span>
    const warningIcon = sourceWarning && <span role="img" aria-label={sourceWarning} title={sourceWarning} className="shrink-0 rounded bg-amber-100 px-1 font-bold text-amber-900 dark:bg-amber-900/30 dark:text-amber-300">!</span>
    void isToday
    
    const crossesMidnight = shift.crosses_midnight

    const brands = context?.brands ?? []
    const platforms = context?.platforms ?? []
    const registrations = context?.registrations ?? []

    const brand = brands.find(b => b.id === shift.brand_id)
    const brandName = brand?.name ?? ''
    const identityStyle = { ...shiftBrandStyle(shift.brand_id, brand), ...props.style }
    const platformName = platforms.find(p => p.id === shift.platform_id)?.name ?? ''
    const displayTitle = shift.title || (brandName + ' · ' + platformName)

    if (variant === 'month') {
      const missingStaff = getShiftRoleCapacities(
        shift, registrations.filter(registration => registration.shift_id === shift.id),
      ).some(capacity => capacity.remaining > 0)
      return (
        <button
          ref={ref}
          className={cn(
            'flex w-full min-w-0 flex-col items-start gap-0.5 rounded-sm border border-l-[3px] bg-background px-1.5 py-1 text-left text-[11px] leading-tight transition-colors',
            'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selected && 'bg-primary/10',
            className,
          )}
          {...props}
          style={identityStyle}
          data-shift-brand={shift.brand_id}
        >
          <span data-calendar-field="time" className="block w-full font-semibold tabular-nums text-foreground">
            {formatShiftTimeRange(shift)}
          </span>
          {shift.title && <span data-calendar-field="title" className="block w-full break-words font-medium text-foreground">{shift.title}</span>}
          {brandName && <span data-calendar-field="brand" className="flex w-full min-w-0 items-center gap-1 break-words text-foreground"><ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={16} /><span className="min-w-0 [overflow-wrap:anywhere]">{brandName}</span></span>}
          {platformName && <span data-calendar-field="platform" className="block w-full break-words text-muted-foreground">{platformName}</span>}
          {shift.studio && <span data-calendar-field="studio" className="block w-full break-words text-muted-foreground">{shift.studio}</span>}
          <span className="flex w-full flex-wrap items-center gap-1">
            {warningIcon}
            {missingStaff && <span role="img" aria-label={t('needsStaffing')} title={t('needsStaffing')} className="inline-flex size-4 shrink-0 items-center justify-center rounded bg-amber-100 text-[10px] font-bold text-amber-900 dark:bg-amber-900/30 dark:text-amber-300">!</span>}
            <span data-calendar-field="status" className="inline-flex max-w-full"><ShiftStatusBadge status={shift.status} className="h-auto max-w-full whitespace-normal px-1 py-0.5 text-micro" /></span>
          </span>
        </button>
      )
    }

    if (variant === 'compact') {
      const missingStaff = getShiftRoleCapacities(
        shift, registrations.filter(registration => registration.shift_id === shift.id),
      ).some(capacity => capacity.remaining > 0)
      return (
        <button
          ref={ref}
          className={cn(
            'w-full text-left flex items-center gap-1.5 px-1.5 py-1 text-xs rounded-sm transition-colors overflow-hidden',
            'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selected && 'bg-primary/10',
            className
          )}
          {...props}
          style={identityStyle}
          data-shift-brand={shift.brand_id}
        >
          <span className='shrink-0 font-semibold'>
            {shift.start_time}{crossesMidnight ? ' +1' : ''}
          </span>
          <ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={16} />
          <span className='min-w-0 flex-1 truncate whitespace-nowrap text-foreground'>
            {displayTitle}
          </span>
          {warningIcon}
          {missingStaff && <span role="img" aria-label={t('needsStaffing')} title={t('needsStaffing')} className='flex h-4 w-4 shrink-0 items-center justify-center rounded bg-amber-100 text-[10px] font-bold text-amber-900 dark:bg-amber-900/30 dark:text-amber-300'>!</span>}
          <ShiftStatusBadge status={shift.status} className='shrink-0 text-micro h-4 px-1 py-0 border-none scale-90 origin-right' />
        </button>
      )
    }

    const shiftRegistrations = registrations.filter(row => row.shift_id === shift.id)
    const roleName = (role: OperationalRole) => resolveStaffingLabelsForRole(
      shift, shiftRegistrations, users, role, t,
    ).filter(label => !label.isUnassigned).map(label => label.name).join(', ') || t('notAssigned')
    const hostName = roleName('host')
    const supportName = roleName('support')
    const techName = roleName('technical')

        // Determine operational attention
    const capacities = getShiftRoleCapacities(shift, shiftRegistrations)
    let pendingCount = 0
    const staffed = { host: 0, support: 0, technical: 0 }
    const required = { host: 0, support: 0, technical: 0 }
    capacities.forEach(c => {
      pendingCount += c.pending
      if (c.role === 'host' || c.role === 'support' || c.role === 'technical') {
        staffed[c.role] = c.approved
        required[c.role] = c.required
      }
    })

    const todayDate = getCurrentBusinessDate()
    const attention: OperationalAttention[] = deriveShiftAttention({
      shiftId: shift.id,
      shiftDate: shift.date,
      shiftStatus: shift.status,
      pendingCount,
      isUpcoming: shift.date >= todayDate,
      required,
      staffed,
    })

    if (variant === 'expanded') {
      return (
        <button
          ref={ref}
          className={cn(
            'w-full min-w-0 text-left block p-4 [overflow-wrap:anywhere] border rounded-lg transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selected ? 'border-primary bg-primary/[0.02]' : 'bg-card',
            className
          )}
          {...props}
          style={identityStyle}
          data-shift-brand={shift.brand_id}
        >
          {shift.title && <p className="mb-3 text-sm font-semibold">{shift.title}</p>}
          {warningBadge}
          <div className='flex flex-wrap items-start justify-between gap-3 mb-2'>
            <div className='flex flex-wrap items-center gap-x-6 gap-y-2 min-w-0 flex-1'>
              {showDate && (
                <div className='text-sm font-semibold min-w-[110px] text-foreground'>
                  {shift.date}
                </div>
              )}
              <div className='min-w-[150px] text-sm font-semibold tracking-tight'>
                {formatShiftTimeRange(shift)}
              </div>
              <div className='flex items-center gap-2 text-sm font-semibold text-foreground'><ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={28} />{brandName}</div>
              <div className='text-sm text-muted-foreground'>{platformName}</div>
              <div className='text-sm text-muted-foreground'>
                <span className='font-medium mr-1'>{t('studio')}:</span> {shift.studio || t('notUpdated')}
              </div>
              <div className='text-sm text-muted-foreground'>
                <span className='font-medium mr-1'>{t('importHostNames')}:</span> {hostName}
              </div>
              <div className='text-sm text-muted-foreground'>
                <span className='font-medium mr-1'>{t('importAssistantNames')}:</span> {supportName}
              </div>
              <div className='text-sm text-muted-foreground'>
                <span className='font-medium mr-1'>{t('importTechnicalNames')}:</span> {techName}
              </div>
            </div>
            <div className='shrink-0'>
              <ShiftStatusBadge status={shift.status} />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid={'shift-staffing-' + shift.id}>
            <span className="font-medium">{t('staffing')}: {t(capacities.some(capacity => capacity.remaining > 0) ? 'needsStaffing' : 'fullyStaffed')}</span>
            {capacities.map(capacity => <span key={capacity.role}>{t(capacity.role)}: {capacity.approved}/{capacity.required}</span>)}
          </div>
          <span className="mt-3 block text-xs font-semibold text-primary">{t('viewDetails')} →</span>
          {attention.length > 0 && (
            <div className='mt-3 pr-4'>
              <OperationalStatusStrip items={attention} compact />
            </div>
          )}
        </button>
      )
    }

    if (variant === 'embedded') {
      return (
        <button
          ref={ref}
          className={cn(
            'w-full h-full text-left flex flex-col p-1.5 border-l-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring overflow-hidden',
            selected ? 'border-l-primary bg-primary/[0.08]' : 'border-l-primary/60 bg-card/80 backdrop-blur-sm',
            'rounded-r-md rounded-l-sm border-t border-r border-b shadow-sm text-xs',
            className
          )}
          {...props}
          style={identityStyle}
          data-shift-brand={shift.brand_id}
        >
          <div className='flex items-start justify-between w-full gap-1 mb-0.5'>
            <span className='font-semibold text-mini leading-none text-foreground tracking-tight whitespace-nowrap overflow-hidden text-ellipsis'>
              {formatShiftTimeRange(shift)}
            </span>
            <span className='shrink-0 leading-none'>
              <ShiftStatusBadge status={shift.status} className='text-micro h-3.5 px-1 py-0 rounded-sm border-border/50 scale-90 origin-top-right' />
            </span>
          </div>
          <div className='flex min-w-0 items-center gap-1 font-semibold text-foreground leading-tight mt-0.5'>
            <ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={16} />
            <span className="min-w-0 truncate">{brandName} {platformName ? `· ${platformName}` : ''}</span>
          </div>
          {warningIcon}
          {attention.length > 0 && (
            <div className='mt-1 min-w-0 w-full overflow-hidden shrink-0'>
               <OperationalStatusStrip items={attention} dense className='gap-0.5' />
            </div>
          )}
        </button>
      )
    }

    // Standard variant
    return (
      <button
        ref={ref}
        className={cn(
          'w-full text-left flex flex-col p-2 border rounded-md transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selected ? 'border-primary bg-primary/[0.02]' : 'bg-card',
          className
        )}
        {...props}
          style={identityStyle}
          data-shift-brand={shift.brand_id}
      >
        <div className='flex items-start justify-between w-full gap-1 mb-1'>
          <span className='font-semibold text-mini leading-none text-foreground tracking-tight whitespace-nowrap'>
            {formatShiftTimeRange(shift)}
          </span>
          <span className='shrink-0 leading-none'>
            <ShiftStatusBadge status={shift.status} className='text-micro h-3.5 px-1 py-0 rounded-sm border-border/50' />
          </span>
        </div>
        <div className='flex min-w-0 items-center gap-1.5 text-mini font-semibold text-foreground leading-tight'>
          <ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={20} /><span className="min-w-0 truncate">{brandName}</span>
        </div>
        <div className='text-micro text-muted-foreground truncate leading-tight mt-0.5'>
          {platformName} {shift.studio ? (' · ' + shift.studio) : ''}
        </div>
        {warningBadge}
        {attention.length > 0 && (
          <div className='mt-1.5'>
             <OperationalStatusStrip items={attention} compact />
          </div>
        )}
      </button>
    )
  }
)
ShiftCard.displayName = 'ShiftCard'
