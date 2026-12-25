'use client'

import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Calendar,
  ShieldAlert,
  ArrowLeft,
  RefreshCw,
  Download,
} from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { MyPayslipPanel } from '@/components/features/payroll/MyPayslipPanel'
import { useTranslation } from '@/lib/i18n'
import type { User as BusinessUser } from '@/lib/types/database.types'
import { resolveSystemPermission } from '@/lib/permissions'
import { useToast } from '@/components/ui/toast'
import {
  workforceService,
  workforceErrorMessage,
  type PayrollPeriod,
  type PayrollLine,
  type PayrollAudit,
  type CancellationCompensationCase,
  type PayrollAdjustment,
} from '@/lib/services/workforceService'
import { PayrollOverview } from '@/components/features/payroll/PayrollOverview'
import { PayrollPeriodManager } from '@/components/features/payroll/PayrollPeriodManager'
import { PayrollRateManager } from '@/components/features/payroll/PayrollRateManager'
import { PayrollDraftWorkspace } from '@/components/features/payroll/PayrollDraftWorkspace'
import { PayrollAuditTimeline } from '@/components/features/payroll/PayrollAuditTimeline'
import { PayrollRoomRules } from '@/components/features/payroll/PayrollRoomRules'
import { V40PayrollScreen } from '@/components/v40/screens/V40PayrollScreen'
import { V40MyPayslipScreen } from '@/components/v40/screens/V40MyPayslipScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function V40PayrollRouteContent() {
  const searchParams = useSearchParams()
  if (searchParams.get('tab') === 'personal') {
    return <V40MyPayslipScreen />
  }
  return <V40PayrollScreen />
}

export default function PayrollPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="z p27 p-4"><p role="status">Đang tải bảng lương...</p></div>}>
        <V40PayrollRouteContent />
      </React.Suspense>
    )
  }
  return (
    <React.Suspense fallback={<div className="z p27 p-4"><p role="status">Đang tải bảng lương...</p></div>}>
      <PayrollContent />
    </React.Suspense>
  )
}

function PayrollContent() {
  const { translate } = useTranslation()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  // One stable, server-revalidated capability hook across mock/admin/member
  // identity changes. Never unmount its observer before a new actor is verified.
  const { currentUser, loading, error, capabilities, identityKey } = useWorkforceCapabilities()
  if (loading) return <div className="z p27 p-4"><p role="status">{translate('Đang xác minh phiên đăng nhập và quyền truy cập…')}</p></div>
  if (error) return <div className="z p27 p-4"><p role="alert">{translate(error)}</p></div>
  if (!currentUser) return <div className="z p27 p-4"><p role="alert">{translate('Vui lòng đăng nhập.')}</p></div>

  // 1. Direct Personal Payslip request (?tab=personal) - All roles can view their own payslip
  if (tabParam === 'personal') {
    return (
      <div className="space-y-4">
        {resolveSystemPermission(currentUser) === 'admin' && (
          <div className="flex flex-col gap-2 border-b bg-slate-50 px-4 py-2 text-xs sm:flex-row sm:items-center sm:justify-between">
            <span className="text-muted-foreground">{translate('Bạn đang xem Phiếu lương cá nhân dưới tư cách Quản trị viên.')}</span>
            <Button size="sm" variant="outline" onClick={() => router.push('/payroll')}>
              {translate('Chuyển sang Quản lý bảng lương công ty')}
            </Button>
          </div>
        )}
        <MyPayslipPanel key={identityKey ?? currentUser.id} />
      </div>
    )
  }

  // 2. Company Payroll request (/payroll without ?tab=personal) - Admin-only
  if (resolveSystemPermission(currentUser) !== 'admin') {
    if (process.env.NEXT_PUBLIC_FEATURE_MY_PAYSLIP === 'true') {
      return <MyPayslipPanel key={identityKey ?? currentUser.id} />
    }
    return <div className="z p27 p-4"><p role="alert">{translate('Bạn không có quyền truy cập bảng lương (403).')}</p></div>
  }

  if (!capabilities?.payroll) return <div className="z p27 p-4"><p role="status">{translate('Tính năng đang tắt. Vui lòng chờ cấu hình được phê duyệt.')}</p></div>
  return <PayrollWorkspace key={identityKey} currentUser={currentUser} />
}

