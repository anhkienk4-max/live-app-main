'use client'
import * as React from 'react'
import { DataQualityPanel } from '@/components/features/data-quality/DataQualityPanel'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { dataQualityPageService,type QualityPage } from '@/lib/services/dataQualityPageService'
import { PageLoadError } from '@/components/ui/page-load-error'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { PageShell } from '@/components/ui/archetypes'
import { V40PageHeader } from '@/components/ui/v40/V40Primitives'
import { buttonVariants } from '@/components/ui/button'
import Link from 'next/link'
import type { DataQualitySeverity, DataQualitySource } from '@/lib/types/dataQuality'

export default function DataQualityPage() {
  const [filters,setFilters]=React.useState<{severity:DataQualitySeverity[];source:DataQualitySource[]}>({severity:[],source:[]})
  const list=usePagedList(dataQualityPageService,'quality',{severity:filters.severity,qualitySources:filters.source},10)
  const metadata=list.result as QualityPage|undefined
  if(list.error)return <PageLoadError error={list.error} onRetry={()=>void list.reload()} />
  if(list.loading)return <ContentSkeleton />
  if(!metadata || !Number.isFinite(metadata.totalIssues) || !metadata.counts || !['error','warning','info'].every(key=>Number.isFinite(metadata.counts[key as keyof typeof metadata.counts]))) {
    return <PageLoadError error={new Error('Data quality totals are unavailable.')} onRetry={()=>void list.reload()} />
  }
  return (
    <PageShell archetype="analytics" className="space-y-4">
      <V40PageHeader
        title="Data Quality"
        subtitle="Operational issues and recovery actions"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/workforce" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Hiệu suất</Link>
            <Link href="/shifts" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Ca trực</Link>
          </div>
        }
      />
      <DataQualityPanel issues={list.items} remote={{total:list.total,totalIssues:metadata.totalIssues,counts:metadata.counts,page:list.page,pageSize:list.pageSize,setPage:list.setPage,setPageSize:list.setPageSize}}
        filters={filters} onFiltersChange={value=>{setFilters(value);list.reset()}} />
    </PageShell>
  )
}
