'use client'

import * as React from 'react'
import { ResponsiveContainer } from 'recharts'
import { cn } from '@/lib/utils'

export function V40ChartCard({
  title,
  subtitle,
  controls,
  empty,
  emptyLabel = 'Chưa có dữ liệu đồng bộ cho biểu đồ này.',
  tableView,
  height = 220,
  children,
  className,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  controls?: React.ReactNode
  empty?: boolean
  emptyLabel?: string
  tableView?: React.ReactNode
  height?: number
  children: React.ReactNode
  className?: string
}) {
  const [showTable, setShowTable] = React.useState(false)

  return (
    <section className={cn('v40-card flex flex-col overflow-hidden p-3.5', className)}>
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[13.5px] font-bold text-[#0f172a]">{title}</h3>
          {subtitle && <p className="mt-0.5 truncate text-[11.5px] text-[#64748b]">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {controls}
          {tableView && (
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              className="rounded-[5px] border border-[#d6e0ec] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#334155] hover:bg-slate-50"
            >
              {showTable ? 'Biểu đồ' : 'Bảng'}
            </button>
          )}
        </div>
      </div>

      {showTable && tableView ? (
        <div className="v40-table-scroll max-h-[240px]">{tableView}</div>
      ) : empty ? (
        <div className="flex items-center justify-center rounded-[7px] border border-dashed border-[#d6e0ec] bg-[#f8fafc] px-4 py-8 text-center text-[12.5px] text-[#64748b]" style={{ minHeight: height }}>
          {emptyLabel}
        </div>
      ) : (
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer width="100%" height="100%">
            {children as React.ReactElement}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}
