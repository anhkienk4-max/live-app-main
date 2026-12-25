'use client'

import * as React from 'react'
import {
  brandService,
  campaignService,
  currentUserService,
  platformService,
  shiftService,
} from '@/lib/services/dataService'
import type {
  Brand,
  Campaign,
  DeletionImpact,
  Platform,
  ScheduleImportBatch,
  Shift,
} from '@/lib/types/database.types'
import { getAuthMode } from '@/lib/auth/authMode'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { translateLegacyValue, useTranslation, type TranslationKey } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import {
  agencyDisplayLabel,
  importShiftsFromExcel,
  importShiftsFromGoogleSheetsUrl,
  normalizeLookup,
  parseScheduleRows,
  type AgencyCode,
  type ImportResult,
} from '@/lib/utils/excelUtils'
import { executionSourceForAgency, matchesAgencyFilter } from '@/lib/utils/executionSource'
import { applyImportColumnMappings, type ImportColumnMapping } from '@/lib/utils/scheduleImportColumnMapping'
import { DEFAULT_SHIFT_STAFFING } from '@/lib/utils/shiftUtils'
import {
  buildScheduleImportPreviewSourceRow,
  normalizeScheduleImportResult,
  normalizeScheduleImportSourceRow,
} from '@/lib/utils/scheduleImportPreview'
import {
  committedRowValue,
  commitRowDraftToSource,
  removeRowDraft,
  rowDraftValue,
  selectionMatchesRows,
  updateRowDraft,
  type DraftField,
  type DraftRows,
} from '@/lib/utils/scheduleImportDraft'
import { mapImportResultToBatchRows, summarizeImportResult, type ImportBatchRow } from '@/lib/utils/scheduleImportBatch'
import {
  batchPresentationCounts,
  persistedImportCount,
  previewPresentationCounts,
  previewPresentationStatus,
  type ImportPreviewPresentationStatus,
  type ImportResultPresentationStatus,
} from '@/lib/utils/scheduleImportUx'
import { scheduleArchiveFailureMessage } from '@/lib/utils/scheduleArchiveMessage'
import { reconcileScheduleImportRows, type ScheduleImportDetailedResult } from '@/lib/utils/scheduleImportRecovery'
import { invalidatePageCache } from '@/lib/services/operationsPageCache'
import { SHIFT_DATA_CHANGED_EVENT } from '@/lib/services/shiftChangeSubscription'
import { scheduleImportBatchPort } from '@/lib/services/scheduleImportBatchPort'
import { uploadScheduleSourceFile, verifyScheduleSourceFile } from '@/lib/services/scheduleSourceStorageService'
import {
  persistScheduleArchive,
  planScheduleImportArchive,
  type ScheduleArchivePlan,
} from '@/lib/utils/scheduleImportArchive'
import { importGate, type MasterDataState } from '@/lib/utils/scheduleImportReadiness'

export type ImportSource = { type: 'excel' | 'google_sheets'; name: string }
export type ImportPreviewFilter = 'all' | 'ready' | 'warning' | 'invalid' | 'duplicate' | 'retryable'

export type CompletedImportState = {
  source: ImportSource
  batch: ScheduleImportBatch
  rows: ImportBatchRow[]
  archiveStatus?: string
  archiveIncomplete?: boolean
  reconciliation?: ScheduleImportDetailedResult
}

export type DeletedRowEntry = {
  row: ReturnType<typeof buildScheduleImportPreviewSourceRow>
  index: number
  rowNumber: number
  draft?: DraftRows[number]
}

const importStatusLabelKey: Record<ImportResultPresentationStatus, TranslationKey> = {
  ready: 'importStatusReady',
  warning: 'importStatusWarning',
  invalid: 'importStatusInvalid',
  duplicate: 'importStatusDuplicate',
  retryable: 'importStatusRetryable',
  imported: 'importedResult',
}

export function getImportStatusLabel(
  status: ImportResultPresentationStatus,
  t: (key: TranslationKey) => string,
) {
  return t(importStatusLabelKey[status])
}

export function previewStatusForRow(preview: ImportResult['rows'][number]): ImportPreviewPresentationStatus {
  return previewPresentationStatus(preview)
}

export function safeImportError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : ''
  if (!message || /sqlstate|pgrst|postgrest|postgres|rpc|stack trace|23505|42501/i.test(message)) return fallback
  return message
}

