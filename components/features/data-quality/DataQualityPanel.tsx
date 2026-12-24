'use client'
import * as React from 'react'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { pageRange } from '@/lib/utils/pagination'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MultiSelectFilter } from '@/components/ui/multi-select-filter'
import type { DataQualityIssue, DataQualitySeverity, DataQualitySource } from '@/lib/types/dataQuality'
import { recoveryActionFor } from '@/lib/utils/dataQuality'
import { useTranslation } from '@/lib/i18n'

export function DataQualityPanel({ issues,remote,filters,onFiltersChange }: { issues: DataQualityIssue[]; remote?:{total:number;totalIssues:number;counts:{error:number;warning:number;info:number};page:number;pageSize:number;setPage:(page:number)=>void;setPageSize:(size:number)=>void};filters?:{severity:DataQualitySeverity[];source:DataQualitySource[]};onFiltersChange?:(filters:{severity:DataQualitySeverity[];source:DataQualitySource[]})=>void }) {
  const { t } = useTranslation()
  const [localSeverity, setSeverity] = React.useState<DataQualitySeverity[]>([])
  const [localSource, setSource] = React.useState<DataQualitySource[]>([])
  const severity=filters?.severity??localSeverity
  const source=filters?.source??localSource
  const [page,setPage]=React.useState(1)
  const [pageSize,setPageSize]=React.useState(10)
  const [view,setView]=React.useState<'list'|'card'>('list')
  const filtered = issues.filter(i=> (!severity.length || severity.includes(i.severity)) && (!source.length || source.includes(i.source)))
  const counts = remote?.counts ?? {
    error: issues.filter(i=> i.severity==='error').length,
    warning: issues.filter(i=> i.severity==='warning').length,
    info: issues.filter(i=> i.severity==='info').length,
  }
  const range=pageRange(filtered.length,page,pageSize)
  const visible=remote?issues:filtered.slice((range.page-1)*pageSize,range.page*pageSize)
  return (
    <div className="space-y-3">
      <div className="cards24">
        <button type="button" className="box24" onClick={() => { setSeverity([]); setPage(1); onFiltersChange?.({ severity: [], source }) }}>
          <span>Tất cả</span>
          <strong>{remote?.totalIssues ?? issues.length}</strong>
        </button>
        <button type="button" className="box24 red" onClick={() => { setSeverity(['error']); setPage(1); onFiltersChange?.({ severity: ['error'], source }) }}>
          <span>Lỗi</span>
          <strong>{counts.error}</strong>
        </button>
        <button type="button" className="box24 amber" onClick={() => { setSeverity(['warning']); setPage(1); onFiltersChange?.({ severity: ['warning'], source }) }}>
          <span>Cảnh báo</span>
          <strong>{counts.warning}</strong>
        </button>
        <button type="button" className="box24" onClick={() => { setSeverity(['info']); setPage(1); onFiltersChange?.({ severity: ['info'], source }) }}>
          <span>Thông tin</span>
          <strong>{counts.info}</strong>
        </button>
      </div>

      <div className="filters25">
        <MultiSelectFilter label="Mức độ" value={severity} onChange={value=> {const next=value.filter(item=>['error','warning','info'].includes(item)) as DataQualitySeverity[];setSeverity(next);setPage(1);onFiltersChange?.({severity:next,source})}} options={(['error','warning','info'] as DataQualitySeverity[]).map(value=>({value,label:value === 'error' ? 'Lỗi' : value === 'warning' ? 'Cảnh báo' : 'Thông tin'}))} placeholder={t('all')} testId="data-quality-severity-filter" />
        <MultiSelectFilter label="Nguồn" value={source} onChange={value=> {const next=value.filter(item=>['schedule_import','report','staffing'].includes(item)) as DataQualitySource[];setSource(next);setPage(1);onFiltersChange?.({severity,source:next})}} options={(['schedule_import','report','staffing'] as DataQualitySource[]).map(value=>({value,label:value==='schedule_import'?'Nhập lịch':value==='report'?'Báo cáo':'Điều phối'}))} placeholder={t('all')} testId="data-quality-source-filter" />
        <button type="button" className="zb" onClick={() => { setSeverity([]); setSource([]); setPage(1); onFiltersChange?.({ severity: [], source: [] }) }}>Đặt lại</button>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className={view === 'list' ? 'zb on' : 'zb'} aria-pressed={view==='list'} onClick={()=>setView('list')}>Bảng</button>
          <button type="button" className={view === 'card' ? 'zb on' : 'zb'} aria-pressed={view==='card'} onClick={()=>setView('card')}>Thẻ</button>
        </div>
      </div>

      <div className="split25">
        <div className="left25">
          <section className="list24 list25 hascards25">
            {filtered.length === 0 ? (
              <div className="zempty">Không có vấn đề dữ liệu trong phạm vi</div>
            ) : view === 'list' ? (
              <div className="ztable">
                <table>
                  <thead>
                    <tr>
                      <th>Vấn đề</th>
                      <th>Mức độ</th>
                      <th>Nguồn</th>
                      <th>Đối tượng</th>
                      <th>Mã lỗi</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(issue => {
                      const action = recoveryActionFor(issue)
                      const sevTone = issue.severity === 'error' ? 'red' : issue.severity === 'warning' ? 'amber' : ''
                      const sevLabel = issue.severity === 'error' ? 'Lỗi' : issue.severity === 'warning' ? 'Cảnh báo' : 'Thông tin'
                      return (
                        <tr key={issue.id}>
                          <td>
                            <Link href={action.url} className="zb link">{issue.title}</Link>
                            <div className="zn" style={{ margin: 0 }}>{issue.message}</div>
                          </td>
                          <td><span className={`zt ${sevTone}`}>{sevLabel}</span></td>
                          <td>{issue.source === 'schedule_import' ? 'Nhập lịch' : issue.source === 'report' ? 'Báo cáo' : 'Điều phối'}</td>
                          <td className="tnum">{issue.related_entity_id ? issue.related_entity_id.slice(0, 12) : '—'}</td>
                          <td className="tnum">{issue.issue_code}</td>
                          <td>
                            <Link href={action.url} className="zb mini">{action.label}</Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid gap-3 p-3 md:grid-cols-2">
                {visible.map(issue => {
                  const action = recoveryActionFor(issue)
                  return (
                    <div key={issue.id} className="zp flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant={issue.severity==='error'?'destructive': issue.severity==='warning'?'secondary':'outline'}>{issue.severity}</Badge>
                          <Badge variant="outline">{issue.source}</Badge>
                          <span className="text-xs text-muted-foreground">{issue.issue_code}</span>
                        </div>
                        <p className="font-medium text-sm mt-1">{issue.title}</p>
                        <p className="text-xs text-muted-foreground">{issue.message}</p>
                      </div>
                      <Button size="sm" variant="outline" render={<Link href={action.url} />} nativeButton={false}>{action.label}</Button>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="zfoot">
              <span>{remote?.total ?? filtered.length} dòng</span>
              <HistoryPagination page={remote?.page??range.page} pageSize={remote?.pageSize??pageSize} total={remote?.total??filtered.length} onPageChange={remote?.setPage??setPage} onPageSizeChange={remote?.setPageSize??(size=>{setPageSize(size);setPage(1)})} />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
