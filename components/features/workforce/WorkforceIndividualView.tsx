'use client'

import * as React from 'react'
import {
  User,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  BarChart2,
  Info,
  RefreshCw,
  } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { parseWorkforceYearDraft } from '@/lib/workforce/workforcePeriod'
import { useTranslation } from '@/lib/i18n'
import { formatWorkforceDuration } from '@/lib/workforce/workforceDuration'
import {
  workforceService,
  workforceErrorMessage,
  type WorkforcePerformanceSummary,
  type WorkforceRole,
} from '@/lib/services/workforceService'

interface WorkforceIndividualViewProps {
  staffId: string
  role: WorkforceRole
  period: string
  canSelectOtherStaff?: boolean
  availableStaff?: Array<{ id: string; name: string | null }>
  onStaffChange?: (newStaffId: string) => void
  onRoleChange?: (newRole: WorkforceRole) => void
  onPeriodChange?: (newPeriod: string) => void
}

export function WorkforceIndividualView({
  staffId,
  role,
  period,
  canSelectOtherStaff = false,
  onStaffChange,
  onRoleChange,
  onPeriodChange,
}: WorkforceIndividualViewProps) {
  const { toast } = useToast()
  const { language } = useTranslation()
  const en = language === 'en'
  const [yearDraft, setYearDraft] = React.useState(period.slice(0, 4))
  const [staffDraft, setStaffDraft] = React.useState(staffId)
  const [summary, setSummary] = React.useState<WorkforcePerformanceSummary | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const readSequence = React.useRef(0)
  const loadPerformance = React.useCallback(async () => {
    if (!staffId) return
    const sequence = ++readSequence.current
    setSummary(null)
    setLoading(true)
    try {
      setError(null)
      const res = await workforceService.getWorkforcePerformance({
        staffId,
        role,
        period,
      })
      if (sequence !== readSequence.current) return
      setSummary(res.performance)
    } catch (err: unknown) {
      if (sequence !== readSequence.current) return
      setSummary(null)
      const msg = workforceErrorMessage(err)
      setError(msg)
      toast({
        title: en ? 'Could not load individual performance' : 'Không thể tải hiệu suất cá nhân',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      if (sequence === readSequence.current) setLoading(false)
    }
  }, [staffId, role, period, toast, en])
  useShiftChangeRefresh(loadPerformance)

  React.useEffect(() => {
    const generation = readSequence
    const frame = requestAnimationFrame(() => {
      void loadPerformance()
    })
    return () => { cancelAnimationFrame(frame); generation.current++ }
  }, [loadPerformance])

  const roleLabels: Record<WorkforceRole, string> = {
    host: 'Host Livestream',
    support: en ? 'Support' : 'Trợ lý phiên Live',
    technical: en ? 'Technical' : 'Kỹ thuật viên',
  }

  const actualDuration = summary
    ? formatWorkforceDuration(summary.approvedActualSeconds ?? Math.round(summary.approvedActualMinutes * 60), en ? 'en' : 'vi')
    : '—'

  return (
    <div className="space-y-6" data-route-readiness={loading ? 'pending' : error ? 'error' : 'ready'}>
      {/* Filter / Scope Toolbar */}
      <Card className="border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 items-end">
          {canSelectOtherStaff && (
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {en ? 'Staff ID' : 'Nhân sự (Staff ID)'}
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <Input
                  type="text"
                  value={staffDraft}
                  onChange={(e) => setStaffDraft(e.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') onStaffChange?.(staffDraft.trim()) }}
                  aria-label={en ? 'Staff ID' : 'Mã nhân sự'}
                  placeholder={en ? 'Enter staff ID...' : 'Nhập staff_id...'}
                  className="h-8 text-xs font-mono"
                />
                <Button size="sm" variant="outline" onClick={() => onStaffChange?.(staffDraft.trim())}>{en ? 'Apply' : 'Áp dụng'}</Button>
              </div>
            </div>
          )}

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {en ? 'Operational role' : 'Vai trò đánh giá'}
            </label>
            <Select
              value={role}
              onValueChange={(val: WorkforceRole) => onRoleChange?.(val)}
            >
              <SelectTrigger aria-label={en ? 'Operational role' : 'Vai trò vận hành'} className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="host">Host Livestream</SelectItem>
                <SelectItem value="support">{en ? 'Support' : 'Trợ lý phiên Live'}</SelectItem>
                <SelectItem value="technical">{en ? 'Technical' : 'Kỹ thuật viên'}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {en ? 'Period' : 'Kỳ đánh giá'}
            </label>
            <div className="mt-1 flex gap-1">
              <Select value={period.length === 4 ? 'year' : 'month'} onValueChange={(mode) =>
                onPeriodChange?.(mode === 'year' ? period.slice(0, 4) : `${period.slice(0, 4)}-01`)
              }>
                <SelectTrigger aria-label={en ? 'Period mode' : 'Chế độ thời gian'} className="h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">{en ? 'Month' : 'Tháng'}</SelectItem>
                  <SelectItem value="year">{en ? 'Year' : 'Năm'}</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type={period.length === 4 ? 'number' : 'month'}
                aria-label={en ? 'Performance period' : 'Kỳ hiệu suất'}
                min={period.length === 4 ? 1900 : undefined}
                max={period.length === 4 ? 9999 : undefined}
                step={period.length === 4 ? 1 : undefined}
                value={period.length === 4 ? yearDraft : period}
                onChange={(e) => {
                  const value = e.target.value
                  if (period.length === 4) {
                    const parsed = parseWorkforceYearDraft(value)
                    if (parsed) {
                      setYearDraft(parsed.draft)
                      if (parsed.period) onPeriodChange?.(parsed.period)
                    }
                  } else if (/^\d{4}-\d{2}$/u.test(value)) {
                    onPeriodChange?.(value)
                  }
                }}
                onBlur={() => {
                  if (!/^\d{4}$/u.test(yearDraft)) setYearDraft(period.slice(0, 4))
                }}
                className="h-8 min-w-0 text-xs"
              />
            </div>
          </div>

          <div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => loadPerformance()}
              disabled={loading}
              className="h-8 text-xs w-full sm:w-auto"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              {en ? 'Retry / Refresh' : 'Làm mới số liệu'}
            </Button>
          </div>
        </div>
      </Card>

      {/* Main Scorecard */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="animate-pulse border-slate-200 bg-white">
              <CardHeader className="h-10 pb-0" />
              <CardContent className="h-16" />
            </Card>
          ))}
        </div>
      ) : error ? (
        <Card className="border-rose-200 bg-rose-50/50 p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-rose-600" />
          <h3 className="mt-2 text-sm font-semibold text-rose-900">
            {en ? 'Could not show performance data' : 'Không thể hiển thị dữ liệu hiệu suất'}
          </h3>
          <p className="mt-1 text-xs text-rose-600">{error}</p>
          <Button className="mt-3" variant="outline" onClick={() => loadPerformance()}>{en ? 'Retry' : 'Thử lại'}</Button>
        </Card>
      ) : summary && !summary.warning && summary.isComplete && summary.assignedShifts === 0 && summary.verifiedShifts === 0 ? (
        <Card className="border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600" role="status">
          {en ? 'No assigned shifts or approved attendance for this period.' : 'Chưa có ca phân công hoặc chấm công đã duyệt trong kỳ này.'}
        </Card>
      ) : summary ? (
        <div className="space-y-6">
          {/* Header Profile Badge */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-700 font-bold text-lg">
                <User className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {summary.name || summary.staffId}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-500">
                  <span className="font-mono">ID: {summary.staffId}</span>
                  <span>•</span>
                  <span>{en ? 'Role' : 'Vai trò'}: <strong className="text-slate-700">{roleLabels[summary.role]}</strong></span>
                  <span>•</span>
                  <span>{en ? 'Period' : 'Kỳ'}: <strong className="text-slate-700">{period}</strong></span>
                </div>
              </div>
            </div>

            <div>
              {summary.isComplete ? (
                <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 text-xs py-1 px-3">
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                  {en ? 'Attendance record complete' : 'Hồ sơ chấm công hoàn tất'}
                </Badge>
              ) : (
                <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 text-xs py-1 px-3">
                  <AlertTriangle className="h-3.5 w-3.5 mr-1 text-amber-600" />
                  {en ? 'Attendance evidence incomplete' : 'Chưa đầy đủ chứng từ xác minh'}
                </Badge>
              )}
            </div>
          </div>

          {/* 4 Primary KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Card 1: Punctuality */}
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {en ? 'Timeliness' : 'Tỷ lệ đúng giờ'}
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                  <Clock className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tracking-tight text-emerald-700">
                  {summary.punctualityPct !== null
                    ? `${summary.punctualityPct}%`
                    : (en ? 'No data' : 'N/A - Chưa có dữ liệu')}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {en
                    ? `${summary.onTimeAssignments ?? summary.onTimeShifts} on-time assignments / ${summary.lateAssignments ?? summary.lateShifts} late assignments`
                    : `${summary.onTimeAssignments ?? summary.onTimeShifts} phân công đúng giờ / ${summary.lateAssignments ?? summary.lateShifts} phân công đi muộn`}
                </p>
              </CardContent>
            </Card>

            {/* Card 2: Attendance Coverage */}
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {en ? 'Attendance coverage' : 'Bao phủ chấm công'}
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-50 text-blue-600">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tracking-tight text-blue-900">
                  {summary.attendanceCoveragePct !== null
                    ? `${summary.attendanceCoveragePct}%`
                    : (en ? 'No data' : 'N/A - Chưa có dữ liệu')}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {en
                    ? `${summary.verifiedAssignments ?? summary.verifiedShifts}/${summary.assignedAssignments ?? summary.assignedShifts} assignments verified`
                    : `${summary.verifiedAssignments ?? summary.verifiedShifts}/${summary.assignedAssignments ?? summary.assignedShifts} phân công đã xác minh`}
                </p>
              </CardContent>
            </Card>

            {/* Card 3: Actual Hours */}
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {en ? 'Approved actual time' : 'Thời lượng làm thực tế'}
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                  <BarChart2 className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tracking-tight text-slate-900">
                  {(summary.verifiedAssignments ?? summary.verifiedShifts) > 0 ? actualDuration : (en ? 'No approved data' : 'Chưa có dữ liệu duyệt')}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {en
                    ? `${summary.approvedWorkedAssignments ?? summary.approvedWorkedShifts} approved worked assignments (${summary.approvedActualSeconds ?? Math.round(summary.approvedActualMinutes * 60)} seconds)`
                    : `${summary.approvedWorkedAssignments ?? summary.approvedWorkedShifts} phân công đã làm (${summary.approvedActualSeconds ?? Math.round(summary.approvedActualMinutes * 60)} giây)`}
                </p>
              </CardContent>
            </Card>

            {/* Card 4: Known Reliability */}
            <Card className="border-slate-200 bg-white shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {en ? 'Verified reliability' : 'Độ tin cậy xác minh'}
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-purple-50 text-purple-600">
                  <ShieldCheck className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tracking-tight text-purple-900">
                  {summary.knownReliabilityPct !== null
                    ? `${summary.knownReliabilityPct}%`
                    : (en ? 'No data' : 'N/A - Chưa có dữ liệu')}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {en ? `${summary.approvedNoShows} approved no-shows` : `${summary.approvedNoShows} ca xác nhận vắng (No-show)`}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Evidence Integrity Notice */}
          {summary.warning === 'INCOMPLETE_ATTENDANCE_EVIDENCE' && (
            <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {en ? `${summary.unknownAttendanceShifts} assigned shifts have incomplete attendance verification.` : <><strong>Chưa đầy đủ chứng từ xác minh:</strong> Trong tháng có {summary.unknownAttendanceShifts} ca làm việc chưa có dữ liệu chấm công được phê duyệt. Hệ thống không tự động tính là 0 công hoặc vắng mặt; vui lòng hoàn tất chấm công tại mục Chi tiết ca.</>}
              </span>
            </div>
          )}

          {/* Revenue Attribution Gating (Scientific & Honesty rule) */}
          <Card className="border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-start gap-3">
              <Info className="h-5 w-5 shrink-0 text-slate-400 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  {en ? 'Revenue and orders per hour' : 'Chỉ số Doanh thu & Đơn hàng (GMV / Giờ)'}
                </h4>
                <p className="text-xs text-slate-500">
                  {en ? 'No verified direct revenue allocation is available (N/A).' : <>Chưa có dữ liệu phân bổ trực tiếp (<strong>N/A</strong>). Theo tiêu chuẩn vận hành, hệ thống không tự phân bổ chia đều doanh thu của phiên Live cho nhân sự khi chưa có dữ liệu phân bổ phiên được xác nhận chính thức từ quản lý ca.</>}
                </p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  )
}