export function useScheduleImport({ onImported }: { onImported?: () => void } = {}) {
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { t, language } = useTranslation()
  const translate = React.useCallback(
    (message: string) => translateLegacyValue(message, language),
    [language],
  )
  const { toast } = useToast()

  const originalImportFileRef = React.useRef<File | null>(null)
  const incompleteArchiveRef = React.useRef<ScheduleArchivePlan | null>(null)

  const [sourceKind, setSourceKind] = React.useState<'excel' | 'google_sheets'>('excel')
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [existingShifts, setExistingShifts] = React.useState<Shift[]>([])
  const [googleUrl, setGoogleUrl] = React.useState('')
  const [result, setResult] = React.useState<ImportResult | null>(null)
  const [source, setSource] = React.useState<ImportSource | null>(null)
  const [batch, setBatch] = React.useState<ScheduleImportBatch | null>(null)
  const [sourceFileId, setSourceFileId] = React.useState<string | null>(null)
  const [sourceFileStatus, setSourceFileStatus] = React.useState<'not_required' | 'saving' | 'saved' | 'failed'>(
    'not_required',
  )
  const [busy, setBusy] = React.useState(false)
  const [masterState, setMasterState] = React.useState<MasterDataState>('loading')
  const [previewFilter, setPreviewFilter] = React.useState<ImportPreviewFilter>('all')
  const [previewSearch, setPreviewSearch] = React.useState('')
  const [previewPage, setPreviewPage] = React.useState(1)
  const [previewPageSize, setPreviewPageSize] = React.useState<10 | 20 | 50 | 100>(50)
  const [selectedRowNumbers, setSelectedRowNumbers] = React.useState<Set<number>>(new Set())
  const [customHeaderDrafts, setCustomHeaderDrafts] = React.useState<Record<string, string>>({})
  const [columnMappings, setColumnMappings] = React.useState<Record<string, ImportColumnMapping>>({})
  const [cancelOpen, setCancelOpen] = React.useState(false)
  const [draftRows, setDraftRows] = React.useState<DraftRows>({})
  const [batchAgency, setBatchAgency] = React.useState<AgencyCode | null>(null)
  const [completedImport, setCompletedImport] = React.useState<CompletedImportState | null>(null)
  const [retryingArchive, setRetryingArchive] = React.useState(false)
  const [importProgress, setImportProgress] = React.useState<{ processed: number; total: number } | null>(null)

  const [filterBrand, setFilterBrand] = React.useState('all')
  const [filterPlatform, setFilterPlatform] = React.useState('all')
  const [filterStudio, setFilterStudio] = React.useState('all')
  const [filterAgency, setFilterAgency] = React.useState('all')
  const [filterCampaign, setFilterCampaign] = React.useState('all')
  const [filterDate, setFilterDate] = React.useState('')
  const [filterValidation, setFilterValidation] = React.useState<'all' | 'valid' | 'has_errors' | 'has_warnings'>('all')

  const [deleteConfirmRowNumber, setDeleteConfirmRowNumber] = React.useState<number | null>(null)
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = React.useState(false)
  const [undoStack, setUndoStack] = React.useState<DeletedRowEntry[]>([])
  const [bulkModalOpen, setBulkModalOpen] = React.useState(false)
  const [addColumnModalOpen, setAddColumnModalOpen] = React.useState(false)

  React.useEffect(() => {
    void Promise.all([
      brandService.getAll(),
      platformService.getAll(),
      campaignService.getAll(),
      shiftService.getAll(),
    ])
      .then(([loadedBrands, loadedPlatforms, loadedCampaigns, loadedShifts]) => {
        setBrands(loadedBrands)
        setPlatforms(loadedPlatforms)
        setCampaigns(loadedCampaigns)
        setExistingShifts(loadedShifts)
        setMasterState('ready')
      })
      .catch(() => {
        setMasterState('error')
      })
  }, [])

  const maps = React.useMemo(
    () => ({
      brands: new Map(brands.map(item => [item.name, item.id])),
      platforms: new Map(platforms.map(item => [item.name, item.id])),
      campaigns: new Map(campaigns.map(item => [item.name, item.id])),
    }),
    [brands, campaigns, platforms],
  )

  const masterGate = importGate(masterState)

  const clearPreviewForNewImport = () => {
    setCompletedImport(null)
    setResult(null)
    setSource(null)
    setBatch(null)
    setSourceFileStatus('not_required')
    setSourceFileId(null)
    setColumnMappings({})
    setDraftRows({})
    setSelectedRowNumbers(new Set())
    setUndoStack([])
    originalImportFileRef.current = null
  }

  const recordPreview = async (next: ImportResult, nextSource: ImportSource) => {
    const normalizedNext = normalizeScheduleImportResult(next)
    setCompletedImport(null)
    incompleteArchiveRef.current = null
    setPreviewFilter('all')
    setPreviewSearch('')
    setPreviewPage(1)
    setSelectedRowNumbers(new Set())
    setResult(normalizedNext)
    setSource(nextSource)
    const createdBy = currentUser?.id || currentUserService.getId()
    const created = await scheduleImportBatchPort.createBatch({
      source: nextSource.type,
      sourceName: nextSource.name,
      createdBy,
      summary: summarizeImportResult(normalizedNext),
      previewRows: normalizedNext.rows.map(preview => preview.row),
    })
    await scheduleImportBatchPort.recordBatchRows(created.id, mapImportResultToBatchRows(created.id, normalizedNext))
    setBatch(created)
    return created
  }

  const handleFile = async (file: File | undefined) => {
    if (!file || !masterGate.allowed) {
      if (file && masterGate.message) {
        toast({ title: t('error'), description: masterGate.message, variant: 'destructive' })
      }
      return
    }
    clearPreviewForNewImport()
    setBusy(true)
    try {
      const next = await importShiftsFromExcel(
        file,
        maps.brands,
        maps.platforms,
        maps.campaigns,
        undefined,
        existingShifts,
        { batchAgency },
      )
      originalImportFileRef.current = file
      const created = await recordPreview(next, { type: 'excel', name: file.name })
      setSourceFileStatus('saving')
      try {
        const receipt = await uploadScheduleSourceFile(created.id, file)
        setSourceFileId(receipt.id)
        setSourceFileStatus('saved')
      } catch (error) {
        setSourceFileStatus('failed')
        toast({
          title: t('error'),
          description: translate(safeImportError(error, t('importSourceRequired'))),
          variant: 'destructive',
        })
      }
    } catch (error) {
      toast({
        title: t('error'),
        description: translate(safeImportError(error, t('importPreviewLoadError'))),
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleGoogle = async () => {
    if (!masterGate.allowed) {
      if (masterGate.message) toast({ title: t('error'), description: masterGate.message, variant: 'destructive' })
      return
    }
    clearPreviewForNewImport()
    setBusy(true)
    try {
      const next = await importShiftsFromGoogleSheetsUrl(
        googleUrl,
        maps.brands,
        maps.platforms,
        maps.campaigns,
        existingShifts,
        { batchAgency },
      )
      await recordPreview(next, { type: 'google_sheets', name: googleUrl })
      originalImportFileRef.current = null
      setSourceFileStatus('not_required')
    } catch (error) {
      toast({
        title: t('error'),
        description: translate(safeImportError(error, t('importPreviewLoadError'))),
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const sourceRowsFromPreview = React.useCallback(() => {
    if (!result) return []
    return result.rows.map(preview => buildScheduleImportPreviewSourceRow(preview.row))
  }, [result])

  const customColumnNames = React.useMemo(
    () =>
      [...new Set((result?.rows ?? []).flatMap(preview => Object.keys(preview.row.custom_fields ?? {})))].filter(
        name => !['agency', 'agency name', 'execution source'].includes(normalizeLookup(name)),
      ),
    [result],
  )

  const applySourceRows = (sourceRows: Record<string, unknown>[]) => {
    const nextResult = normalizeScheduleImportResult(
      parseScheduleRows(
        sourceRows,
        { brands: maps.brands, platforms: maps.platforms, campaigns: maps.campaigns },
        existingShifts,
        { batchAgency },
      ),
    )
    setResult(nextResult)
    if (batch) {
      void scheduleImportBatchPort
        .updateBatchPreview(batch.id, summarizeImportResult(nextResult), nextResult.rows.map(p => p.row))
        .catch(() => {
          toast({
            title: t('error'),
            description: 'Import outcomes were already recorded for this batch. Re-import the source file to retry failed rows.',
            variant: 'destructive',
          })
        })
    }
  }

  const draftChange = (rowNumber: number, field: DraftField, value: string) => {
    const row = result?.rows.find(preview => preview.row.row_number === rowNumber)?.row
    if (!row) return
    setDraftRows(prev => updateRowDraft(prev, rowNumber, row, field, value))
  }

  const commitRow = (rowNumber: number) => {
    const draft = draftRows[rowNumber]
    if (!draft) return
    const sourceRows = sourceRowsFromPreview()
    const index = result?.rows.findIndex(preview => preview.row.row_number === rowNumber) ?? -1
    if (index >= 0 && sourceRows[index]) {
      sourceRows[index] = commitRowDraftToSource(sourceRows[index], draft)
      applySourceRows(sourceRows)
    }
    setDraftRows(prev => removeRowDraft(prev, rowNumber))
  }

  const cancelRow = (rowNumber: number) => {
    setDraftRows(prev => removeRowDraft(prev, rowNumber))
  }

  const addPreviewRow = () => {
    const existingCustomFields = Object.fromEntries(customColumnNames.map(name => [name, '']))
    const nextRows = [
      ...sourceRowsFromPreview(),
      normalizeScheduleImportSourceRow({
        Date: '',
        'Start time': '09:00',
        'End time': '13:00',
        Brand: '',
        Platform: '',
        Campaign: '',
        'Execution Source': '',
        'Shift title': '',
        Studio: '',
        required_host_count: DEFAULT_SHIFT_STAFFING.required_host_count,
        required_support_count: DEFAULT_SHIFT_STAFFING.required_support_count,
        required_technical_count: DEFAULT_SHIFT_STAFFING.required_technical_count,
        Notes: '',
        custom_fields: existingCustomFields,
      }),
    ]
    applySourceRows(nextRows)
    setPreviewPage(Math.ceil(nextRows.length / previewPageSize))
  }

  const addCustomColumn = (explicitName?: string) => {
    const existing = new Set(customColumnNames.map(name => name.toLocaleLowerCase()))
    let name = explicitName?.trim() || ''
    if (!name) {
      let index = 1
      const base = language === 'vi' ? 'Cột tùy chỉnh' : 'Custom column'
      while (existing.has(`${base} ${index}`.toLocaleLowerCase())) index += 1
      name = `${base} ${index}`
    } else if (existing.has(name.toLocaleLowerCase())) {
      toast({
        title: t('error'),
        description: language === 'vi' ? 'Tên cột đã tồn tại.' : 'That column name already exists.',
        variant: 'destructive',
      })
      return false
    }
    applySourceRows(
      sourceRowsFromPreview().map(sourceRow => ({
        ...sourceRow,
        custom_fields: { ...((sourceRow.custom_fields as Record<string, string> | undefined) ?? {}), [name]: '' },
      })),
    )
    return true
  }

  const renameCustomColumn = (oldName: string, requestedName: string) => {
    const newName = requestedName.trim()
    if (!newName || newName === oldName) {
      setCustomHeaderDrafts(current => ({ ...current, [oldName]: oldName }))
      return
    }
    if (customColumnNames.some(name => name !== oldName && name.toLocaleLowerCase() === newName.toLocaleLowerCase())) {
      toast({
        title: t('error'),
        description: language === 'vi' ? 'Tên cột đã tồn tại.' : 'That column name already exists.',
        variant: 'destructive',
      })
      setCustomHeaderDrafts(current => ({ ...current, [oldName]: oldName }))
      return
    }
    const sourceRows = sourceRowsFromPreview().map((sourceRow, index) => {
      const rowNumber = result?.rows[index]?.row.row_number ?? -1
      const committed = commitRowDraftToSource(sourceRow, draftRows[rowNumber] ?? {})
      const fields = { ...((committed.custom_fields as Record<string, string> | undefined) ?? {}) }
      const value = fields[oldName] ?? ''
      delete fields[oldName]
      fields[newName] = value
      return { ...committed, custom_fields: fields }
    })
    applySourceRows(sourceRows)
    setDraftRows({})
    setCustomHeaderDrafts(current => {
      const next = { ...current, [newName]: newName }
      delete next[oldName]
      return next
    })
    setColumnMappings(current => {
      const next = { ...current }
      if (next[oldName]) next[newName] = next[oldName]
      delete next[oldName]
      return next
    })
  }

  const removeCustomColumn = (columnName: string) => {
    const sourceRows = sourceRowsFromPreview().map((sourceRow, index) => {
      const rowNumber = result?.rows[index]?.row.row_number ?? -1
      const committed = commitRowDraftToSource(sourceRow, draftRows[rowNumber] ?? {})
      const fields = { ...((committed.custom_fields as Record<string, string> | undefined) ?? {}) }
      delete fields[columnName]
      return { ...committed, custom_fields: fields }
    })
    applySourceRows(sourceRows)
    setDraftRows({})
    setCustomHeaderDrafts(current => {
      const next = { ...current }
      delete next[columnName]
      return next
    })
    setColumnMappings(current => {
      const next = { ...current }
      delete next[columnName]
      return next
    })
  }

  const removePreviewRow = (rowNumber: number) => {
    const sourceRows = sourceRowsFromPreview()
    const index = result?.rows.findIndex(preview => preview.row.row_number === rowNumber) ?? -1
    if (index >= 0 && sourceRows[index]) {
      const removedRow = sourceRows[index]
      const existingDraft = draftRows[rowNumber]
      setUndoStack(prev => [...prev, { row: removedRow, index, rowNumber, draft: existingDraft }])
      sourceRows.splice(index, 1)
      applySourceRows(sourceRows)
      setDraftRows(prev => removeRowDraft(prev, rowNumber))
      setSelectedRowNumbers(prev => {
        const next = new Set(prev)
        next.delete(rowNumber)
        return next
      })
      const maxPage = Math.max(1, Math.ceil(sourceRows.length / previewPageSize))
      if (previewPage > maxPage) setPreviewPage(maxPage)
      toast({
        title: language === 'vi' ? 'Đã xóa dòng' : 'Row deleted',
        description:
          language === 'vi'
            ? `Đã xóa dòng ${rowNumber}. Nhấn Hoàn tác để khôi phục.`
            : `Deleted row ${rowNumber}. Click Undo to restore.`,
      })
    }
  }

  const undoLastDelete = () => {
    if (undoStack.length === 0) return
    const last = undoStack[undoStack.length - 1]
    const sourceRows = sourceRowsFromPreview()
    const insertIdx = Math.min(last.index, sourceRows.length)
    sourceRows.splice(insertIdx, 0, last.row)
    applySourceRows(sourceRows)
    if (last.draft) setDraftRows(prev => ({ ...prev, [last.rowNumber]: last.draft! }))
    setUndoStack(prev => prev.slice(0, prev.length - 1))
    toast({
      title: language === 'vi' ? 'Đã hoàn tác' : 'Action undone',
      description: language === 'vi' ? `Đã khôi phục dòng ${last.rowNumber}.` : `Restored row ${last.rowNumber}.`,
      variant: 'success',
    })
  }

  const bulkUpdateSelected = (
    updates: Partial<{
      execution_source: string
      brand_name: string
      platform_name: string
      studio: string
      agency: string
      agency_code: string
    }>,
  ) => {
    if (selectedRowNumbers.size === 0) return
    const sourceRows = sourceRowsFromPreview()
    let changed = false
    result?.rows.forEach((preview, index) => {
      if (selectedRowNumbers.has(preview.row.row_number) && sourceRows[index]) {
        let row = sourceRows[index]
        if (updates.execution_source !== undefined) {
          row = { ...row, 'Execution Source': updates.execution_source }
          changed = true
        }
        if (updates.brand_name !== undefined) {
          row = { ...row, Brand: updates.brand_name }
          changed = true
        }
        if (updates.platform_name !== undefined) {
          row = { ...row, Platform: updates.platform_name }
          changed = true
        }
        if (updates.studio !== undefined) {
          row = { ...row, Studio: updates.studio }
          changed = true
        }
        if (updates.agency_code !== undefined || updates.agency !== undefined) {
          const agencyLabel =
            updates.agency || (updates.agency_code ? agencyDisplayLabel(updates.agency_code as AgencyCode) : '')
          const customFields = { ...((row.custom_fields as Record<string, string> | undefined) ?? {}) }
          customFields.Agency = agencyLabel
          row = { ...row, Agency: agencyLabel, custom_fields: customFields }
          if (updates.execution_source === undefined && updates.agency_code) {
            row['Execution Source'] = executionSourceForAgency(updates.agency_code as AgencyCode)
          }
          changed = true
        }
        sourceRows[index] = row
      }
    })
    if (changed) {
      applySourceRows(sourceRows)
      setDraftRows({})
      toast({
        title: language === 'vi' ? 'Cập nhật hàng loạt thành công' : 'Bulk update successful',
        description:
          language === 'vi'
            ? `Đã áp dụng thay đổi cho ${selectedRowNumbers.size} dòng.`
            : `Applied updates to ${selectedRowNumbers.size} rows.`,
        variant: 'success',
      })
    }
  }

  const bulkDeleteSelected = () => {
    if (selectedRowNumbers.size === 0) return
    const sourceRows = sourceRowsFromPreview()
    const deletedEntries: DeletedRowEntry[] = []
    const keptRows: ReturnType<typeof buildScheduleImportPreviewSourceRow>[] = []
    result?.rows.forEach((preview, index) => {
      const rowNum = preview.row.row_number
      if (selectedRowNumbers.has(rowNum) && sourceRows[index]) {
        deletedEntries.push({ row: sourceRows[index], index, rowNumber: rowNum, draft: draftRows[rowNum] })
      } else if (sourceRows[index]) {
        const committedRow = draftRows[rowNum]
          ? commitRowDraftToSource(sourceRows[index], draftRows[rowNum])
          : sourceRows[index]
        keptRows.push(committedRow)
      }
    })
    setUndoStack(prev => [...prev, ...deletedEntries])
    applySourceRows(keptRows)
    const count = selectedRowNumbers.size
    setSelectedRowNumbers(new Set())
    setDraftRows({})
    const maxPage = Math.max(1, Math.ceil(keptRows.length / previewPageSize))
    if (previewPage > maxPage) setPreviewPage(maxPage)
    toast({
      title: language === 'vi' ? 'Đã xóa hàng loạt' : 'Bulk deleted',
      description:
        language === 'vi'
          ? `Đã xóa ${count} dòng. Bạn có thể nhấn Hoàn tác.`
          : `Deleted ${count} rows. You can click Undo.`,
    })
  }

  const archiveCompletedSchedule = async (
    sourceType: ImportSource['type'],
    batchId: string,
    previews: ImportResult['rows'],
    persistedRows: number,
  ) => {
    let plan: ScheduleArchivePlan | null = null
    try {
      plan = planScheduleImportArchive({
        batchId,
        previews,
        brands,
        platforms,
        sourceType,
        sourceFile: sourceType === 'excel' ? originalImportFileRef.current : null,
        maxFileBytes: 4 * 1024 * 1024,
      })
      incompleteArchiveRef.current = plan
      const saved = await persistScheduleArchive(plan)
      const partial = saved.unresolved > 0 || (!saved.originalSourceArchived && sourceType === 'excel')
      incompleteArchiveRef.current = null
      const status = saved.archived
        ? `Đã lưu ${saved.archived} file lịch vào Google Drive (trong đó ${saved.reused} file đã tồn tại).`
        : 'Không có dòng lịch nào có ngữ cảnh đủ an toàn để tự lưu.'
      const note = saved.unresolved
        ? ` ${saved.unresolved} dòng thiếu Brand/Platform/Ngày/Nguồn vận hành nên không tự lưu; cần kiểm tra thủ công.`
        : ''
      const originalNote =
        !saved.originalSourceArchived && sourceType === 'excel'
          ? ' File Excel gốc chưa lưu vì chứa nhiều phạm vi hoặc vượt giới hạn 4 MB; các bản preview đã được phân vùng theo brand.'
          : ''
      return { archiveStatus: status + note + originalNote, archiveIncomplete: partial }
    } catch (error) {
      return {
        archiveStatus: scheduleArchiveFailureMessage(error, persistedRows),
        archiveIncomplete: true,
      }
    }
  }

  const retryCompletedArchive = async () => {
    const plan = incompleteArchiveRef.current
    if (!plan || !completedImport || retryingArchive) return
    setRetryingArchive(true)
    try {
      const saved = await persistScheduleArchive(plan)
      const partial = saved.unresolved > 0 || (!saved.originalSourceArchived && completedImport.source.type === 'excel')
      incompleteArchiveRef.current = null
      setCompletedImport(prev =>
        prev
          ? {
              ...prev,
              archiveStatus:
                `Đồng bộ Drive: ${saved.archived} file (đã tồn tại: ${saved.reused}).` +
                (saved.unresolved ? ` Vẫn còn ${saved.unresolved} dòng chưa phân vùng được.` : '') +
                (!saved.originalSourceArchived && prev.source.type === 'excel'
                  ? ' File Excel gốc không được sao chép vào folder brand.'
                  : ''),
              archiveIncomplete: partial,
            }
          : prev,
      )
    } catch (error) {
      setCompletedImport(prev =>
        prev
          ? {
              ...prev,
              archiveIncomplete: true,
              archiveStatus: scheduleArchiveFailureMessage(error, persistedImportCount(batchPresentationCounts(prev.rows))),
            }
          : prev,
      )
    } finally {
      setRetryingArchive(false)
    }
  }

  const mappedResult = React.useMemo(
    () => (result ? applyImportColumnMappings(result, columnMappings) : null),
    [result, columnMappings],
  )
  const mappedPreviewCounts = React.useMemo(
    () => (mappedResult ? previewPresentationCounts(mappedResult) : null),
    [mappedResult],
  )
  const importableCount = mappedPreviewCounts ? mappedPreviewCounts.ready + mappedPreviewCounts.warning : 0
  const hasAgencySourceConflict = Boolean(
    mappedResult?.rows.some(preview =>
      preview.row.errors.some(error => /conflicts with (?:Execution Source|Agency)/i.test(error)),
    ),
  )
  const hasPendingDrafts = Object.keys(draftRows).length > 0

  const confirmImport = async () => {
    if (
      !result ||
      !batch ||
      !source ||
      hasPendingDrafts ||
      hasAgencySourceConflict ||
      importableCount === 0 ||
      (source.type === 'excel' && (sourceFileStatus !== 'saved' || !sourceFileId))
    ) {
      return
    }
    const completedSource = source
    setBusy(true)
    setImportProgress(null)
    try {
      if (completedSource.type === 'excel') {
        if (!sourceFileId) throw new Error('SCHEDULE_SOURCE_REQUIRED')
        await verifyScheduleSourceFile(sourceFileId)
      }
      const batchRows = await scheduleImportBatchPort.listBatchRows(batch.id)
      const mappedImport = applyImportColumnMappings(result, columnMappings)
      const importResult = await reconcileScheduleImportRows({
        batchId: batch.id,
        previews: mappedImport.rows,
        batchRows,
        initialShifts: existingShifts,
        createShift: shiftService.create,
        reconcileShiftFromImport: (rowNumber, shift) => shiftService.reconcileFromImport(batch.id, rowNumber, shift),
        ...(getAuthMode() === 'supabase'
          ? { createShiftFromImport: (rowNumber, shift) => shiftService.createFromImport(batch.id, rowNumber, shift) }
          : {}),
        refreshShifts: shiftService.getAll,
        updateShift: (shiftId, patch) => shiftService.update(shiftId, patch),
        recordOutcome: async ({ rowNumber, outcome, expectedOutcome, shiftId, failureCode }) => {
          await scheduleImportBatchPort.recordRowOutcome(batch.id, rowNumber, outcome, {
            expectedOutcome,
            shiftId,
            failureCode,
          })
        },
        updateStaffingLabels: async (shiftId, labels, expectedVersion) => {
          const updated = await shiftService.updateStaffingLabels(
            shiftId,
            labels,
            undefined,
            expectedVersion ?? existingShifts.find(s => s.id === shiftId)?.version,
          )
          if (updated) setExistingShifts(prev => prev.map(s => (s.id === updated.id ? updated : s)))
          return updated
        },
        onProgress: ({ processed, total }) => setImportProgress({ processed, total }),
      })
      const importedCount = importResult.imported + importResult.recovered
      const notifyShiftDataChanged = () => {
        invalidatePageCache()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event(SHIFT_DATA_CHANGED_EVENT))
          try {
            window.localStorage.setItem(`${SHIFT_DATA_CHANGED_EVENT}:storage`, `${Date.now()}:${performance.now()}`)
          } catch {
            // Optional cross-tab signal
          }
        }
      }
      if (importResult.retryable > 0 || importResult.readbackFailed > 0) {
        const completedBatch = await scheduleImportBatchPort.markBatchStatus(batch.id, 'failed')
        const finalRows = await scheduleImportBatchPort.listBatchRows(batch.id)
        const archive = await archiveCompletedSchedule(completedSource.type, batch.id, mappedImport.rows, importedCount)
        setCompletedImport({
          source: completedSource,
          batch: completedBatch ?? { ...batch, status: 'failed' },
          rows: finalRows,
          ...archive,
          reconciliation: importResult,
        })
        setResult(null)
        setBatch(null)
        setSource(null)
        setSourceFileStatus('not_required')
        setSourceFileId(null)
        setDraftRows({})
        toast({
          title: t('error'),
          description: `${importedCount} row(s) imported; ${importResult.retryable} row(s) were marked for retry.`,
          variant: 'destructive',
        })
        notifyShiftDataChanged()
        setExistingShifts(await shiftService.getAll())
        onImported?.()
        return
      }
      const completedBatch = await scheduleImportBatchPort.markBatchStatus(batch.id, 'confirmed')
      const finalRows = await scheduleImportBatchPort.listBatchRows(batch.id)
      const archive = await archiveCompletedSchedule(completedSource.type, batch.id, mappedImport.rows, importedCount)
      setCompletedImport({
        source: completedSource,
        batch: completedBatch ?? { ...batch, status: 'confirmed' },
        rows: finalRows,
        ...archive,
        reconciliation: importResult,
      })
      const finalCounts = batchPresentationCounts(finalRows)
      const attention = finalCounts.warning + finalCounts.invalid + finalCounts.duplicate + finalCounts.retryable
      toast({
        title: t('success'),
        description:
          attention > 0
            ? t('importPartialSuccess', { imported: persistedImportCount(finalCounts), attention })
            : t('importCompleted'),
        variant: 'success',
      })
      setResult(null)
      setBatch(null)
      setSource(null)
      setSourceFileStatus('not_required')
      setSourceFileId(null)
      setDraftRows({})
      notifyShiftDataChanged()
      setExistingShifts(await shiftService.getAll())
      onImported?.()
    } catch (error) {
      await scheduleImportBatchPort.markBatchStatus(batch.id, 'failed').catch(() => undefined)
      toast({
        title: t('error'),
        description: translate(safeImportError(error, t('importPreviewLoadError'))),
        variant: 'destructive',
      })
    } finally {
      setImportProgress(null)
      setBusy(false)
    }
  }

  const retryOriginalScheduleSource = async () => {
    const file = originalImportFileRef.current
    if (!batch || source?.type !== 'excel' || !file || busy) return
    setBusy(true)
    setSourceFileStatus('saving')
    try {
      const receipt = await uploadScheduleSourceFile(batch.id, file)
      setSourceFileId(receipt.id)
      setSourceFileStatus('saved')
    } catch (error) {
      setSourceFileStatus('failed')
      toast({
        title: t('error'),
        description: translate(safeImportError(error, t('importSourceRequired'))),
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const cancelImpact: DeletionImpact | null = batch
    ? {
        entity_type: 'schedule_import',
        entity_id: batch.id,
        entity_name: batch.source_name,
        action: 'delete',
        consequence: 'This unconfirmed import preview will be removed. No shifts have been created yet.',
        reversible: false,
        related_records: [],
      }
    : null

  const removePreview = async (reason: string) => {
    if (!batch || !currentUser) return
    try {
      await scheduleImportBatchPort.removeBatch(batch.id, currentUser.id, reason)
      clearPreviewForNewImport()
      toast({ title: 'Import preview removed', variant: 'success' })
    } catch (error) {
      toast({
        title: t('error'),
        description: translate(safeImportError(error, t('importPreviewLoadError'))),
        variant: 'destructive',
      })
      throw error
    }
  }

  const uniquePreviewBrands = React.useMemo(
    () => (result ? [...new Set(result.rows.map(p => p.row.brand_name).filter(Boolean))].sort() : []),
    [result],
  )
  const uniquePreviewPlatforms = React.useMemo(
    () => (result ? [...new Set(result.rows.map(p => p.row.platform_name).filter(Boolean))].sort() : []),
    [result],
  )
  const uniquePreviewStudios = React.useMemo(
    () => (result ? [...new Set(result.rows.map(p => p.row.studio).filter(Boolean))].sort() : []),
    [result],
  )
  const uniquePreviewCampaigns = React.useMemo(
    () => (result ? [...new Set(result.rows.map(p => p.row.campaign_name).filter(Boolean))].sort() : []),
    [result],
  )

  const visiblePreviews = React.useMemo(() => {
    if (!mappedResult) return []
    return mappedResult.rows.filter(preview => {
      const status = previewStatusForRow(preview)
      if (previewFilter !== 'all' && previewFilter !== status) return false
      if (filterBrand !== 'all' && preview.row.brand_name !== filterBrand) return false
      if (filterPlatform !== 'all' && preview.row.platform_name !== filterPlatform) return false
      if (filterStudio !== 'all' && (preview.row.studio || '') !== filterStudio) return false
      if (filterCampaign !== 'all' && (preview.row.campaign_name || '') !== filterCampaign) return false
      if (filterAgency !== 'all') {
        const rowAgency = preview.row.custom_fields?.Agency || preview.row.agency_code
        if (!matchesAgencyFilter(rowAgency, filterAgency)) return false
      }
      if (filterDate.trim() && !preview.row.date.includes(filterDate.trim())) return false
      if (filterValidation === 'valid' && (preview.row.errors.length > 0 || preview.row.warnings.length > 0)) return false
      if (filterValidation === 'has_errors' && preview.row.errors.length === 0) return false
      if (filterValidation === 'has_warnings' && preview.row.warnings.length === 0) return false

      const query = previewSearch.trim().toLocaleLowerCase()
      if (!query) return true
      return [
        preview.row.title,
        preview.row.brand_name,
        preview.row.platform_name,
        preview.row.campaign_name,
        preview.row.execution_source,
        preview.row.studio,
        preview.row.host_names?.join(' ') ?? '',
        preview.row.assistant_names?.join(' ') ?? '',
        preview.row.technical_names?.join(' ') ?? '',
        ...Object.values(preview.row.custom_fields ?? {}),
        String(preview.row.row_number),
      ].some(value => String(value ?? '').toLocaleLowerCase().includes(query))
    })
  }, [
    mappedResult,
    previewFilter,
    previewSearch,
    filterBrand,
    filterPlatform,
    filterStudio,
    filterAgency,
    filterCampaign,
    filterDate,
    filterValidation,
  ])

  const completedCounts = completedImport ? batchPresentationCounts(completedImport.rows) : null
  const previewAttention = mappedPreviewCounts
    ? mappedPreviewCounts.warning + mappedPreviewCounts.invalid + mappedPreviewCounts.duplicate + mappedPreviewCounts.retryable
    : 0
  const draftRowNumbers = mappedResult?.rows.map(preview => preview.row.row_number) ?? []
  const visibleRowNumbers = visiblePreviews.map(preview => preview.row.row_number)
  const paginatedPreviews = React.useMemo(() => {
    const safePage = Math.max(1, Math.min(previewPage, Math.max(1, Math.ceil(visiblePreviews.length / previewPageSize))))
    const start = (safePage - 1) * previewPageSize
    return visiblePreviews.slice(start, start + previewPageSize)
  }, [visiblePreviews, previewPage, previewPageSize])

  const resetColumnFilters = () => {
    setFilterBrand('all')
    setFilterPlatform('all')
    setFilterStudio('all')
    setFilterAgency('all')
    setFilterCampaign('all')
    setFilterDate('')
    setFilterValidation('all')
    setPreviewPage(1)
  }

  const draftChangeFieldValue = (rowNumber: number, row: ImportResult['rows'][number]['row'], field: DraftField) => {
    const committedText = committedRowValue(row, field)
    return draftRows[rowNumber] ? rowDraftValue(draftRows, rowNumber, field, committedText) : committedText
  }

  const wizardStep: 1 | 2 | 3 = completedImport ? 3 : result && source ? 2 : 1

  return {
    currentUser,
    userLoading,
    language,
    t,
    translate,
    sourceKind,
    setSourceKind,
    wizardStep,
    brands,
    platforms,
    campaigns,
    existingShifts,
    googleUrl,
    setGoogleUrl,
    result,
    mappedResult,
    mappedPreviewCounts,
    source,
    batch,
    sourceFileId,
    sourceFileStatus,
    busy,
    masterGate,
    previewFilter,
    setPreviewFilter: (f: ImportPreviewFilter) => {
      setPreviewFilter(f)
      setPreviewPage(1)
    },
    previewSearch,
    setPreviewSearch: (s: string) => {
      setPreviewSearch(s)
      setPreviewPage(1)
    },
    previewPage,
    setPreviewPage,
    previewPageSize,
    setPreviewPageSize: (size: 10 | 20 | 50 | 100) => {
      setPreviewPageSize(size)
      setPreviewPage(1)
    },
    selectedRowNumbers,
    setSelectedRowNumbers,
    customHeaderDrafts,
    setCustomHeaderDrafts,
    columnMappings,
    setColumnMappings,
    customColumnNames,
    cancelOpen,
    setCancelOpen,
    cancelImpact,
    draftRows,
    setDraftRows,
    hasPendingDrafts,
    hasAgencySourceConflict,
    importableCount,
    previewAttention,
    batchAgency,
    setBatchAgency,
    completedImport,
    completedCounts,
    incompleteArchiveRef,
    retryingArchive,
    retryCompletedArchive,
    retryOriginalScheduleSource,
    importProgress,
    filterBrand,
    setFilterBrand,
    filterPlatform,
    setFilterPlatform,
    filterStudio,
    setFilterStudio,
    filterAgency,
    setFilterAgency,
    filterCampaign,
    setFilterCampaign,
    filterDate,
    setFilterDate,
    filterValidation,
    setFilterValidation,
    resetColumnFilters,
    uniquePreviewBrands,
    uniquePreviewPlatforms,
    uniquePreviewStudios,
    uniquePreviewCampaigns,
    visiblePreviews,
    paginatedPreviews,
    draftRowNumbers,
    visibleRowNumbers,
    selectionAllDraft: selectionMatchesRows(selectedRowNumbers, draftRowNumbers),
    selectionAllFiltered:
      !selectionMatchesRows(selectedRowNumbers, draftRowNumbers) &&
      selectionMatchesRows(selectedRowNumbers, visibleRowNumbers),
    deleteConfirmRowNumber,
    setDeleteConfirmRowNumber,
    bulkDeleteConfirmOpen,
    setBulkDeleteConfirmOpen,
    undoStack,
    undoLastDelete,
    bulkModalOpen,
    setBulkModalOpen,
    addColumnModalOpen,
    setAddColumnModalOpen,
    handleFile,
    handleGoogle,
    draftChange,
    draftChangeFieldValue,
    commitRow,
    cancelRow,
    addPreviewRow,
    addCustomColumn,
    renameCustomColumn,
    removeCustomColumn,
    removePreviewRow,
    bulkUpdateSelected,
    bulkDeleteSelected,
    confirmImport,
    removePreview,
    clearPreviewForNewImport,
  }
}
