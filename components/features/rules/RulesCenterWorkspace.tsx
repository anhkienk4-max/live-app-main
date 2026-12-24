'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { BookOpenCheck, CheckCircle2, ExternalLink, History, Lock, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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

  const groupCounts = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const rule of OPS_RULE_CATALOG) {
      counts.set(rule.group, (counts.get(rule.group) ?? 0) + 1)
    }
    return counts
  }, [])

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
      <div className="z r36 long-exempt12 space-y-4">
        <p className="text-sm text-muted-foreground">{language === 'vi' ? 'Đang tải Trung tâm Quy tắc vận hành…' : 'Loading Operations Rule Center…'}</p>
      </div>
    )
  }

  if (!canAccess) {
    return (
      <div className="z r36 long-exempt12 space-y-4">
        <section data-testid="rules-restricted-banner" className="zp border-amber-200 bg-amber-50/40">
          <div>
            <h3 className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-amber-700" />
              {language === 'vi' ? 'Quyền truy cập bị giới hạn' : 'Restricted Access'}
            </h3>
            <p>
              {language === 'vi'
                ? 'Trung tâm Quy tắc vận hành dành cho Admin và Leader quản lý phạm vi được cấp. Thành viên có thể xem nội quy phòng live tham chiếu tại Phiếu lương.'
                : 'Operations Rule Center requires Admin or Leader access. Members can view reference room policies under Personal Payslip.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/payroll?tab=personal" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {language === 'vi' ? 'Mở Phiếu lương & Nội quy' : 'Open Personal Payslip'}
            </Link>
            <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {language === 'vi' ? 'Quay lại Tổng quan' : 'Return to Dashboard'}
            </Link>
          </div>
        </section>
      </div>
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
    <div className="z long-exempt12" data-testid="rules-center-workspace">
      <div className="zhead">
        <h1>
          <BookOpenCheck className="inline-block mr-1.5 h-5 w-5 text-[#2563eb] align-text-bottom" />
          {language === 'vi' ? 'Trung tâm Quy tắc vận hành' : 'Operations Rule Center'}
        </h1>
        <span>
          {language === 'vi'
            ? `71 quy tắc QT-01..QT-71 · ${reviewCounts.mapped} đã đối chiếu`
            : `71 rules (QT-01..QT-71) · ${reviewCounts.mapped} reviewed`}
        </span>
        <div className="zactions">
          <Link href="/settings?tab=system" className="zb inline-flex items-center no-underline">
            <ShieldCheck className="mr-1 h-3.5 w-3.5" />
            {language === 'vi' ? 'Thiết lập theo phạm vi' : 'System Settings'}
          </Link>
          <Link href="/resources" className="zb inline-flex items-center no-underline">
            {language === 'vi' ? 'Điều phối Studio' : 'Studio Coordinator'}
          </Link>
          {isAdmin && (
            <>
              <Link href="/maintenance" className="zb inline-flex items-center no-underline">
                {language === 'vi' ? 'Lịch bảo trì' : 'Maintenance'}
              </Link>
              <Link href="/audit" className="zb inline-flex items-center no-underline">
                {language === 'vi' ? 'Lịch sử kiểm toán' : 'Audit Log'}
              </Link>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <section className="r36-card border-red-200 bg-red-50/40">
          <div className="flex items-center justify-between gap-3 text-sm text-red-800">
            <span>{language === 'vi' ? `Không tải được dữ liệu quy tắc: ${loadError}` : `Failed loading rules: ${loadError}`}</span>
            <button type="button" className="zb" onClick={() => void loadRules()}>
              {language === 'vi' ? 'Thử lại' : 'Retry'}
            </button>
          </div>
        </section>
      )}

      <div className="r36-workspace">
        <div className="r37-navigation">
          <nav className="r36-tabs" aria-label={language === 'vi' ? 'Phân khu quy tắc' : 'Rule sections'}>
            <button type="button" className="zb" aria-pressed={activeTab === 'catalog'} onClick={() => setTab('catalog')} data-testid="rules-tab-catalog">{language === 'vi' ? 'Quy tắc (71)' : 'Catalog (71)'}</button>
            <button type="button" className="zb" aria-pressed={activeTab === 'attendance'} onClick={() => setTab('attendance')} data-testid="rules-tab-attendance">{language === 'vi' ? 'Chấm công' : 'Attendance'}</button>
            <button type="button" className="zb" aria-pressed={activeTab === 'sources'} onClick={() => setTab('sources')} data-testid="rules-tab-sources">{language === 'vi' ? 'Nguồn lịch' : 'Schedule sources'}</button>
            <button type="button" className="zb" aria-pressed={activeTab === 'records'} onClick={() => setTab('records')} data-testid="rules-tab-records">{language === 'vi' ? 'Đối soát & ngoại lệ' : 'Guidance & Exceptions'}</button>
            <button type="button" className="zb" aria-pressed={activeTab === 'versions'} onClick={() => setTab('versions')} data-testid="rules-tab-versions">{language === 'vi' ? 'Phiên bản' : 'Versions'}</button>
            <button type="button" className="zb" aria-pressed={activeTab === 'analysis'} onClick={() => setTab('analysis')} data-testid="rules-tab-analysis">{language === 'vi' ? 'Phân tích' : 'Analytics'}</button>
          </nav>
          <details className="r37-links">
            <summary className="zb">{language === 'vi' ? 'Liên kết nhanh' : 'Quick links'}</summary>
            <div className="zl" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <Link href="/settings?tab=system" className="zb no-underline">{language === 'vi' ? 'Cài đặt hệ thống' : 'System Settings'}</Link>
              <Link href="/notifications" className="zb no-underline">{language === 'vi' ? 'Thông báo' : 'Notifications'}</Link>
              <Link href="/calendar?tab=attendance" className="zb no-underline">{language === 'vi' ? 'Chấm công' : 'Attendance'}</Link>
              <Link href="/calendar?tab=import" className="zb no-underline">{language === 'vi' ? 'Nhập lịch' : 'Schedule Import'}</Link>
            </div>
          </details>
        </div>

        {activeTab === 'catalog' && (
          <div className="r37-catalog">
            <div className="r36-toolbar r37-filterbar">
              <input
                type="search"
                data-testid="rules-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={language === 'vi' ? 'Tìm mã QT, tên hoặc nội dung…' : 'Search rule ID, title or text…'}
              />
              <select
                className="r36-groups-mobile"
                aria-label={language === 'vi' ? 'Nhóm quy tắc' : 'Rule group'}
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value as 'all' | RuleGroupId)}
              >
                <option value="all">{language === 'vi' ? 'Tất cả nhóm (71)' : 'All groups (71)'}</option>
                {OPS_RULE_GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>{language === 'vi' ? g.vi : g.en} ({groupCounts.get(g.id) ?? 0})</option>
                ))}
              </select>
              <select
                aria-label={language === 'vi' ? 'Loại thực thi' : 'Enforcement kind'}
                value={capFilter}
                onChange={(e) => setCapFilter(e.target.value as 'all' | RuleCapabilityKind)}
              >
                <option value="all">{language === 'vi' ? 'Tất cả loại thực thi' : 'All enforcement kinds'}</option>
                <option value="engine">{language === 'vi' ? CAPABILITY_BADGE.engine.vi : CAPABILITY_BADGE.engine.en}</option>
                <option value="managed">{language === 'vi' ? CAPABILITY_BADGE.managed.vi : CAPABILITY_BADGE.managed.en}</option>
                <option value="reference">{language === 'vi' ? CAPABILITY_BADGE.reference.vi : CAPABILITY_BADGE.reference.en}</option>
              </select>
              <select
                aria-label={language === 'vi' ? 'Tình trạng rà soát' : 'Review status'}
                value={reviewFilter}
                onChange={(e) => setReviewFilter(e.target.value as 'all' | RuleReviewState)}
              >
                <option value="all">{language === 'vi' ? 'Mọi tình trạng rà soát' : 'All review statuses'}</option>
                <option value="mapped">{language === 'vi' ? REVIEW_BADGE.mapped.vi : REVIEW_BADGE.mapped.en}</option>
                <option value="review">{language === 'vi' ? REVIEW_BADGE.review.vi : REVIEW_BADGE.review.en}</option>
                <option value="gap">{language === 'vi' ? REVIEW_BADGE.gap.vi : REVIEW_BADGE.gap.en}</option>
                <option value="unclassified">{language === 'vi' ? REVIEW_BADGE.unclassified.vi : REVIEW_BADGE.unclassified.en}</option>
              </select>
              {(search || groupFilter !== 'all' || capFilter !== 'all' || reviewFilter !== 'all') && (
                <button
                  type="button"
                  className="zb"
                  onClick={() => { setSearch(''); setGroupFilter('all'); setCapFilter('all'); setReviewFilter('all') }}
                >
                  {language === 'vi' ? 'Xóa lọc' : 'Clear filters'}
                </button>
              )}
            </div>

            <div className="zl">
              <button type="button" className={cn('zb mini', reviewFilter === 'unclassified' && 'on')} onClick={() => setReviewFilter(reviewFilter === 'unclassified' ? 'all' : 'unclassified')}>
                {language === 'vi' ? 'Chưa phân loại' : 'Unclassified'} · {reviewCounts.unclassified}
              </button>
              <button type="button" className={cn('zb mini', reviewFilter === 'review' && 'on')} onClick={() => setReviewFilter(reviewFilter === 'review' ? 'all' : 'review')}>
                {language === 'vi' ? 'Cần xác minh' : 'Needs verification'} · {reviewCounts.review}
              </button>
              <button type="button" className={cn('zb mini', reviewFilter === 'mapped' && 'on')} onClick={() => setReviewFilter(reviewFilter === 'mapped' ? 'all' : 'mapped')}>
                {language === 'vi' ? 'Đã đối chiếu' : 'Reviewed'} · {reviewCounts.mapped}
              </button>
              <button type="button" className={cn('zb mini', reviewFilter === 'gap' && 'on')} onClick={() => setReviewFilter(reviewFilter === 'gap' ? 'all' : 'gap')}>
                {language === 'vi' ? 'Cần bổ sung' : 'Gap'} · {reviewCounts.gap}
              </button>
            </div>

            <div className={cn('r36-layout', selectedRule && 'has-rule')}>
              <aside className="r36-groups" aria-label={language === 'vi' ? 'Nhóm quy tắc' : 'Rule groups'}>
                <button
                  type="button"
                  aria-pressed={groupFilter === 'all'}
                  onClick={() => setGroupFilter('all')}
                >
                  <span>{language === 'vi' ? 'Tất cả nhóm' : 'All groups'}</span>
                  <b>{OPS_RULE_CATALOG.length}</b>
                </button>
                {OPS_RULE_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={groupFilter === g.id}
                    onClick={() => setGroupFilter(g.id)}
                  >
                    <span>{language === 'vi' ? g.vi : g.en}</span>
                    <b>{groupCounts.get(g.id) ?? 0}</b>
                  </button>
                ))}
              </aside>

              <section className="r36-pane">
                <div className="r36-count">
                  {language === 'vi'
                    ? `Hiển thị ${filteredRules.length} / ${OPS_RULE_CATALOG.length} quy tắc`
                    : `Showing ${filteredRules.length} / ${OPS_RULE_CATALOG.length} rules`}
                </div>
                <div className="r36-list">
                  {filteredRules.map((rule) => {
                    const st = reviewByRuleId.get(rule.id)?.review_state ?? 'unclassified'
                    const selected = rule.id === selectedRule?.id
                    const groupObj = OPS_RULE_GROUPS.find((g) => g.id === rule.group)
                    return (
                      <button
                        key={rule.id}
                        type="button"
                        data-testid={`rule-row-${rule.id}`}
                        aria-expanded={selected}
                        onClick={() => selectRule(rule.id)}
                        className="r36-rule"
                      >
                        <span className="r36-id">{rule.id}</span>
                        <span className="r36-rule-name">
                          <strong>{language === 'vi' ? rule.title : rule.titleEn}</strong>
                          <small>{groupObj ? (language === 'vi' ? groupObj.vi : groupObj.en) : rule.group}</small>
                        </span>
                        <span className="r37-row-status">
                          <span className={cn('zt', st === 'mapped' ? 'good' : st === 'gap' ? 'bad' : st === 'review' ? 'warn' : 'r37-neutral')}>
                            {language === 'vi' ? REVIEW_BADGE[st].vi : REVIEW_BADGE[st].en}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                  {filteredRules.length === 0 && (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      {language === 'vi' ? 'Không có quy tắc nào khớp bộ lọc.' : 'No rules match current filters.'}
                    </p>
                  )}
                </div>
              </section>

              {selectedRule && (
                <article className="r36-detail" data-testid="rule-detail-panel">
                  <header>
                    <div>
                      <span className="r36-id">{selectedRule.id}</span>
                      <span className={cn('zt', selectedRule.capability === 'engine' ? 'good' : selectedRule.capability === 'managed' ? 'blue' : 'warn')}>
                        {language === 'vi' ? CAPABILITY_BADGE[selectedRule.capability].vi : CAPABILITY_BADGE[selectedRule.capability].en}
                      </span>
                    </div>
                    <Link href={selectedRule.linkedHref} className="zb mini inline-flex items-center no-underline">
                      <ExternalLink className="mr-1 h-3 w-3" />
                      {language === 'vi' ? 'Mở màn liên quan' : 'Open linked workspace'}
                    </Link>
                  </header>
                  <h2>{language === 'vi' ? selectedRule.title : selectedRule.titleEn}</h2>
                  <p className="r37-guidance text-xs text-[#334155]">
                    {language === 'vi' ? selectedRule.body : selectedRule.bodyEn}
                  </p>

                  <section className="space-y-3">
                    <h3>{language === 'vi' ? 'Đối chiếu & Ghi chú vận hành' : 'Review & Operational Note'}</h3>
                    <div className="grid gap-2.5 sm:grid-cols-[175px_1fr]">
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
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="r36-muted">
                        {existingReview
                          ? `${language === 'vi' ? 'Phiên bản' : 'Version'} v${existingReview.version} · ${new Date(existingReview.updated_at).toLocaleString('vi-VN')}`
                          : language === 'vi' ? 'Chưa có bản ghi đối chiếu trên máy chủ' : 'No server review record yet'}
                      </span>
                      <button
                        type="button"
                        className="zb pri"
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
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {language === 'vi' ? 'Lưu đối chiếu' : 'Save review'}
                      </button>
                    </div>
                  </section>

                  <section className="space-y-2.5">
                    <h3>{language === 'vi' ? 'Đề xuất hướng dẫn theo phạm vi' : 'Scoped Guidance Proposals'}</h3>
                    <p className="r36-muted">
                      {language === 'vi'
                        ? 'Leader đề xuất cho Brand được cấp quyền; Admin phê duyệt chính thức. Quy tắc thực thi máy chủ chỉnh tại Cài đặt hệ thống.'
                        : 'Leaders propose within assigned brands; Admins approve. Server-enforced controls are edited under System Settings.'}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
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
                      <button
                        type="button"
                        className="zb pri"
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
                      </button>
                    </div>

                    {selectedGuidance.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {selectedGuidance.map((g) => (
                          <div key={g.id} className="r37-request-card text-xs">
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
                                <button
                                  type="button"
                                  className="zb pri mini"
                                  disabled={saving}
                                  onClick={() =>
                                    void postRuleCommand(
                                      { operation: 'review_guidance', payload: { guidance_id: g.id, decision: 'approved', reason: 'Approved via Rule Center' } },
                                      language === 'vi' ? 'Đã phê duyệt hướng dẫn' : 'Guidance approved',
                                    )
                                  }
                                >
                                  {language === 'vi' ? 'Phê duyệt' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="zb mini"
                                  disabled={saving}
                                  onClick={() =>
                                    void postRuleCommand(
                                      { operation: 'review_guidance', payload: { guidance_id: g.id, decision: 'rejected', reason: 'Rejected via Rule Center' } },
                                      language === 'vi' ? 'Đã từ chối đề xuất' : 'Guidance rejected',
                                    )
                                  }
                                >
                                  {language === 'vi' ? 'Từ chối' : 'Reject'}
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </article>
              )}
            </div>
          </div>
        )}

        {activeTab === 'attendance' && (
          <section className="r36-card space-y-3">
            <h2>{language === 'vi' ? 'Quy tắc chấm công đang thực thi trên máy chủ' : 'Authoritative Attendance Rules'}</h2>
            <p className="r36-muted">
              {language === 'vi'
                ? 'Các thông số khóa/chặn và phân quyền thực thi tại PostgreSQL / API; không chỉnh trực tiếp tại đây nếu thuộc Cài đặt hệ thống.'
                : 'Operational limits enforced in PostgreSQL & API.'}
            </p>
            <div className="r36-grid text-sm">
              <div className="r37-request-card">
                <div className="r36-muted">{language === 'vi' ? 'Cửa sổ Check-in / Check-out' : 'Check-in / Check-out window'}</div>
                <div className="mt-1 font-semibold">T − 120 phút … T_end + 120 phút (ICT)</div>
              </div>
              <div className="r37-request-card">
                <div className="r36-muted">{language === 'vi' ? 'Khóa đăng ký trước ca' : 'Registration cutoff'}</div>
                <div className="mt-1 font-semibold">{String(data?.operationalSettings?.registration_cutoff_hours ?? '—')} giờ</div>
              </div>
              <div className="r37-request-card">
                <div className="r36-muted">{language === 'vi' ? 'Kiểm tra chồng giờ' : 'Overlap validation'}</div>
                <div className="mt-1 font-semibold">{data?.operationalSettings?.require_time_overlap_validation === false ? 'Tắt' : 'Bật (bắt buộc)'}</div>
              </div>
            </div>
            <div className="zl">
              <Link href="/calendar?tab=attendance" className="zb no-underline">{language === 'vi' ? 'Mở Chấm công' : 'Open Attendance'}</Link>
              <Link href="/payroll?tab=personal" className="zb no-underline">{language === 'vi' ? 'Nội quy phòng livestream' : 'Livestream Room Rulebook'}</Link>
            </div>
          </section>
        )}

        {activeTab === 'sources' && (
          <section className="r36-card space-y-3">
            <h2>{language === 'vi' ? 'Nguồn lịch & Tài nguyên vận hành thực tế' : 'Schedule Sources & Operational Storage'}</h2>
            <p className="r36-muted">
              {language === 'vi'
                ? 'Truy cập trực tiếp luồng Import lịch từ Excel/Google Sheets đã xác minh và Kho đăng ký tài nguyên.'
                : 'Connect directly to verified Schedule Import and Storage Resource Registry.'}
            </p>
            <div className="zl">
              <Link href="/calendar?tab=import" className="zb pri no-underline">{language === 'vi' ? 'Mở Nhập lịch' : 'Open Schedule Import'}</Link>
              <Link href="/calendar?tab=history" className="zb no-underline">{language === 'vi' ? 'Lịch sử Import' : 'Import History'}</Link>
              <Link href="/storage/resources" className="zb no-underline">{language === 'vi' ? 'Danh bạ tài nguyên Drive' : 'Resource Registry'}</Link>
            </div>
          </section>
        )}

        {activeTab === 'records' && (
          <section className="r36-card space-y-3">
            <div className="r36-toolbar">
              <h2>{language === 'vi' ? 'Danh sách đề xuất hướng dẫn theo phạm vi' : 'Scoped Guidance Proposals'}</h2>
              <select value={recordStatusFilter} onChange={(e) => setRecordStatusFilter(e.target.value as 'all' | RuleGuidanceStatus)}>
                <option value="all">{language === 'vi' ? 'Mọi trạng thái' : 'All statuses'}</option>
                <option value="pending">pending</option>
                <option value="approved">approved</option>
                <option value="rejected">rejected</option>
                <option value="superseded">superseded</option>
              </select>
            </div>
            <div className="r37-table">
              <table>
                <thead>
                  <tr>
                    <th>Mã QT</th>
                    <th>Tiêu đề</th>
                    <th>Phạm vi</th>
                    <th>Phiên bản</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.guidance ?? [])
                    .filter((g) => recordStatusFilter === 'all' || g.status === recordStatusFilter)
                    .map((g) => (
                      <tr key={g.id}>
                        <td data-label="Mã QT"><span className="r36-id">{g.rule_id}</span></td>
                        <td data-label="Tiêu đề"><strong>{g.title}</strong></td>
                        <td data-label="Phạm vi">{brandName(g.brand_id)}</td>
                        <td data-label="Phiên bản">rev {g.revision}</td>
                        <td data-label="Trạng thái"><Badge variant={g.status === 'approved' ? 'default' : 'secondary'}>{g.status}</Badge></td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {(data?.guidance ?? []).length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {language === 'vi' ? 'Chưa có đề xuất hướng dẫn nào được lưu.' : 'No guidance proposals recorded yet.'}
                </p>
              )}
            </div>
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
          </section>
        )}

        {activeTab === 'versions' && (
          <section className="r36-card space-y-3">
            <h2 className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-600" />
              {language === 'vi' ? 'Nhật ký phiên bản Quy tắc vận hành' : 'Rule Center Version Log'}
            </h2>
            <div className="r37-table">
              <table>
                <thead>
                  <tr>
                    <th>Mã QT</th>
                    <th>Hành động</th>
                    <th>Lý do</th>
                    <th>Thời gian</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.events ?? []).map((e) => (
                    <tr key={e.id}>
                      <td data-label="Mã QT"><span className="r36-id">{e.rule_id}</span></td>
                      <td data-label="Hành động"><strong>{e.action}</strong></td>
                      <td data-label="Lý do">{e.reason}</td>
                      <td data-label="Thời gian">{new Date(e.created_at).toLocaleString('vi-VN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(data?.events ?? []).length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {language === 'vi' ? 'Chưa phát sinh sự kiện thay đổi.' : 'No revision events yet.'}
                </p>
              )}
            </div>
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
          </section>
        )}

        {activeTab === 'analysis' && (
          <div className="r37-analysis-grid">
            <section className="r36-card">
              <h2>{language === 'vi' ? 'Tình trạng đối chiếu 71 quy tắc' : 'Review Status Across 71 Rules'}</h2>
              <div className="r37-bars">
                {[
                  { label: 'Đã đối chiếu', count: reviewCounts.mapped, color: '#16a34a' },
                  { label: 'Cần xác minh', count: reviewCounts.review, color: '#d97706' },
                  { label: 'Cần bổ sung', count: reviewCounts.gap, color: '#dc2626' },
                  { label: 'Chưa phân loại', count: reviewCounts.unclassified, color: '#64748b' },
                ].map((row) => (
                  <div key={row.label} className="r37-bar-row">
                    <span>{row.label}</span>
                    <div className="r37-bar">
                      <i style={{ width: `${Math.round((row.count / OPS_RULE_CATALOG.length) * 100)}%`, background: row.color }} />
                    </div>
                    <strong>{row.count}</strong>
                  </div>
                ))}
              </div>
            </section>
            <section className="r36-card">
              <h2>{language === 'vi' ? 'Phân bổ theo 9 nhóm quy tắc' : 'Distribution by 9 Rule Groups'}</h2>
              <div className="r37-bars">
                {OPS_RULE_GROUPS.map((g) => {
                  const cnt = groupCounts.get(g.id) ?? 0
                  return (
                    <div key={g.id} className="r37-bar-row">
                      <span className="truncate">{language === 'vi' ? g.vi : g.en}</span>
                      <div className="r37-bar">
                        <i style={{ width: `${Math.round((cnt / 12) * 100)}%`, background: '#2563eb' }} />
                      </div>
                      <strong>{cnt}</strong>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
