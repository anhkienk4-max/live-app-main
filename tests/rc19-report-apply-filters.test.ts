import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../components/features/reports/ReportsList.tsx', import.meta.url), 'utf8')

test('report filters are drafted until explicit Apply; API and export use applied values only', () => {
  assert.match(source, /\[draftFilters, setDraftFilters\] = React\.useState/)
  assert.match(source, /setDraftFilters\(next\)/)
  assert.match(source, /const applyFilters = React\.useCallback/)
  assert.match(source, /setFilters\(draftFilters\)/)
  assert.match(source, /data-testid="reports-apply-filters"/)
  assert.match(source, /reportService\.getFilteredPage\(\{ page: reportPage, pageSize: reportPageSize, filters: JSON\.parse\(encodedFilters\) \}, signal\)/)
  assert.match(source, /reportService\.getAllFiltered\(JSON\.parse\(encodedFilters\)\)/)
})
test('applied filters reset pagination and display removable active chips', () => {
  assert.match(source, /const resetFilters = React\.useCallback/)
  assert.match(source, /setReportPage\(1\)/)
  assert.match(source, /setQueuePage\(1\)/)
  assert.match(source, /data-testid="reports-applied-filter-chips"/)
  assert.match(source, /removeAppliedFilter\(chip\.key\)/)
  assert.match(source, /onClick=\{resetFilters\}/)
})
test('date and multi-select editors change only drafts, not applied server filters', () => {
  for (const field of ['start','end','brandIds','platformIds','campaignIds','agencyCodes','hostIds','supportIds','technicalIds','reportStatuses','metricsStatuses']) {
    assert.match(source, new RegExp('value=\\{draftFilters\\.' + field + '\\}'))
  }
  assert.match(source, /hasUnappliedChanges && !invalidDraftDates && <p role="status"/)
  assert.match(source, /invalidDraftDates && <p role="alert"/)
  assert.match(source, /disabled=\{!hasUnappliedChanges \|\| invalidDraftDates\}/)
  assert.match(source, /event\.key === 'Enter'/)
})

test('report deep links resolve exact reports outside the current page and open the requested tab', () => {
  assert.match(source, /searchParams\.get\('reports_report_id'\) \|\| searchParams\.get\('report_id'\)/)
  assert.match(source, /reportService\.getById\(reportDetailId\)/)
  assert.match(source, /shiftService\.getById\(report\.shift_id\)/)
  assert.match(source, /initialTab=\{searchParams\.get\('reports_tab'\) \|\| searchParams\.get\('tab'\)/)
})

test('report detail controls bind the opened report identity', () => {
  assert.match(source, /data-testid=\{`report-view-\$\{report\.id\}`\}/)
})


test('REPORT-02 applied filters initialize from URL and are shared by queue, history and export', () => {
  assert.match(source, /React\.useState<Filters>\(filters\)/)
  assert.match(source, /getReportObligationPage\(\{ page: queuePage, pageSize: queuePageSize, filters: JSON\.parse\(encodedQueueFilters\) \}, signal\)/)
  assert.match(source, /reportService\.getFilteredPage\(\{ page: reportPage, pageSize: reportPageSize, filters: JSON\.parse\(encodedFilters\) \}, signal\)/)
  assert.match(source, /getAllFilteredWithHistoricalContext\(JSON\.parse\(encodedFilters\)\)/)
})
