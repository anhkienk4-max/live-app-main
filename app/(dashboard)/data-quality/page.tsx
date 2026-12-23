'use client'
import * as React from 'react'
import { DataQualityPanel } from '@/components/features/data-quality/DataQualityPanel'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { dataQualityPageService, type QualityPage } from '@/lib/services/dataQualityPageService'
import { PageLoadError } from '@/components/ui/page-load-error'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import Link from 'next/link'
import type { DataQualitySeverity, DataQualitySource } from '@/lib/types/dataQuality'

export default function DataQualityPage() {
  const [filters, setFilters] = React.useState<{ severity: DataQualitySeverity[]; source: DataQualitySource[] }>({ severity: [], source: [] })
  const list = usePagedList(dataQualityPageService, 'quality', { severity: filters.severity, qualitySources: filters.source }, 10)
  const metadata = list.result as QualityPage | undefined
  if (list.error) return <PageLoadError error={list.error} onRetry={() => void list.reload()} />
  if (list.loading) return <ContentSkeleton />
  if (!metadata || !Number.isFinite(metadata.totalIssues) || !metadata.counts || !['error', 'warning', 'info'].every(key => Number.isFinite(metadata.counts[key as keyof typeof metadata.counts]))) {
    return <PageLoadError error={new Error('Data quality totals are unavailable.')} onRetry={() => void list.reload()} />
  }
  return (
    <div className="z long-exempt12 space-y-4">
      <div className="zhead">
        <div>
          <h1>Data Quality</h1>
          <p className="text-xs text-[#64748b]">Operational issues and recovery actions</p>
        </div>
        <div className="zactions">
          <Link href="/workforce" className="zb inline-flex items-center no-underline">Hiệu suất</Link>
          <Link href="/shifts" className="zb inline-flex items-center no-underline">Ca trực</Link>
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
