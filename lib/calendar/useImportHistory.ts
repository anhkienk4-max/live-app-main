'use client'

import * as React from 'react'
import {
  brandService,
  scheduleChangeService,
  shiftService,
  userService,
} from '@/lib/services/dataService'
import type { Brand, ScheduleChangeLog, ScheduleImportBatch, Shift, User } from '@/lib/types/database.types'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { scheduleImportBatchPort, scheduleImportHistoryService } from '@/lib/services/scheduleImportBatchPort'
import { downloadScheduleSourceFile } from '@/lib/services/scheduleSourceStorageService'
import type { ImportBatchRow } from '@/lib/utils/scheduleImportBatch'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'

export function useImportHistory() {
  const { t, language } = useTranslation()
  const { toast } = useToast()

  const [subTab, setSubTab] = React.useState<'imports' | 'changes'>('imports')
  const [searchTerm, setSearchTerm] = React.useState('')
  const [selectedBatch, setSelectedBatch] = React.useState<ScheduleImportBatch | null>(null)
  const [batchRows, setBatchRows] = React.useState<ImportBatchRow[]>([])
  const [batchRowsLoading, setBatchRowsLoading] = React.useState(false)
  const [batchRowsOpen, setBatchRowsOpen] = React.useState(false)
  const [selectedChange, setSelectedChange] = React.useState<ScheduleChangeLog | null>(null)

  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [changeFilters, setChangeFilters] = React.useState({
    date: '',
    actorIds: [] as string[],
    actionIds: [] as string[],
    shiftIds: [] as string[],
    brandIds: [] as string[],
    sources: [] as string[],
  })

  const imports = usePagedList(scheduleImportHistoryService, 'import_history', {}, 20)
  const journal = usePagedList(
    scheduleChangeService,
    'schedule_history',
    {
      from: changeFilters.date || undefined,
      to: changeFilters.date || undefined,
      actorIds: changeFilters.actorIds,
      actionIds: changeFilters.actionIds,
      shiftIds: changeFilters.shiftIds,
      brandIds: changeFilters.brandIds,
      sources: changeFilters.sources,
      search: searchTerm.trim() || undefined,
    },
    20,
  )

  const changeShiftIds = journal.items.map(log => log.shift_id).filter(Boolean).join(',')
  React.useEffect(() => {
    let active = true
    void Promise.all([
      shiftService.getByIds(changeShiftIds ? changeShiftIds.split(',') : []),
      userService.getAll(),
      brandService.getAll(),
    ]).then(([loadedShifts, loadedUsers, loadedBrands]) => {
      if (active) {
        setShifts(loadedShifts)
        setUsers(loadedUsers)
        setBrands(loadedBrands)
      }
    })
    return () => {
      active = false
    }
  }, [changeShiftIds])

  const loadHistory = async () => {
    await Promise.all([imports.reload(), journal.reload()])
  }

  const updateChangeFilter = (key: keyof typeof changeFilters, value: string | string[]) => {
    setChangeFilters(current => ({ ...current, [key]: value }))
    journal.setPage(1)
  }

  const openBatchDetail = async (batch: ScheduleImportBatch) => {
    setSelectedBatch(batch)
    setBatchRows([])
    setBatchRowsLoading(true)
    try {
      const rows = await scheduleImportBatchPort.listBatchRows(batch.id)
      setBatchRows(rows)
    } catch {
      setBatchRows([])
    } finally {
      setBatchRowsLoading(false)
    }
  }

  const downloadBatchSource = async (batch: ScheduleImportBatch) => {
    try {
      const blob = await downloadScheduleSourceFile(batch.id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = batch.source_name || `import-${batch.id}.xlsx`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      toast({
        title: t('error'),
        description:
          error instanceof Error
            ? error.message
            : language === 'vi'
              ? 'Không tìm thấy tệp nguồn gốc.'
              : 'Original source file unavailable.',
        variant: 'destructive',
      })
    }
  }

  const filteredImports = React.useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase()
    if (!q) return imports.items
    return imports.items.filter(b =>
      [b.id, b.source_name, b.source, b.status].some(val => String(val ?? '').toLocaleLowerCase().includes(q)),
    )
  }, [imports.items, searchTerm])

  const batchStatusLabel = (status: ScheduleImportBatch['status']) => {
    const key: Record<ScheduleImportBatch['status'], TranslationKey> = {
      previewed: 'importHistoryStatusPreviewed',
      confirmed: 'importHistoryStatusConfirmed',
      failed: 'importHistoryStatusFailed',
      cancelled: 'importHistoryStatusCancelled',
    }
    return t(key[status])
  }

  return {
    t,
    language,
    subTab,
    setSubTab,
    searchTerm,
    setSearchTerm,
    imports,
    journal,
    filteredImports,
    changes: journal.items,
    shifts,
    users,
    brands,
    changeFilters,
    updateChangeFilter,
    loading: imports.loading || journal.loading,
    loadError: imports.error || journal.error,
    loadHistory,
    selectedBatch,
    setSelectedBatch,
    batchRows,
    batchRowsLoading,
    batchRowsOpen,
    setBatchRowsOpen,
    openBatchDetail,
    downloadBatchSource,
    selectedChange,
    setSelectedChange,
    batchStatusLabel,
  }
}
