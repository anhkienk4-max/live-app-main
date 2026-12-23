'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

export function V40PageHeader({
  title,
  subtitle,
  badges,
  actions,
  v26Ribbon,
  className,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  badges?: React.ReactNode
  actions?: React.ReactNode
  v26Ribbon?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('pt-4 pb-3', className)}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] sm:text-[25px] font-bold tracking-[-0.55px] leading-[1.12] text-[#0f172a]">
              {title}
            </h1>
            {badges}
          </div>
          {subtitle && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[#475569]">
              {subtitle}
            </div>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
      {v26Ribbon && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-[#e2e8f0] bg-white px-3 py-2">
          {v26Ribbon}
        </div>
      )}
    </div>
  )
}

export interface V40TabItem {
  id: string
  label: string
  icon?: React.ReactNode
  count?: number | string
  href?: string
}

export function V40UnderlineTabs({
  tabs,
  activeId,
  onSelect,
  rightSlot,
  testIdPrefix = 'v40-tab',
}: {
  tabs: V40TabItem[]
  activeId: string
  onSelect: (id: string) => void
  rightSlot?: React.ReactNode
  testIdPrefix?: string
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3 border-b border-[#e2e8f0]">
      <div
        role="tablist"
        className="flex min-w-0 flex-1 items-center gap-4 overflow-x-auto whitespace-nowrap px-0.5 [scrollbar-width:thin]"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeId
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`${testIdPrefix}-${tab.id}`}
              onClick={() => onSelect(tab.id)}
              className={cn(
                'inline-flex h-[39px] shrink-0 items-center gap-1.5 border-b-2 px-1 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
                active
                  ? 'border-[#2563eb] text-[#1d4ed8]'
                  : 'border-transparent text-[#475569] hover:text-[#1d4ed8]'
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-bold tnum',
                  active ? 'bg-blue-50 text-[#1d4ed8]' : 'bg-slate-100 text-slate-600'
                )}>
                  {tab.count}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {rightSlot && <div className="hidden shrink-0 items-center gap-2 pb-1 sm:flex">{rightSlot}</div>}
    </div>
  )
}

export function V40PillToggle<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  testIdPrefix = 'v40-pill',
}: {
  options: Array<{ id: T; label: string; icon?: React.ReactNode }>
  value: T
  onChange: (next: T) => void
  size?: 'xs' | 'sm'
  testIdPrefix?: string
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-0.5 rounded-[7px] border border-[#d6e0ec] bg-white p-0.5">
      {options.map((opt) => {
        const active = opt.id === value
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            data-testid={`${testIdPrefix}-${opt.id}`}
            onClick={() => onChange(opt.id)}
            className={cn(
              'inline-flex items-center gap-1 rounded-[5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
              size === 'xs' ? 'min-h-[26px] px-2 text-[12px]' : 'min-h-[30px] px-2.5 text-[12.5px]',
              active ? 'bg-[#eff6ff] font-semibold text-[#1d4ed8] shadow-[inset_0_0_0_1px_#bfdbfe]' : 'text-[#475569] hover:bg-slate-50 hover:text-[#0f172a]'
            )}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function V40Sparkline({
  points,
  color = '#2563eb',
  width = 64,
  height = 24,
}: {
  points: number[]
  color?: string
  width?: number
  height?: number
}) {
  if (!points || points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const range = max - min || 1
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * (width - 4) + 2
    const y = height - 4 - ((v - min) / range) * (height - 8)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 overflow-visible" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={coords.join(' ')} />
    </svg>
  )
}

export interface V40KpiItem {
  id: string
  label: string
  value: string | number
  caption?: string
  delta?: string
  deltaTone?: 'positive' | 'negative' | 'neutral' | 'warning'
  icon?: React.ReactNode
  iconTone?: 'blue' | 'red' | 'amber' | 'green' | 'purple' | 'slate'
  sparkline?: number[]
  href?: string
  onClick?: () => void
}

const ICON_TONE_CLASS: Record<NonNullable<V40KpiItem['iconTone']>, string> = {
  blue: 'bg-[#eff6ff] text-[#2563eb]',
  red: 'bg-[#fff1f2] text-[#e11d48]',
  amber: 'bg-[#fff7ed] text-[#d97706]',
  green: 'bg-[#ecfdf5] text-[#059669]',
  purple: 'bg-[#f5f3ff] text-[#7c3aed]',
  slate: 'bg-slate-100 text-slate-600',
}

export function V40KpiCard({ item }: { item: V40KpiItem }) {
  const iconCls = ICON_TONE_CLASS[item.iconTone ?? 'blue']
  const body = (
    <div className={cn(
      'v40-card flex h-full flex-col justify-between p-3 transition-colors',
      (item.href || item.onClick) && 'cursor-pointer hover:border-[#93c5fd] hover:bg-[#fafcff]'
    )}>
      <div className="flex items-start gap-2.5">
        {item.icon && (
          <div className={cn('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[7px]', iconCls)}>
            {item.icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-medium text-[#475569]">{item.label}</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-[22px] font-bold leading-none tracking-tight text-[#0f172a] tnum">
              {item.value}
            </span>
            {item.sparkline && item.sparkline.length > 1 && (
              <V40Sparkline points={item.sparkline} color={item.deltaTone === 'negative' ? '#e11d48' : item.deltaTone === 'positive' ? '#059669' : '#2563eb'} />
            )}
          </div>
        </div>
      </div>
      {(item.caption || item.delta) && (
        <div className="mt-2 flex items-center justify-between gap-1 text-[11px] font-medium tnum">
          <span className={cn(
            'truncate',
            item.deltaTone === 'positive' ? 'text-[#059669]' :
            item.deltaTone === 'negative' ? 'text-[#dc2626]' :
            item.deltaTone === 'warning' ? 'text-[#b45309]' : 'text-[#64748b]'
          )}>
            {item.delta ?? item.caption}
          </span>
        </div>
      )}
    </div>
  )

  if (item.href) {
    return <a href={item.href} className="block h-full rounded-[9px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{body}</a>
  }
  if (item.onClick) {
    return <button type="button" onClick={item.onClick} className="block h-full w-full rounded-[9px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{body}</button>
  }
  return body
}

export function V40FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('v40-card mb-3 flex flex-wrap items-center justify-between gap-2 p-2.5', className)}>
      {children}
    </div>
  )
}

export function V40Panel({
  title,
  subtitle,
  rightSlot,
  children,
  className,
  bodyClassName,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  rightSlot?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('v40-card overflow-hidden', className)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold text-[#0f172a] leading-snug">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12px] text-[#64748b]">{subtitle}</p>}
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2 shrink-0">{rightSlot}</div>}
      </header>
      <div className={cn('p-3.5', bodyClassName)}>{children}</div>
    </section>
  )
}
