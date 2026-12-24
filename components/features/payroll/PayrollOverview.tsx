'use client'

import * as React from 'react'
import {
  Clock,
  Banknote,
  DollarSign,
  SlidersHorizontal,
  CheckCircle2,
  AlertTriangle,
  Lock,
  UserCheck,
  FileCheck,
  Calendar,
  Info,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils/currency'
import type { PayrollPeriod, PayrollLine, PayrollAdjustment } from '@/lib/services/workforceService'

interface PayrollOverviewProps {
  period: PayrollPeriod | null
  lines: PayrollLine[]
  compensationAdjustments?:PayrollAdjustment[]
  loading?: boolean
}

export function PayrollOverview({ period, lines, compensationAdjustments = [], loading = false }: PayrollOverviewProps) {
  const activeLines = React.useMemo(() => lines.filter(l => !l.voided_at), [lines])
  const voidedLines = React.useMemo(() => lines.filter(l => Boolean(l.voided_at)), [lines])

  const totals = React.useMemo(() => {
    let totalSeconds = 0
    let totalGross = 0
    let totalAdjustment = 0
    let totalNet = 0

    for (const line of activeLines) {
      totalSeconds += line.payable_seconds ?? line.payable_minutes*60
      totalGross += line.gross_vnd
      totalAdjustment += line.adjustment_vnd
      totalNet += line.net_vnd
    }

    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor(totalSeconds%3600/60)
    const seconds = totalSeconds%60

    const compensationTotal=compensationAdjustments.reduce((sum,row)=>sum+row.amount_vnd,0)
    totalAdjustment+=compensationTotal
    totalNet+=compensationTotal
    return {
      totalSeconds,
      hours,
      minutes,
      seconds,
      totalGross,
      totalAdjustment,
      totalNet,
    }
  }, [activeLines,compensationAdjustments])

  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <section key={i} className="zp animate-pulse border-slate-200 bg-white">
            <div className="flex flex-row items-center justify-between pb-2">
              <div className="h-4 w-24 rounded bg-slate-200" />
              <div className="h-6 w-6 rounded-full bg-slate-200" />
            </div>
            <div>
              <div className="h-8 w-32 rounded bg-slate-200" />
              <div className="mt-2 h-3 w-40 rounded bg-slate-200" />
            </div>
          </section>
        ))}
      </div>
    )
  }

  if (!period) {
    return (
      <section className="zp border-dashed border-slate-300 bg-slate-50/50 p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600">
          <Calendar className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-800">Chưa chọn chu kỳ lương</h3>
        <p className="mt-1 text-sm text-slate-500">
          Vui lòng chọn một chu kỳ lương từ danh sách bên dưới hoặc tạo chu kỳ mới để quản lý.
        </p>
      </section>
    )
  }

  const statusConfig: Record<
    PayrollPeriod['status'],
    { label: string; badgeClass: string; icon: React.ReactNode }
  > = {
    draft: {
      label: 'Bản nháp (Draft)',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
      icon: <FileCheck className="h-3.5 w-3.5 mr-1 text-slate-600" />,
    },
    reviewed: {
      label: 'Đã rà soát (Reviewed)',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
      icon: <UserCheck className="h-3.5 w-3.5 mr-1 text-amber-600" />,
    },
    confirmed: {
      label: 'Đã xác nhận (Confirmed)',
      badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
      icon: <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-indigo-600" />,
    },
    payroll_ready: {
      label: 'Sẵn sàng thanh toán (Ready)',
      badgeClass: 'bg-purple-50 text-purple-800 border-purple-300',
      icon: <DollarSign className="h-3.5 w-3.5 mr-1 text-purple-600" />,
    },
    locked: {
      label: 'Đã khóa sổ (Locked)',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
      icon: <Lock className="h-3.5 w-3.5 mr-1 text-emerald-600" />,
    },
  }

  const currentStatus = statusConfig[period.status]

  return (
    <div className="space-y-4">
      {/* Active Period Banner */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white font-semibold">
            <Banknote className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="w-full text-base font-bold text-slate-900 sm:w-auto">
                Chu kỳ: {period.period_start} → {period.period_end}
              </h2>
              <Badge variant="outline" className={currentStatus.badgeClass}>
                <span className="flex items-center">
                  {currentStatus.icon}
                  {currentStatus.label}
                </span>
              </Badge>
              <Badge variant="secondary" className="text-xs">
                Rev #{period.revision}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 [overflow-wrap:anywhere]">
              Mã chu kỳ: <span className="font-mono text-slate-700">{period.id}</span>
              {period.created_by && (
                <span className="ml-2">
                  • Người tạo: <span className="font-medium text-slate-700">{period.created_by}</span>
                </span>
              )}
              {period.reviewed_by && (
                <span className="ml-2">
                  • Người rà soát: <span className="font-medium text-slate-700">{period.reviewed_by}</span>
                </span>
              )}
              {period.confirmed_by && (
                <span className="ml-2">
                  • Người xác nhận: <span className="font-medium text-slate-700">{period.confirmed_by}</span>
                </span>
              )}
              {period.locked_by && (
                <span className="ml-2">
                  • Khóa bởi: <span className="font-medium text-slate-700">{period.locked_by}</span> (
                  {new Date(period.locked_at || '').toLocaleDateString('vi-VN')})
                </span>
              )}
            </p>
          </div>
        </div>

        {period.status === 'locked' && (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-md border border-emerald-200">
            <Lock className="h-4 w-4" />
            <span>Sổ lương đã khóa — Không thể chỉnh sửa</span>
          </div>
        )}
      </div>

      {/* V40 KPI Cards */}
      <div className="p27kpis grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="p27kpi">
          <div className="flex items-center justify-between"><span>Thời lượng tính lương</span><Clock className="h-4 w-4 text-blue-600" /></div>
          <b>{`${totals.hours}h ${totals.minutes}p ${totals.seconds}s`}</b>
          <small>{`${activeLines.length} phân đoạn ca đã đối soát (${totals.totalSeconds.toLocaleString()} giây)`}</small>
        </div>
        <div className="p27kpi">
          <div className="flex items-center justify-between"><span>Tổng lương gộp</span><DollarSign className="h-4 w-4 text-purple-600" /></div>
          <b>{formatCurrency(totals.totalGross)}</b>
          <small>Đơn giá theo giờ + hệ số tăng ca được duyệt</small>
        </div>
        <div className="p27kpi">
          <div className="flex items-center justify-between"><span>Điều chỉnh có lý do</span><SlidersHorizontal className="h-4 w-4 text-amber-600" /></div>
          <b>{`${totals.totalAdjustment > 0 ? '+' : ''}${formatCurrency(totals.totalAdjustment)}`}</b>
          <small>Kèm lý do giải trình & phê duyệt độc lập</small>
        </div>
        <div className="p27kpi green">
          <div className="flex items-center justify-between"><span>Tổng thực lĩnh (Net)</span><Banknote className="h-4 w-4 text-emerald-600" /></div>
          <b>{formatCurrency(totals.totalNet)}</b>
          <small>Lương gộp + Điều chỉnh sau thẩm định</small>
        </div>
      </div>

      {activeLines.length > 0 && (
        <section className="zp space-y-3" data-testid="payroll-v40-role-breakdown">
          <div>
            <h3 className="text-sm font-semibold">Cơ cấu chi phí theo vai trò vận hành</h3>
            <p className="text-xs text-[#64748b]">Tổng hợp theo dòng lương hợp lệ (chưa voided) trong chu kỳ đang chọn</p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {([
              { role: 'host', label: 'Host Livestream' },
              { role: 'support', label: 'Trợ live (Support)' },
              { role: 'technical', label: 'Kỹ thuật (Technical)' },
            ] as const).map(item => {
              const roleLines = activeLines.filter(l => l.operational_role === item.role)
              const roleNet = roleLines.reduce((sum, l) => sum + l.net_vnd, 0)
              const pct = totals.totalNet > 0 ? Math.round((roleNet / totals.totalNet) * 100) : 0
              return (
                <div key={item.role} className="rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-3">
                  <div className="flex items-center justify-between text-[12px] font-semibold text-[#0f172a]">
                    <span>{item.label}</span>
                    <span className="tnum text-[#2563eb]">{pct}%</span>
                  </div>
                  <div className="mt-1 text-[16px] font-bold text-[#0f172a] tnum">{formatCurrency(roleNet)}</div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div className="h-full rounded-full bg-[#2563eb]" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748b] tnum">{roleLines.length} dòng lương</div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Warnings & Notices */}
      {voidedLines.length > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Có <strong>{voidedLines.length}</strong> dòng lương đã bị vô hiệu hóa (terminal void) trong chu kỳ này. Các dòng này được lưu vết kiểm toán đầy đủ nhưng không được tính vào tổng thanh toán.
          </span>
        </div>
      )}

      {activeLines.length === 0 && (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-800">
          <Info className="h-4 w-4 shrink-0 text-blue-600" />
          <span>
            Chu kỳ hiện chưa có phân đoạn làm việc nào. Chọn <strong>&ldquo;Chuẩn bị dòng lương&rdquo;</strong> trong không gian nháp bên dưới để thêm các ca đã được chấm công và phê duyệt.
          </span>
        </div>
      )}
    </div>
  )
}
