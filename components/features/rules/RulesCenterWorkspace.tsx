'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { BookOpenCheck, CheckCircle2, ExternalLink, Filter, History, Lock, ShieldCheck } from 'lucide-react'
import { PageHeader, PageHeaderContent, PageShell } from '@/components/ui/archetypes'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { resolveSystemPermission } from '@/lib/permissions'
import {
  OPS_RULE_CATALOG,
  OPS_RULE_GROUPS,
  type OpsRuleDefinition,
  type RuleCapabilityKind,
  type RuleGroupId,
} from '@/lib/rules/v40RuleCatalog'
import type { RuleGuidanceStatus, RuleReviewState } from '@/lib/rules/v40RuleSchemas'
import { cn } from '@/lib/utils'

interface RuleReviewRow {
  rule_id: string
  review_state: RuleReviewState
  note: string | null
  updated_by: string
  updated_at: string
  version: number
}

interface RuleGuidanceRow {
  id: string
  rule_id: string
  brand_id: string | null
  platform_id: string | null
  campaign_id: string | null
  title: string
  body: string
  status: RuleGuidanceStatus
  effective_from: string | null
  effective_until: string | null
  revision: number
  reason: string
  created_by: string
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

interface RuleEventRow {
  id: string
  rule_id: string
  guidance_id: string | null
  actor_id: string
  action: string
  reason: string
  created_at: string
}

interface RulesPaginationMeta {
  limit: number
  offset: number
  total: number
  hasMore: boolean
}

interface RulesPayload {
  reviews: RuleReviewRow[]
  guidance: RuleGuidanceRow[]
  events: RuleEventRow[]
  operationalSettings: Record<string, unknown> | null
  brands: Array<{ id: string; name: string }>
  platforms: Array<{ id: string; name: string }>
  campaigns: Array<{ id: string; name: string; brand_id: string; platform_ids?: string[] }>
  canEditReviews: boolean
  canApproveGuidance: boolean
  pagination?: {
    guidance?: RulesPaginationMeta
    events?: RulesPaginationMeta
  }
}

type RulesTab = 'catalog' | 'attendance' | 'sources' | 'records' | 'versions' | 'analysis'
const VALID_TABS: readonly RulesTab[] = ['catalog', 'attendance', 'sources', 'records', 'versions', 'analysis']

const CAPABILITY_BADGE: Record<RuleCapabilityKind, { vi: string; en: string; cls: string }> = {
  engine: { vi: 'Thực thi qua Cài đặt & Server', en: 'Enforced via Settings & Server', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  managed: { vi: 'Có luồng nghiệp vụ liên quan', en: 'Linked Operational Workflow', cls: 'border-blue-200 bg-blue-50 text-blue-800' },
  reference: { vi: 'Hướng dẫn tham chiếu', en: 'Reference Guidance', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
}

const REVIEW_BADGE: Record<RuleReviewState, { vi: string; en: string; cls: string }> = {
  unclassified: { vi: 'Chưa phân loại', en: 'Unclassified', cls: 'border-slate-200 bg-slate-50 text-slate-700' },
  review: { vi: 'Cần xác minh', en: 'Needs verification', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  mapped: { vi: 'Đã đối chiếu', en: 'Reviewed', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  gap: { vi: 'Cần bổ sung', en: 'Gap recorded', cls: 'border-red-200 bg-red-50 text-red-800' },
}

export function RulesCenterWorkspace() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { language } = useTranslation()
  const { toast } = useToast()

  const permission = resolveSystemPermission(currentUser)
  const canAccess = permission === 'admin' || permission === 'leader'
  const isAdmin = permission === 'admin'

  const urlTab = searchParams.get('tab') as RulesTab | null
  const activeTab: RulesTab = urlTab && VALID_TABS.includes(urlTab) ? urlTab : 'catalog'

  const [data, setData] = React.useState<RulesPayload | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)

  const [search, setSearch] = React.useState('')
  const [groupFilter, setGroupFilter] = React.useState<'all' | RuleGroupId>('all')
  const [capFilter, setCapFilter] = React.useState<'all' | RuleCapabilityKind>('all')
  const [reviewFilter, setReviewFilter] = React.useState<'all' | RuleReviewState>('all')
  const [selectedRuleId, setSelectedRuleId] = React.useState<string>(searchParams.get('rule') || 'QT-01')

  const [reviewStateDraft, setReviewStateDraft] = React.useState<RuleReviewState>('unclassified')
  const [reviewNoteDraft, setReviewNoteDraft] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const [guidanceTitle, setGuidanceTitle] = React.useState('')
  const [guidanceBody, setGuidanceBody] = React.useState('')
  const [guidanceBrandId, setGuidanceBrandId] = React.useState<string>('__global__')
  const [guidanceReason, setGuidanceReason] = React.useState('')
  const [recordStatusFilter, setRecordStatusFilter] = React.useState<'all' | RuleGuidanceStatus>('all')

  const [guidanceOffset, setGuidanceOffset] = React.useState(0)
  const [eventsOffset, setEventsOffset] = React.useState(0)

  const loadRules = React.useCallback(async () => {
    if (!canAccess) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError(null)
    try {
      const qs = new URLSearchParams({
        guidanceLimit: '25',
        guidanceOffset: String(guidanceOffset),
        eventsLimit: '25',
        eventsOffset: String(eventsOffset),
      })
      const res = await fetch(`/api/rules?${qs.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.code || `HTTP_${res.status}`)
      }
      setData(json.data as RulesPayload)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'RULE_LOAD_FAILED')
    } finally {
      setLoading(false)
    }
  }, [canAccess, guidanceOffset, eventsOffset])

  React.useEffect(() => {
    if (userLoading) return
    const frame = requestAnimationFrame(() => { void loadRules() })
    return () => cancelAnimationFrame(frame)
  }, [userLoading, loadRules])

  const reviewByRuleId = React.useMemo(() => {
    const map = new Map<string, RuleReviewRow>()
    for (const r of data?.reviews ?? []) map.set(r.rule_id, r)
    return map
  }, [data?.reviews])

  const selectedRule: OpsRuleDefinition | undefined = React.useMemo(
    () => OPS_RULE_CATALOG.find((r) => r.id === selectedRuleId) ?? OPS_RULE_CATALOG[0],
    [selectedRuleId],
  )

  const selectRule = (ruleId: string) => {
    setSelectedRuleId(ruleId)
    const existing = reviewByRuleId.get(ruleId)
    setReviewStateDraft(existing?.review_state ?? 'unclassified')
    setReviewNoteDraft(existing?.note ?? '')
  }

  const filteredRules = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return OPS_RULE_CATALOG.filter((rule) => {
      if (groupFilter !== 'all' && rule.group !== groupFilter) return false
      if (capFilter !== 'all' && rule.capability !== capFilter) return false
      const revState = reviewByRuleId.get(rule.id)?.review_state ?? 'unclassified'
      if (reviewFilter !== 'all' && revState !== reviewFilter) return false
      if (q) {
        const hay = `${rule.id} ${rule.title} ${rule.titleEn} ${rule.body} ${rule.bodyEn}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [search, groupFilter, capFilter, reviewFilter, reviewByRuleId])

  const setTab = (tab: RulesTab) => {
    const next = new URLSearchParams(searchParams.toString())
    next.set('tab', tab)
    router.replace(`/rules?${next.toString()}`, { scroll: false })
  }

  async function postRuleCommand(body: { operation: string; payload: Record<string, unknown> }, successMessage: string) {
    setSaving(true)
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `v40-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      const res = await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: body.operation,
          payload: { ...body.payload, idempotency_key: idempotencyKey },
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.code || `HTTP_${res.status}`)
      }
      toast({ title: successMessage })
      await loadRules()
      return true
    } catch (err) {
      toast({
        title: language === 'vi' ? 'Không thể lưu thay đổi quy tắc' : 'Rule mutation failed',
        description: err instanceof Error ? err.message : 'UNKNOWN_ERROR',
        variant: 'destructive',
      })
      return false
    } finally {
      setSaving(false)
    }
  }

  if (userLoading) {
    return (
      <PageShell archetype="configuration">
        <p className="text-sm text-muted-foreground">{language === 'vi' ? 'Đang tải Trung tâm Quy tắc vận hành…' : 'Loading Operations Rule Center…'}</p>
      </PageShell>
    )
  }

  if (!canAccess) {
    return (
      <PageShell archetype="configuration">
        <Card data-testid="rules-restricted-banner" className="border-amber-200 bg-amber-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-amber-700" />
              {language === 'vi' ? 'Quyền truy cập bị giới hạn' : 'Restricted Access'}
            </CardTitle>
            <CardDescription>
              {language === 'vi'
                ? 'Trung tâm Quy tắc vận hành dành cho Admin và Leader quản lý phạm vi được cấp. Thành viên có thể xem nội quy phòng live tham chiếu tại Phiếu lương.'
                : 'Operations Rule Center requires Admin or Leader access. Members can view reference room policies under Personal Payslip.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/payroll?tab=personal" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {language === 'vi' ? 'Mở Phiếu lương & Nội quy' : 'Open Personal Payslip'}
            </Link>
            <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {language === 'vi' ? 'Quay lại Tổng quan' : 'Return to Dashboard'}
            </Link>
          </CardContent>
        </Card>
      </PageShell>
    )
  }

  const brandName = (id: string | null) =>
    !id ? (language === 'vi' ? 'Toàn hệ thống' : 'All brands') : data?.brands.find((b) => b.id === id)?.name ?? id

  const existingReview = selectedRule ? reviewByRuleId.get(selectedRule.id) : undefined
  const selectedGuidance = (data?.guidance ?? []).filter((g) => g.rule_id === selectedRule?.id)
  const reviewCounts = {
    mapped: OPS_RULE_CATALOG.filter((r) => (reviewByRuleId.get(r.id)?.review_state ?? 'unclassified') === 'mapped').length,
    review: OPS_RULE_CATALOG.filter((r) => (reviewByRuleId.get(r.id)?.review_state ?? 'unclassified') === 'review').length,
    gap: OPS_RULE_CATALOG.filter((r) => (reviewByRuleId.get(r.id)?.review_state ?? 'unclassified') === 'gap').length,
    unclassified: OPS_RULE_CATALOG.filter((r) => (reviewByRuleId.get(r.id)?.review_state ?? 'unclassified') === 'unclassified').length,
  }

  return (
    <PageShell archetype="configuration" data-testid="rules-center-workspace">
      <PageHeader>
        <PageHeaderContent>
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-blue-600" />
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">
              {language === 'vi' ? 'Trung tâm Quy tắc vận hành' : 'Operations Rule Center'}
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            {language === 'vi'
              ? 'Đối chiếu 71 quy tắc QT-01..QT-71 giữa thiết lập máy chủ được thực thi và hướng dẫn tham chiếu theo phạm vi.'
              : 'Reconcile all 71 rules (QT-01..QT-71) between server-enforced settings and scoped operational guidance.'}
          </p>
        </PageHeaderContent>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/settings?tab=system" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            {language === 'vi' ? 'Cài đặt hệ thống' : 'System Settings'}
          </Link>
          <Link href="/resources" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {language === 'vi' ? 'Điều phối Studio' : 'Studio Coordinator'}
          </Link>
          <Link href="/notifications" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {language === 'vi' ? 'Thông báo' : 'Notifications'}
          </Link>
          {isAdmin && (
            <>
              <Link href="/audit" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {language === 'vi' ? 'Kiểm toán' : 'Audit Log'}
              </Link>
              <Link href="/maintenance" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {language === 'vi' ? 'Bảo trì hệ thống' : 'Maintenance'}
              </Link>
            </>
          )}
        </div>
      </PageHeader>

      {loadError && (
        <Card className="mb-4 border-red-200 bg-red-50/40">
          <CardContent className="flex items-center justify-between gap-3 py-3 text-sm text-red-800">
            <span>{language === 'vi' ? `Không tải được dữ liệu quy tắc: ${loadError}` : `Failed loading rules: ${loadError}`}</span>
            <Button size="sm" variant="outline" onClick={() => void loadRules()}>
              {language === 'vi' ? 'Thử lại' : 'Retry'}
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={(v) => setTab(v as RulesTab)} className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="flex h-auto w-max flex-nowrap justify-start gap-1 rounded-[9px] border border-[#e2e8f0] bg-white p-1">
            <TabsTrigger value="catalog" data-testid="rules-tab-catalog">{language === 'vi' ? 'Quy tắc (71)' : 'Catalog (71)'}</TabsTrigger>
            <TabsTrigger value="attendance" data-testid="rules-tab-attendance">{language === 'vi' ? 'Chấm công' : 'Attendance'}</TabsTrigger>
            <TabsTrigger value="sources" data-testid="rules-tab-sources">{language === 'vi' ? 'Nguồn lịch' : 'Schedule sources'}</TabsTrigger>
            <TabsTrigger value="records" data-testid="rules-tab-records">{language === 'vi' ? 'Hướng dẫn & Ngoại lệ' : 'Guidance & Exceptions'}</TabsTrigger>
            <TabsTrigger value="versions" data-testid="rules-tab-versions">{language === 'vi' ? 'Phiên bản' : 'Versions'}</TabsTrigger>
            <TabsTrigger value="analysis" data-testid="rules-tab-analysis">{language === 'vi' ? 'Phân tích' : 'Analytics'}</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="catalog" className="space-y-4">
          <Card className="v40-card">
            <CardContent className="grid gap-3 pt-4 md:grid-cols-4">
              <Input
                data-testid="rules-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={language === 'vi' ? 'Tìm mã QT, tên hoặc nội dung…' : 'Search rule ID, title or text…'}
              />
              <Select value={groupFilter} onValueChange={(v) => setGroupFilter(v as 'all' | RuleGroupId)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{language === 'vi' ? 'Tất cả nhóm (71)' : 'All groups (71)'}</SelectItem>
                  {OPS_RULE_GROUPS.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{language === 'vi' ? g.vi : g.en}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={capFilter} onValueChange={(v) => setCapFilter(v as 'all' | RuleCapabilityKind)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{language === 'vi' ? 'Tất cả loại thực thi' : 'All enforcement kinds'}</SelectItem>
                  <SelectItem value="engine">{language === 'vi' ? CAPABILITY_BADGE.engine.vi : CAPABILITY_BADGE.engine.en}</SelectItem>
                  <SelectItem value="managed">{language === 'vi' ? CAPABILITY_BADGE.managed.vi : CAPABILITY_BADGE.managed.en}</SelectItem>
                  <SelectItem value="reference">{language === 'vi' ? CAPABILITY_BADGE.reference.vi : CAPABILITY_BADGE.reference.en}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={reviewFilter} onValueChange={(v) => setReviewFilter(v as 'all' | RuleReviewState)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{language === 'vi' ? 'Mọi tình trạng rà soát' : 'All review statuses'}</SelectItem>
                  <SelectItem value="mapped">{language === 'vi' ? REVIEW_BADGE.mapped.vi : REVIEW_BADGE.mapped.en}</SelectItem>
                  <SelectItem value="review">{language === 'vi' ? REVIEW_BADGE.review.vi : REVIEW_BADGE.review.en}</SelectItem>
                  <SelectItem value="gap">{language === 'vi' ? REVIEW_BADGE.gap.vi : REVIEW_BADGE.gap.en}</SelectItem>
                  <SelectItem value="unclassified">{language === 'vi' ? REVIEW_BADGE.unclassified.vi : REVIEW_BADGE.unclassified.en}</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <Card className="h-fit">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>{language === 'vi' ? 'Danh mục quy tắc' : 'Rule Entries'}</span>
                  <span className="text-xs font-normal text-muted-foreground">{filteredRules.length} / {OPS_RULE_CATALOG.length}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-[580px] space-y-1.5 overflow-y-auto pr-2">
                {filteredRules.map((rule) => {
                  const st = reviewByRuleId.get(rule.id)?.review_state ?? 'unclassified'
                  const selected = rule.id === selectedRule?.id
                  return (
                    <button
                      key={rule.id}
                      type="button"
                      data-testid={`rule-row-${rule.id}`}
                      onClick={() => selectRule(rule.id)}
                      className={cn(
                        'flex w-full items-start justify-between gap-2 rounded-md border p-2.5 text-left text-xs transition-colors',
                        selected ? 'border-blue-600 bg-blue-50/70' : 'border-slate-200 hover:bg-slate-50',
                      )}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-mono text-[11px] font-semibold text-blue-700">{rule.id}</div>
                        <div className="font-medium text-slate-900">{language === 'vi' ? rule.title : rule.titleEn}</div>
                      </div>
                      <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium', REVIEW_BADGE[st].cls)}>
                        {language === 'vi' ? REVIEW_BADGE[st].vi : REVIEW_BADGE[st].en}
                      </span>
                    </button>
                  )
                })}
                {filteredRules.length === 0 && (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    {language === 'vi' ? 'Không có quy tắc nào khớp bộ lọc.' : 'No rules match current filters.'}
                  </p>
                )}
              </CardContent>
            </Card>

            {selectedRule && (
              <div className="space-y-4">
                <Card data-testid="rule-detail-panel">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline" className="font-mono">{selectedRule.id}</Badge>
                      <div className="flex flex-wrap gap-1.5">
                        <span className={cn('rounded border px-2 py-0.5 text-xs font-medium', CAPABILITY_BADGE[selectedRule.capability].cls)}>
                          {language === 'vi' ? CAPABILITY_BADGE[selectedRule.capability].vi : CAPABILITY_BADGE[selectedRule.capability].en}
                        </span>
                        <Link href={selectedRule.linkedHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          {language === 'vi' ? 'Mở màn liên quan' : 'Open linked workspace'}
                        </Link>
                      </div>
                    </div>
                    <CardTitle className="pt-1 text-lg">{language === 'vi' ? selectedRule.title : selectedRule.titleEn}</CardTitle>
                    <CardDescription className="leading-6 text-slate-700">
                      {language === 'vi' ? selectedRule.body : selectedRule.bodyEn}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 border-t pt-4">
                    <div className="grid gap-3 md:grid-cols-[200px_1fr]">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {language === 'vi' ? 'Trạng thái đối chiếu' : 'Review state'}
                        </label>
                        <Select value={reviewStateDraft} onValueChange={(v) => setReviewStateDraft(v as RuleReviewState)}>
                          <SelectTrigger data-testid="rule-review-state-select"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unclassified">{language === 'vi' ? REVIEW_BADGE.unclassified.vi : REVIEW_BADGE.unclassified.en}</SelectItem>
                            <SelectItem value="review">{language === 'vi' ? REVIEW_BADGE.review.vi : REVIEW_BADGE.review.en}</SelectItem>
                            <SelectItem value="mapped">{language === 'vi' ? REVIEW_BADGE.mapped.vi : REVIEW_BADGE.mapped.en}</SelectItem>
                            <SelectItem value="gap">{language === 'vi' ? REVIEW_BADGE.gap.vi : REVIEW_BADGE.gap.en}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {language === 'vi' ? 'Ghi chú đối chiếu (lưu PostgreSQL)' : 'Review note (PostgreSQL)'}
                        </label>
                        <Input
                          data-testid="rule-review-note-input"
                          value={reviewNoteDraft}
                          onChange={(e) => setReviewNoteDraft(e.target.value)}
                          placeholder={language === 'vi' ? 'Nhập ghi chú kiểm tra hoặc khoảng trống triển khai…' : 'Review notes or implementation gap…'}
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {existingReview
                          ? `${language === 'vi' ? 'Phiên bản' : 'Version'} v${existingReview.version} · ${new Date(existingReview.updated_at).toLocaleString('vi-VN')}`
                          : language === 'vi' ? 'Chưa có bản ghi đối chiếu trên máy chủ' : 'No server review record yet'}
                      </span>
                      <Button
                        size="sm"
                        disabled={saving || loading}
                        data-testid="rule-save-review-btn"
                        onClick={() =>
                          void postRuleCommand(
                            {
                              operation: 'upsert_review',
                              payload: {
                                rule_id: selectedRule.id,
                                review_state: reviewStateDraft,
                                note: reviewNoteDraft.trim() || null,
                                expected_version: existingReview?.version ?? null,
                              },
                            },
                            language === 'vi' ? `Đã lưu đối chiếu ${selectedRule.id}` : `Saved ${selectedRule.id} review`,
                          )
                        }
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                        {language === 'vi' ? 'Lưu đối chiếu' : 'Save review'}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">
                      {language === 'vi' ? 'Đề xuất hướng dẫn theo phạm vi (không tự thay rule máy chủ)' : 'Scoped Guidance Proposals (non-authoritative reference)'}
                    </CardTitle>
                    <CardDescription>
                      {language === 'vi'
                        ? 'Leader đề xuất cho Brand được cấp quyền; Admin phê duyệt chính thức. Các quy tắc thực thi trên máy chủ phải chỉnh qua Cài đặt hệ thống.'
                        : 'Leaders propose within assigned brands; Admins approve. Server-enforced controls are edited under System Settings.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <Input
                        value={guidanceTitle}
                        onChange={(e) => setGuidanceTitle(e.target.value)}
                        placeholder={language === 'vi' ? 'Tiêu đề hướng dẫn…' : 'Guidance title…'}
                      />
                      <Select value={guidanceBrandId} onValueChange={setGuidanceBrandId}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {isAdmin && <SelectItem value="__global__">{language === 'vi' ? 'Toàn hệ thống' : 'All operations'}</SelectItem>}
                          {(data?.brands ?? []).map((b) => (
                            <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Textarea
                      rows={3}
                      value={guidanceBody}
                      onChange={(e) => setGuidanceBody(e.target.value)}
                      placeholder={language === 'vi' ? 'Nội dung hướng dẫn áp dụng theo phạm vi…' : 'Scoped guidance content…'}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="flex-1"
                        value={guidanceReason}
                        onChange={(e) => setGuidanceReason(e.target.value)}
                        placeholder={language === 'vi' ? 'Lý do đề xuất…' : 'Reason for submission…'}
                      />
                      <Button
                        size="sm"
                        disabled={saving || !guidanceTitle.trim() || !guidanceBody.trim() || !guidanceReason.trim()}
                        onClick={async () => {
                          const ok = await postRuleCommand(
                            {
                              operation: 'submit_guidance',
                              payload: {
                                rule_id: selectedRule.id,
                                brand_id: guidanceBrandId === '__global__' ? null : guidanceBrandId,
                                title: guidanceTitle.trim(),
                                body: guidanceBody.trim(),
                                reason: guidanceReason.trim(),
                              },
                            },
                            language === 'vi' ? 'Đã gửi đề xuất hướng dẫn (chờ Admin duyệt)' : 'Guidance submitted for review',
                          )
                          if (ok) {
                            setGuidanceTitle('')
                            setGuidanceBody('')
                            setGuidanceReason('')
                          }
                        }}
                      >
                        {language === 'vi' ? 'Gửi đề xuất' : 'Submit proposal'}
                      </Button>
                    </div>

                    {selectedGuidance.length > 0 && (
                      <div className="space-y-2 pt-2">
                        {selectedGuidance.map((g) => (
                          <div key={g.id} className="rounded-md border p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">{g.title} · rev {g.revision}</span>
                              <div className="flex items-center gap-2">
                                <Badge variant="outline">{brandName(g.brand_id)}</Badge>
                                <Badge variant={g.status === 'approved' ? 'default' : 'secondary'}>{g.status}</Badge>
                              </div>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap text-slate-700">{g.body}</p>
                            {isAdmin && g.status === 'pending' && (
                              <div className="mt-2 flex gap-2">
                                <Button
                                  size="sm"
                                  disabled={saving}
                                  onClick={() =>
                                    void postRuleCommand(
                                      { operation: 'review_guidance', payload: { guidance_id: g.id, decision: 'approved', reason: 'Approved via Rule Center' } },
                                      language === 'vi' ? 'Đã phê duyệt hướng dẫn' : 'Guidance approved',
                                    )
                                  }
                                >
                                  {language === 'vi' ? 'Phê duyệt' : 'Approve'}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={saving}
                                  onClick={() =>
                                    void postRuleCommand(
                                      { operation: 'review_guidance', payload: { guidance_id: g.id, decision: 'rejected', reason: 'Rejected via Rule Center' } },
                                      language === 'vi' ? 'Đã từ chối đề xuất' : 'Guidance rejected',
                                    )
                                  }
                                >
                                  {language === 'vi' ? 'Từ chối' : 'Reject'}
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="attendance" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{language === 'vi' ? 'Quy tắc chấm công đang thực thi trên máy chủ' : 'Authoritative Attendance Rules'}</CardTitle>
              <CardDescription>
                {language === 'vi'
                  ? 'Các thông số khóa/chặn và phân quyền thực thi tại PostgreSQL / API; không chỉnh trực tiếp tại đây nếu thuộc Cài đặt hệ thống.'
                  : 'Operational limits enforced in PostgreSQL & API.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3 text-sm">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">{language === 'vi' ? 'Cửa sổ Check-in / Check-out' : 'Check-in / Check-out window'}</div>
                <div className="mt-1 font-semibold">T − 120 phút … T_end + 120 phút (ICT)</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">{language === 'vi' ? 'Khóa đăng ký trước ca' : 'Registration cutoff'}</div>
                <div className="mt-1 font-semibold">{String(data?.operationalSettings?.registration_cutoff_hours ?? '—')} giờ</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">{language === 'vi' ? 'Kiểm tra chồng giờ' : 'Overlap validation'}</div>
                <div className="mt-1 font-semibold">{data?.operationalSettings?.require_time_overlap_validation === false ? 'Tắt' : 'Bật (bắt buộc)'}</div>
              </div>
            </CardContent>
            <CardContent className="flex flex-wrap gap-2 pt-0">
              <Link href="/calendar?tab=attendance" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{language === 'vi' ? 'Mở Chấm công' : 'Open Attendance'}</Link>
              <Link href="/payroll?tab=personal" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{language === 'vi' ? 'Nội quy phòng livestream' : 'Livestream Room Rulebook'}</Link>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sources" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{language === 'vi' ? 'Nguồn lịch & Tài nguyên vận hành thực tế' : 'Schedule Sources & Operational Storage'}</CardTitle>
              <CardDescription>
                {language === 'vi'
                  ? 'Truy cập trực tiếp luồng Import lịch từ Excel/Google Sheets đã xác minh và Kho đăng ký tài nguyên.'
                  : 'Connect directly to verified Schedule Import and Storage Resource Registry.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Link href="/calendar?tab=import" className={buttonVariants({ size: 'sm' })}>{language === 'vi' ? 'Mở Nhập lịch' : 'Open Schedule Import'}</Link>
              <Link href="/calendar?tab=history" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{language === 'vi' ? 'Lịch sử Import' : 'Import History'}</Link>
              <Link href="/storage/resources" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{language === 'vi' ? 'Danh bạ tài nguyên Drive' : 'Resource Registry'}</Link>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="records" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">{language === 'vi' ? 'Danh sách đề xuất hướng dẫn theo phạm vi' : 'Scoped Guidance Proposals'}</CardTitle>
                <CardDescription>{language === 'vi' ? 'Theo dõi trạng thái chờ duyệt / đã duyệt / từ chối / thay thế.' : 'Track pending/approved/rejected/superseded guidance.'}</CardDescription>
              </div>
              <div className="w-44">
                <Select value={recordStatusFilter} onValueChange={(v) => setRecordStatusFilter(v as 'all' | RuleGuidanceStatus)}>
                  <SelectTrigger><Filter className="mr-1.5 h-3.5 w-3.5" /><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{language === 'vi' ? 'Mọi trạng thái' : 'All statuses'}</SelectItem>
                    <SelectItem value="pending">pending</SelectItem>
                    <SelectItem value="approved">approved</SelectItem>
                    <SelectItem value="rejected">rejected</SelectItem>
                    <SelectItem value="superseded">superseded</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {(data?.guidance ?? [])
                .filter((g) => recordStatusFilter === 'all' || g.status === recordStatusFilter)
                .map((g) => (
                  <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-blue-700">{g.rule_id}</span>{' '}
                      <span className="font-medium text-slate-900">{g.title}</span>{' '}
                      <span className="text-muted-foreground">· {brandName(g.brand_id)} · rev {g.revision}</span>
                    </div>
                    <Badge variant={g.status === 'approved' ? 'default' : 'secondary'}>{g.status}</Badge>
                  </div>
                ))}
              {(data?.guidance ?? []).length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {language === 'vi' ? 'Chưa có đề xuất hướng dẫn nào được lưu.' : 'No guidance proposals recorded yet.'}
                </p>
              )}
              {data?.pagination?.guidance && (data.pagination.guidance.total > data.pagination.guidance.limit || guidanceOffset > 0) && (
                <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground" data-testid="rules-guidance-pagination">
                  <span>
                    {guidanceOffset + 1}–{Math.min(guidanceOffset + data.pagination.guidance.limit, data.pagination.guidance.total)} / {data.pagination.guidance.total}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={guidanceOffset === 0 || loading} onClick={() => setGuidanceOffset((o) => Math.max(0, o - 25))}>
                      {language === 'vi' ? 'Trang trước' : 'Previous'}
                    </Button>
                    <Button size="sm" variant="outline" disabled={!data.pagination.guidance.hasMore || loading} onClick={() => setGuidanceOffset((o) => o + 25)}>
                      {language === 'vi' ? 'Trang sau' : 'Next'}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="versions" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-slate-600" />
                {language === 'vi' ? 'Nhật ký phiên bản Quy tắc vận hành' : 'Rule Center Version Log'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {(data?.events ?? []).map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-blue-700">{e.rule_id}</span> · <span className="font-medium">{e.action}</span>
                    <div className="text-muted-foreground">{e.reason}</div>
                  </div>
                  <span className="text-muted-foreground">{new Date(e.created_at).toLocaleString('vi-VN')}</span>
                </div>
              ))}
              {(data?.events ?? []).length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {language === 'vi' ? 'Chưa phát sinh sự kiện thay đổi.' : 'No revision events yet.'}
                </p>
              )}
              {data?.pagination?.events && (data.pagination.events.total > data.pagination.events.limit || eventsOffset > 0) && (
                <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground" data-testid="rules-events-pagination">
                  <span>
                    {eventsOffset + 1}–{Math.min(eventsOffset + data.pagination.events.limit, data.pagination.events.total)} / {data.pagination.events.total}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={eventsOffset === 0 || loading} onClick={() => setEventsOffset((o) => Math.max(0, o - 25))}>
                      {language === 'vi' ? 'Trang trước' : 'Previous'}
                    </Button>
                    <Button size="sm" variant="outline" disabled={!data.pagination.events.hasMore || loading} onClick={() => setEventsOffset((o) => o + 25)}>
                      {language === 'vi' ? 'Trang sau' : 'Next'}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="analysis" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Đã đối chiếu (mapped)</div><div className="mt-1 text-2xl font-bold text-emerald-700">{reviewCounts.mapped} / 71</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Cần xác minh (review)</div><div className="mt-1 text-2xl font-bold text-amber-700">{reviewCounts.review}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Cần bổ sung (gap)</div><div className="mt-1 text-2xl font-bold text-red-700">{reviewCounts.gap}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Chưa phân loại</div><div className="mt-1 text-2xl font-bold text-slate-700">{reviewCounts.unclassified}</div></CardContent></Card>
          </div>
        </TabsContent>
      </Tabs>
    </PageShell>
  )
}