function PayrollWorkspace({ currentUser }: { currentUser: BusinessUser }) {
  const { language } = useTranslation()
  const en = language === 'en'
  const permission = resolveSystemPermission(currentUser)
  const { toast } = useToast()

  const [activeTab, setActiveTab] = React.useState<'workspace' | 'periods' | 'rates' | 'room_rules'>('periods')
  const [selectedPeriod, setSelectedPeriod] = React.useState<PayrollPeriod | null>(null)
  const [lines, setLines] = React.useState<PayrollLine[]>([])
  const [audit, setAudit] = React.useState<PayrollAudit[]>([])
  const [compensationCases,setCompensationCases]=React.useState<CancellationCompensationCase[]>([])
  const [compensationAdjustments,setCompensationAdjustments]=React.useState<PayrollAdjustment[]>([])
  const [compensationAvailable,setCompensationAvailable]=React.useState(false)
  const [loadingDetails, setLoadingDetails] = React.useState(false)

  // Load period details whenever selectedPeriod changes
  const readSequence = React.useRef(0)
  const [readError, setReadError] = React.useState<string | null>(null)
  const loadPeriodDetails = React.useCallback(async (periodId: string) => {
    const sequence = ++readSequence.current
    setLines([])
    setAudit([])
    setCompensationCases([])
    setCompensationAdjustments([])
    setCompensationAvailable(false)
    setReadError(null)
    setLoadingDetails(true)
    try {
      const res = await workforceService.getPeriod(periodId)
      if (sequence !== readSequence.current) return
      setSelectedPeriod(res.period)
      setLines(res.lines)
      setAudit(res.audit)
      setCompensationCases(res.compensation_cases??[])
      setCompensationAdjustments(res.compensation_adjustments??[])
      setCompensationAvailable(res.compensation_available===true)
    } catch (err: unknown) {
      if (sequence !== readSequence.current) return
      setReadError(workforceErrorMessage(err))
      toast({
        title: 'Không thể tải chi tiết chu kỳ lương',
        description: workforceErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      if (sequence === readSequence.current) setLoadingDetails(false)
    }
  }, [toast])

  React.useEffect(() => {
    const generation = readSequence
    let frame: number | undefined
    if (selectedPeriod?.id) {
      frame = requestAnimationFrame(() => {
        void loadPeriodDetails(selectedPeriod.id)
      })
    }
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      generation.current++
    }
  }, [selectedPeriod?.id, loadPeriodDetails])

  // RBAC Boundary: Strict Admin only
  if (permission !== 'admin') {
    return (
      <div className="z p27 p-4">
        <section className="zp border-rose-200 bg-rose-50/50 p-8 text-center max-w-lg mx-auto mt-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900">
            Quyền truy cập bị từ chối (403 Forbidden)
          </h2>
          <p className="mt-2 text-xs text-slate-600 leading-relaxed">
            Mô-đun Quản lý Bảng lương và Khung đơn giá chỉ dành riêng cho <strong>Quản trị viên (Admin)</strong>. Trưởng nhóm và Thành viên không có quyền truy cập dữ liệu tài chính nhạy cảm này.
          </p>
          <div className="mt-6">
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.history.back()}
              className="text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
              Quay lại trang trước
            </Button>
          </div>
        </section>
      </div>
    )
  }

  const activeLines = lines.filter(l => !l.voided_at)
  const grossTotal = activeLines.reduce((sum, l) => sum + (Number(l.gross_vnd ?? 0) || 0), 0)
  const netTotal = activeLines.reduce((sum, l) => sum + (Number(l.net_vnd ?? 0) || 0), 0)
  const otMinTotal = activeLines.reduce((sum, l) => sum + (Number(l.overtime_minutes ?? 0) || 0), 0)
  const adjTotal = activeLines.reduce((sum, l) => sum + (Number(l.adjustment_vnd ?? 0) || 0), 0)
  const compTotal = compensationAdjustments.reduce((sum, a) => sum + (Number(a.amount_vnd ?? 0) || 0), 0)
  const uniqueStaff = new Set(activeLines.map(l => l.staff_id)).size
  const totalActualMin = activeLines.reduce((sum, l) => sum + (Number(l.actual_minutes ?? 0) || 0), 0)
  const totalPayableMin = activeLines.reduce((sum, l) => sum + (Number(l.payable_minutes ?? 0) || 0), 0)
  const holdCount = compensationCases.filter(c => c.state === 'pending_admin_confirmation').length
  const fmtVnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} ₫`
  const fmtHours = (min: number) => `${Math.floor(min / 60)}g ${String(Math.round(min % 60)).padStart(2, '0')}p`

  return (
    <div className="z long-exempt12 hr25 ada-payroll-page min-w-0">
      <div className="p27">
        <div className="zhead">
          <h1>Bảng lương</h1>
          <div className="zactions">
            <button type="button" className="zb" onClick={() => setActiveTab('workspace')}>Đối soát lương</button>
            <button type="button" className="zb pri" onClick={() => setActiveTab('periods')}>＋ Kỳ lương</button>
            {selectedPeriod?.status === 'locked' && (
              <button
                type="button"
                className="zb"
                onClick={() => void workforceService.downloadCsv(selectedPeriod.id).catch(err => toast({ title: 'Không thể tải CSV', description: workforceErrorMessage(err), variant: 'destructive' }))}
              >
                <Download aria-hidden="true" /> Xuất CSV
              </button>
            )}
            <a href="/payroll?tab=personal" className="zb">Phiếu lương của tôi</a>
            {selectedPeriod && (
              <button type="button" className="zb" onClick={() => loadPeriodDetails(selectedPeriod.id)} disabled={loadingDetails}>
                <RefreshCw className={loadingDetails ? 'animate-spin' : ''} aria-hidden="true" /> Làm mới
              </button>
            )}
          </div>
        </div>

        {readError && <p role="alert" className="zn text-red-700">{readError}</p>}

        <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as typeof activeTab)} className="w-full min-w-0 max-w-full space-y-4">
          <div className="p27tabs">
            <TabsList className="ztabs w-full justify-start rounded-none bg-transparent p-0 group-data-[orientation=horizontal]/tabs:h-auto" aria-label={en ? 'Payroll views' : 'Các mục bảng lương'}>
              <TabsTrigger value="periods" className={activeTab === 'periods' ? 'zb on' : 'zb'}>{en ? 'Payroll periods' : 'Danh sách chu kỳ lương'}</TabsTrigger>
              <TabsTrigger value="workspace" className={activeTab === 'workspace' ? 'zb on' : 'zb'}>{en ? 'Reconciliation workspace' : 'Không gian đối soát'}</TabsTrigger>
              <TabsTrigger value="rates" className={activeTab === 'rates' ? 'zb on' : 'zb'}>{en ? 'Salary bands and rates' : 'Khung lương & Đơn giá'}</TabsTrigger>
              <TabsTrigger value="room_rules" className={activeTab === 'room_rules' ? 'zb on' : 'zb'}>{en ? 'Room rules and violations' : 'Nội quy & Case vi phạm'}</TabsTrigger>
            </TabsList>
          </div>

          <div className="p27stamp">
            <span className={`zt ${selectedPeriod?.status === 'locked' ? 'green' : 'amber'}`}>
              {selectedPeriod ? `${selectedPeriod.period_start} – ${selectedPeriod.period_end} (${selectedPeriod.status})` : 'Xem trước'}
            </span>
            <span>{selectedPeriod ? 'Dữ liệu tính từ kỳ lương đang chọn trên máy chủ.' : 'Chọn hoặc tạo kỳ để lưu và phê duyệt bảng lương.'}</span>
          </div>

          <div className="p27kpis">
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Lương gộp</span><strong>{fmtVnd(grossTotal)}</strong><small>Dòng còn hiệu lực</small></button>
            <button type="button" className="p27kpi green" onClick={() => setActiveTab('workspace')}><span>Thực lĩnh</span><strong>{fmtVnd(netTotal)}</strong><small>Tạm tính theo dòng hiện có</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Giờ OT</span><strong>{fmtHours(otMinTotal)}</strong><small>OT đã duyệt</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Điều chỉnh</span><strong>{fmtVnd(adjTotal)}</strong><small>Có căn cứ riêng</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Hỗ trợ hủy ca</span><strong>{fmtVnd(compTotal)}</strong><small>Admin đã xác nhận</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Nhân sự</span><strong>{uniqueStaff}</strong><small>{lines.length} dòng lương</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Giờ thực tế</span><strong>{fmtHours(totalActualMin)}</strong><small>Đã đưa vào dòng</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('workspace')}><span>Giờ tính lương</span><strong>{fmtHours(totalPayableMin)}</strong><small>Không lấy giờ lịch</small></button>
            <button type="button" className="p27kpi" onClick={() => setActiveTab('periods')}><span>Trạng thái kỳ</span><strong>{selectedPeriod ? selectedPeriod.status : '—'}</strong><small>Chu kỳ đang chọn</small></button>
            <button type="button" className="p27kpi amber" onClick={() => setActiveTab('room_rules')}><span>Ngoại lệ / Hold</span><strong>{holdCount}</strong><small>{compensationCases.length} hồ sơ hỗ trợ</small></button>
          </div>

        {/* WORKSPACE TAB */}
        <TabsContent value="workspace" className="w-full min-w-0 max-w-full space-y-6 mt-0">
          <PayrollOverview
            period={selectedPeriod}
            lines={lines}
            compensationAdjustments={compensationAdjustments}
            loading={loadingDetails}
          />

          {selectedPeriod ? (
            <>
              {!loadingDetails && !readError && <PayrollDraftWorkspace
                period={selectedPeriod}
                lines={lines}
                compensationCases={compensationAvailable?compensationCases:[]}
                currentUserId={currentUser?.id}
                currentUserRole={permission}
                audit={audit}
                onRefresh={() => loadPeriodDetails(selectedPeriod.id)}
              />}

              <PayrollAuditTimeline audit={audit} />
            </>
          ) : (
            <section className="zp p-8 text-center">
              <Calendar className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm text-slate-600">
                Hãy chuyển sang tab <strong>&ldquo;Danh sách chu kỳ lương&rdquo;</strong> để chọn một chu kỳ đang xử lý.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActiveTab('periods')}
                className="mt-4 text-xs"
              >
                Mở danh sách chu kỳ
              </Button>
            </section>
          )}
        </TabsContent>

        {/* PERIODS TAB */}
        <TabsContent value="periods" className="w-full min-w-0 max-w-full mt-0">
          <PayrollPeriodManager
            selectedPeriodId={selectedPeriod?.id || null}
            onSelectPeriod={(period) => {
              setSelectedPeriod(period)
              setActiveTab('workspace')
            }}
          />
        </TabsContent>

        {/* RATES TAB */}
        <TabsContent value="rates" className="w-full min-w-0 max-w-full mt-0">
          <PayrollRateManager />
        </TabsContent>

        {/* READ-ONLY POLICY CASE REVIEW: NO AUTOMATIC PAYROLL DEDUCTIONS */}
        <TabsContent value="room_rules" className="w-full min-w-0 max-w-full mt-0">
          <PayrollRoomRules period={selectedPeriod} />
        </TabsContent>
      </Tabs>
      </div>
    </div>
  )
}
