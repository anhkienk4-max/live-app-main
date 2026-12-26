'use client'
import * as React from 'react'
import { DataQualityPanel } from '@/components/features/data-quality/DataQualityPanel'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { dataQualityPageService, type QualityPage } from '@/lib/services/dataQualityPageService'
import { PageLoadError } from '@/components/ui/page-load-error'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import Link from 'next/link'
import type { DataQualitySeverity, DataQualitySource } from '@/lib/types/dataQuality'
import { V40DataQualityScreen } from '@/components/v40/screens/V40DataQualityScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyDataQualityPage() {
  const [filters, setFilters] = React.useState<{ severity: DataQualitySeverity[]; source: DataQualitySource[] }>({ severity: [], source: [] })
  const list = usePagedList(dataQualityPageService, 'quality', { severity: filters.severity, qualitySources: filters.source }, 10)
  const metadata = list.result as QualityPage | undefined
  if (list.error) return <PageLoadError error={list.error} onRetry={() => void list.reload()} />
  if (list.loading) return <ContentSkeleton />
  if (!metadata || !Number.isFinite(metadata.totalIssues) || !metadata.counts || !['error', 'warning', 'info'].every(key => Number.isFinite(metadata.counts[key as keyof typeof metadata.counts]))) {
    return <PageLoadError error={new Error('Data quality totals are unavailable.')} onRetry={() => void list.reload()} />
  }
  return (
    <div className="z long-exempt12 hr25">
      <div className="zhead">
        <h1>Chất lượng dữ liệu</h1>
        <div className="zactions">
          <Link href="/workforce" className="zb">Hiệu suất</Link>
          <Link href="/shifts" className="zb">Ca trực</Link>
          <button type="button" className="zb pri" onClick={() => void list.reload()}>Kiểm tra lại</button>
        </div>
      </div>
      <DataQualityPanel
        issues={list.items}
        remote={{ total: list.total, totalIssues: metadata.totalIssues, counts: metadata.counts, page: list.page, pageSize: list.pageSize, setPage: list.setPage, setPageSize: list.setPageSize }}
        filters={filters}
        onFiltersChange={value => { setFilters(value); list.reset() }}
      />
    </div>
  )
}

export default function DataQualityPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40DataQualityScreen />
      </React.Suspense>
    )
  }
  return <LegacyDataQualityPage />
}
