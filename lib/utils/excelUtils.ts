import * as XLSX from 'xlsx'
import { format } from 'date-fns'
import {
  Campaign,
  DashboardUpdate,
  LiveReportImage,
  Report,
  ReportImage,
  StoredFileArtifact,
  ReportMetricKey,
  ScheduleImportRow,
  Shift,
  PlannedStaffingSegmentDraft,
  ShiftRegistration,
  SwapRequest,
  User,
} from '@/lib/types/database.types'
import { getExcelCurrencyNumberFormat } from '@/lib/utils/currency'
import {
  DEFAULT_SHIFT_STAFFING,
  MAX_SHIFT_CAPACITY,
  resolveShiftDateTime,
  shiftDateTimeFields,
} from '@/lib/utils/shiftUtils'
import {
  resolveExecutionSource,
  agencyDisplayLabel,
  normalizeAgencyCode,
  executionSourceForAgency,
  type AgencyCode,
} from '@/lib/utils/executionSource'
export { agencyDisplayLabel, normalizeAgencyCode, type AgencyCode }
import {
  getCanonicalStaffingField,
  getCanonicalStaffingNameField,
  hasScheduleImportEnrichment,
  normalizeScheduleImportSourceRow,
  PreviewStaffingField,
  PreviewStaffingNameField,
  previewStaffingFields,
  type ScheduleImportSourcePresence,
  toCanonicalScheduleImportPreviewRow,
  validateStaffingValues,
} from '@/lib/utils/scheduleImportPreview'

export interface ImportError {
  row: number
  field: string
  message: string
}

export interface ImportPreviewRow {
  row: ScheduleImportRow
  shift?: Omit<Shift, 'id' | 'created_at' | 'updated_at'>
  /**
   * For duplicate rows (where shift was suppressed to avoid creating a duplicate shift),
   * keep the would-be shift draft so reconciliation can enrich the existing shift.
   * This preserves duplicate semantics (validShifts excludes it) while allowing explicit
   * metadata and staffing updates to persist.
  */
  duplicateCandidate?: Omit<Shift, 'id' | 'created_at' | 'updated_at'>
  /** The unique canonical slot used to classify a duplicate as unchanged or enrichment. */
  duplicateReference?: Omit<Shift, 'id' | 'created_at' | 'updated_at'>
  /** True when this row has the exact same slot as an earlier row in the same import file. */
  isInFileDuplicate?: boolean
  /** True when this row enriches an existing DB shift with new fields or staffing. */
  isEnrichment?: boolean
}

export interface ImportResult {
  success: boolean
  rows: ImportPreviewRow[]
  validShifts: Omit<Shift, 'id' | 'created_at' | 'updated_at'>[]
  errors: ImportError[]
  warnings: ImportError[]
  totalRows: number
  validRows: number
  invalidRows: number
  warningRows: number
}

export type EntityMaps = {
  brands: Map<string, string>
  platforms: Map<string, string>
  campaigns: Map<string, string>
}

type ScheduleSheetRow = Record<string, unknown>
type SlashDateOrder = 'day-first' | 'month-first'

const scheduleHeaders = {
  executionSource: ['execution source', 'execution_source', 'nguồn thực hiện', 'nguon thuc hien', 'nguồn', 'nguon', 'loại hình thực hiện', 'loai hinh thuc hien'],
  agencyName: ['agency', 'agency name', 'agency / execution source', 'agency / nguồn thực hiện', 'đơn vị vận hành', 'don vi van hanh', 'agency vận hành', 'agency van hanh', 'đối tác', 'doi tac'],
  date: ['date', 'ngày', 'ngay', 'ngày live', 'ngay live'],
  timeRange: ['time', 'giờ', 'gio', 'shift time', 'time range', 'khung giờ', 'khung gio', 'thời gian', 'thoi gian'],
  startTime: ['start', 'start time', 'giờ bắt đầu', 'gio bat dau', 'từ giờ', 'tu gio'],
  endTime: ['end', 'end time', 'giờ kết thúc', 'gio ket thuc', 'đến giờ', 'den gio'],
  brand: ['brand', 'thương hiệu', 'thuong hieu', 'nhãn hàng', 'nhan hang'],
  platform: ['platform', 'nền tảng', 'nen tang', 'kênh', 'kenh'],
  campaign: ['campaign', 'chiến dịch', 'chien dich'],
  title: ['shift name', 'shift title', 'tên ca', 'ten ca', 'ca', 'mã ca live', 'ma ca live', 'mã ca', 'ma ca', 'tên ca live', 'ten ca live', 'mã phiên live', 'ma phien live', 'mã phiên', 'ma phien'],
  studio: ['studio', 'live studio', 'studio name', 'room', 'live room', 'phòng live', 'phong live', 'phòng livestream', 'phong livestream', 'tên studio', 'ten studio', 'phòng quay', 'phong quay'],
  notes: ['notes', 'note', 'ghi chú', 'ghi chu', 'ghi chú điều phối', 'ghi chu dieu phoi'],
} as const

type ScheduleHeaderField = keyof typeof scheduleHeaders | PreviewStaffingField | PreviewStaffingNameField

const canonicalScheduleHeaders: Record<ScheduleHeaderField, string> = {
  executionSource: 'Execution Source',
  agencyName: 'Agency',
  date: 'Date',
  timeRange: 'Time',
  startTime: 'Start time',
  endTime: 'End time',
  brand: 'Brand',
  platform: 'Platform',
  campaign: 'Campaign',
  title: 'Shift title',
  studio: 'Studio',
  notes: 'Notes',
  host_names: 'host_names',
  assistant_names: 'assistant_names',
  technical_names: 'technical_names',
  required_host_count: 'required_host_count',
  required_support_count: 'required_support_count',
  required_technical_count: 'required_technical_count',
}

const SOURCE_ROW_NUMBER = '__schedule_source_row_number'
const HEADER_SCAN_LIMIT = 100
const HEADER_ERROR_MESSAGE = 'Schedule header was not found. Required columns: Date/Ngày, Time/Khung giờ or Start/End, Brand/Thương hiệu, and Platform/Nền tảng.'

const textValue = (value: unknown): string => {
  if (value && typeof value === 'object') {
    const cell = value as { richText?: Array<{ t?: unknown }>; v?: unknown }
    if (Array.isArray(cell.richText)) return cell.richText.map(part => String(part.t ?? '')).join('')
    if ('v' in cell) return String(cell.v ?? '')
  }
  return String(value ?? '')
}

export const normalizeShiftQualifier = (v?: string | null): string =>
  (v ? v.trim().toLowerCase().replace(/\s+/g, ' ') : '')

export const normalizeLookup = (value: unknown) => textValue(value)
  .normalize('NFKC')
  .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/g, '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .replace(/[_-]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/^\S+$/, token => token.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))
  .toLowerCase()

/**
 * Brand lookup uses the same lossless normalization for master and imported names.
 * Platform and Campaign lookups intentionally continue using normalizeLookup.
 */
export const normalizeBrandName = (value: unknown): string => String(value ?? '')
  .normalize('NFKC')
  .replace(/\u00A0/g, ' ')
  .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/g, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLowerCase()

const normalizedScheduleHeaders = Object.fromEntries(
  Object.entries(scheduleHeaders).map(([field, aliases]) => [
    field,
    aliases.map(normalizeLookup),
  ]),
) as unknown as Record<keyof typeof scheduleHeaders, readonly string[]>

const normalizeEntries = (row: ScheduleSheetRow): Record<string, unknown> => {
  const map: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    map[normalizeLookup(key)] = value
  }
  return map
}

const valueForNormalized = (normalizedRow: Record<string, unknown>, aliases: readonly string[]) => {
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(normalizedRow, alias)) return normalizedRow[alias]
  }
  return undefined
}

const valueFor = (row: ScheduleSheetRow, aliases: readonly string[]) => {
  const normalized = normalizeEntries(row)
  return valueForNormalized(normalized, aliases.map(normalizeLookup))
}

const customFieldValueFor = (row: ScheduleSheetRow, aliases: readonly string[]) => {
  const fields = row.custom_fields
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return undefined
  const names = new Set(aliases.map(normalizeLookup))
  return Object.entries(fields as Record<string, unknown>)
    .find(([name]) => names.has(normalizeLookup(name)))?.[1]
}

const headerFieldFor = (value: unknown): ScheduleHeaderField | undefined => {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  const staffingField = getCanonicalStaffingField(text)
  if (staffingField) return staffingField
  const staffingNameField = getCanonicalStaffingNameField(text)
  if (staffingNameField) return staffingNameField
  const normalized = normalizeLookup(text)
  const entry = (Object.entries(scheduleHeaders) as Array<[keyof typeof scheduleHeaders, readonly string[]]>)
    .find(([, aliases]) => aliases.some(alias => normalizeLookup(alias) === normalized))
  return entry?.[0]
}

const hasRequiredScheduleHeaders = (fields: Set<ScheduleHeaderField>) =>
  fields.has('date') &&
  fields.has('brand') &&
  fields.has('platform') &&
  (fields.has('timeRange') || (fields.has('startTime') && fields.has('endTime')))

function detectScheduleHeaderRow(rawRows: unknown[][]) {
  let best: { index: number; fields: Set<ScheduleHeaderField>; score: number } | null = null
  for (const [index, row] of rawRows.slice(0, HEADER_SCAN_LIMIT).entries()) {
    const fields = new Set(row.map(headerFieldFor).filter((field): field is ScheduleHeaderField => Boolean(field)))
    const score = fields.size + (hasRequiredScheduleHeaders(fields) ? 100 : 0)
    if (!best || score > best.score) best = { index, fields, score }
  }
  return best && hasRequiredScheduleHeaders(best.fields) ? best : null
}

const entityIdFor = (items: Map<string, string>, value: string): { id?: string; ambiguous: boolean } => {
  const normalized = normalizeLookup(value)
  const matches = [...items].filter(([name]) => normalizeLookup(name) === normalized)
  if (matches.length === 1) return { id: matches[0][1], ambiguous: false }
  return { ambiguous: matches.length > 1 }
}

const brandIdFor = (items: Map<string, string>, value: string): { id?: string; ambiguous: boolean } => {
  const normalized = normalizeBrandName(value)
  if (!normalized) return { ambiguous: false }
  const matches = [...items].filter(([name]) => normalizeBrandName(name) === normalized)
  if (matches.length === 1) return { id: matches[0][1], ambiguous: false }
  return { ambiguous: matches.length > 1 }
}

const SLASH_DATE_PATTERN = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

const sourceRowNumberFor = (source: ScheduleSheetRow, index: number) =>
  typeof source[SOURCE_ROW_NUMBER] === 'number' ? source[SOURCE_ROW_NUMBER] as number : index + 2

function inferSlashDateOrder(sourceRows: ScheduleSheetRow[]): {
  order?: SlashDateOrder
  error?: ImportError
} {
  let inferred: SlashDateOrder | undefined

  for (const [index, source] of sourceRows.entries()) {
    const rawDate = valueFor(source, scheduleHeaders.date)
    if (typeof rawDate !== 'string') continue
    const text = rawDate.trim()
    const match = text.match(SLASH_DATE_PATTERN)
    if (!match) continue
    const first = Number(match[1])
    const second = Number(match[2])
    const row = sourceRowNumberFor(source, index)

    // Invalid calendar components (e.g. 32/13/2026 or 00/11/2026) belong to that
    // specific row's validation errors rather than poisoning the whole sheet.
    if (first < 1 || second < 1 || (first > 12 && second > 12)) {
      continue
    }

    const evidence: SlashDateOrder | undefined = first > 12
      ? 'day-first'
      : second > 12
        ? 'month-first'
        : undefined
    if (!evidence) continue
    if (inferred && inferred !== evidence) {
      return {
        order: inferred,
        error: {
          row,
          field: 'date_format',
          message: 'Conflicting slash date formats were found. Use one consistent DD/MM/YYYY or MM/DD/YYYY order in the imported schedule.',
        },
      }
    }
    inferred = evidence
  }

  return { order: inferred }
}

type ExcelDateParts = { y: number; m: number; d: number }

type ExcelDateFormatter = { parse_date_code?: (value: number) => ExcelDateParts }

// SheetJS exposes SSF as a named namespace export in its browser/ESM build. The
// CommonJS build used by Node's ESM interop wraps module.exports under `default`;
// resolve that shape dynamically so webpack does not try to bind a non-existent
// default export while numeric serials continue to decode in Node-based tooling.
const resolveExcelDateFormatter = (): ExcelDateFormatter | undefined => {
  const namespace = XLSX as unknown as { SSF?: ExcelDateFormatter }
  if (namespace.SSF?.parse_date_code) return namespace.SSF

  const cjsModule = Reflect.get(namespace, 'default')
  if (!cjsModule || (typeof cjsModule !== 'object' && typeof cjsModule !== 'function')) return undefined
  const formatter = Reflect.get(cjsModule, 'SSF') as ExcelDateFormatter | undefined
  return formatter?.parse_date_code ? formatter : undefined
}

const parseExcelDateCode = (value: number): ExcelDateParts | undefined =>
  resolveExcelDateFormatter()?.parse_date_code?.(value)

const isValidExcelSerialDate = (value: number): boolean =>
  Number.isFinite(value) && value >= 1 && value <= 2958465 && Math.floor(value) !== 60

const normalizeDate = (value: unknown, slashDateOrder: SlashDateOrder): string => {
  if (typeof value === 'number') {
    if (!isValidExcelSerialDate(value)) return ''
    const parsed = parseExcelDateCode(value)
    if (!parsed) return ''
    const iso = `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
    return validIsoDate(iso) ? iso : ''
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${String(value.getUTCFullYear()).padStart(4, '0')}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`
  }
  const text = String(value ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const serial = Number(text)
    if (isValidExcelSerialDate(serial) && serial >= 30000 && serial <= 100000) {
      const parsed = parseExcelDateCode(serial)
      if (parsed) {
        const iso = `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
        if (validIsoDate(iso)) return iso
      }
    }
  }
  const match = text.match(SLASH_DATE_PATTERN)
  if (match) {
    const first = match[1].padStart(2, '0')
    const second = match[2].padStart(2, '0')
    const [month, day] = slashDateOrder === 'month-first' ? [first, second] : [second, first]
    return `${match[3]}-${month}-${day}`
  }
  const legacyDayFirstMatch = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/)
  if (legacyDayFirstMatch) {
    return `${legacyDayFirstMatch[3]}-${legacyDayFirstMatch[2].padStart(2, '0')}-${legacyDayFirstMatch[1].padStart(2, '0')}`
  }
  return text
}

const isoDateFromParts = (year: string, month: string, day: string) => {
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  return validIsoDate(value) ? value : ''
}

const slashDateCandidates = (value: string) => {
  const match = value.match(SLASH_DATE_PATTERN)
  if (!match) return []
  const [, first, second, year] = match
  return [...new Set([
    isoDateFromParts(year, second, first),
    isoDateFromParts(year, first, second),
  ].filter(Boolean))]
}

type ExternalScheduleIdentity = { date: string; startTime: string; endTime: string }

const externalScheduleIdentity = (value: unknown): ExternalScheduleIdentity | undefined => {
  const match = String(value ?? '').trim().match(/^[A-Z0-9]{2,20}[-_](\d{4})(\d{2})(\d{2})[-_](\d{2})(\d{2})[-_](\d{2})(\d{2})$/i)
  if (!match) return undefined
  const date = isoDateFromParts(match[1], match[2], match[3])
  const startTime = `${match[4]}:${match[5]}`
  const endTime = `${match[6]}:${match[7]}`
  return date && validTime(startTime) && validTime(endTime)
    ? { date, startTime, endTime }
    : { date: '', startTime, endTime }
}

const weekdayNumber = (value: unknown): number | undefined => {
  const normalized = normalizeLookup(value)
  const weekdays: Record<string, number> = {
    sunday: 0, sun: 0, cn: 0, 'chu nhat': 0,
    monday: 1, mon: 1, thu2: 1, 'thu 2': 1, 'thu hai': 1,
    tuesday: 2, tue: 2, thu3: 2, 'thu 3': 2, 'thu ba': 2,
    wednesday: 3, wed: 3, thu4: 3, 'thu 4': 3, 'thu tu': 3,
    thursday: 4, thu: 4, thu5: 4, 'thu 5': 4, 'thu nam': 4,
    friday: 5, fri: 5, thu6: 5, 'thu 6': 5, 'thu sau': 5,
    saturday: 6, sat: 6, thu7: 6, 'thu 7': 6, 'thu bay': 6,
  }
  return weekdays[normalized]
}

function resolveImportDate(
  rawValue: unknown,
  inferredOrder: SlashDateOrder | undefined,
  external: ExternalScheduleIdentity | undefined,
  sourceWeekday: unknown,
): { date: string; error?: string } {
  const text = String(rawValue ?? '').trim()
  if (!text) return { date: '', error: 'Date is required.' }
  const weekday = explicitSourceValue(sourceWeekday) ? weekdayNumber(sourceWeekday) : undefined
  if (explicitSourceValue(sourceWeekday) && weekday === undefined) {
    return { date: '', error: `Weekday "${String(sourceWeekday).trim()}" is not recognized.` }
  }
  if (external && !external.date) return { date: '', error: 'External Shift ID contains an invalid date or time.' }

  let date = ''
  const match = text.match(SLASH_DATE_PATTERN)
  if (match && !inferredOrder) {
    const rawCandidates = slashDateCandidates(text)
    if (rawCandidates.length === 0) {
      return { date: '', error: `Date "${text}" is invalid (neither DD/MM/YYYY nor MM/DD/YYYY).` }
    }
    let candidates = rawCandidates
    if (weekday !== undefined) candidates = candidates.filter(candidate => new Date(`${candidate}T00:00:00Z`).getUTCDay() === weekday)
    if (external) candidates = candidates.filter(candidate => candidate === external.date)
    if (candidates.length === 1) date = candidates[0]
    else if (candidates.length > 1) return { date: '', error: `Date "${text}" is ambiguous; use an unambiguous date or a matching External Shift ID.` }
    else return { date: '', error: `Date "${text}" conflicts with its weekday or External Shift ID.` }
  } else {
    date = normalizeDate(rawValue, inferredOrder ?? 'day-first')
  }

  if (!validIsoDate(date)) {
    if (match) {
      const slashOrder = (inferredOrder ?? 'day-first') === 'month-first' ? 'MM/DD/YYYY' : 'DD/MM/YYYY'
      return { date, error: `Date "${text}" is invalid using the inferred ${slashOrder} order.` }
    }
    return { date, error: `Date "${text}" is invalid or ambiguous.` }
  }
  if (external && external.date !== date) return { date, error: `Date "${text}" does not match External Shift ID date ${external.date}.` }
  if (weekday !== undefined && new Date(`${date}T00:00:00Z`).getUTCDay() !== weekday) {
    return { date, error: `Date ${date} does not match source weekday "${String(sourceWeekday).trim()}".` }
  }
  return { date }
}

const normalizeTime = (value: unknown): string => {
  if (typeof value === 'number') {
    const totalMinutes = Math.round(value * 24 * 60)
    return `${String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const date = value
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  const text = String(value ?? '').trim()
  const match = text.match(/^(\d{1,2}):(\d{2})/)
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : text
}

export interface MultilineTimeSegment {
  segmentIndex: number
  startTime: string
  endTime: string
}

export const parseMultilineTimeSegments = (value: unknown): MultilineTimeSegment[] => {
  const str = String(value ?? '').trim()
  const lines = str.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const segments: MultilineTimeSegment[] = []
  lines.forEach((line, index) => {
    const parts = line.split(/\s*(?:-|–|—|to|đến)\s*/i)
    if (parts.length >= 2) {
      const start = normalizeTime(parts[0])
      const end = normalizeTime(parts[1])
      if (start && end) {
        segments.push({
          segmentIndex: index + 1,
          startTime: start,
          endTime: end === '24:00' ? '00:00' : end,
        })
      }
    }
  })
  return segments
}

export const parseMultilineStaffingNames = (value: unknown): string[][] => {
  const str = String(value ?? '').trim()
  const lines = str.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  return lines.map(line =>
    line.split(/[,;]+/).map(n => n.replace(/\s+/g, ' ').trim()).filter(Boolean)
  )
}

type KaoStaffingSlot = {
  segment_index: number
  start_time: string
  end_time: string
  required_host_count: number
  required_support_count: number
  required_technical_count: number
}

function parseKaoStaffingSlots(value: unknown, declaredCount: unknown): { slots: KaoStaffingSlot[]; error?: string } {
  const text = String(value ?? '').trim()
  const countText = String(declaredCount ?? '').trim()
  if (!text && !countText) return { slots: [] }
  if (!text || !/^\d+$/.test(countText)) return { slots: [], error: 'Staffing slot definitions and a whole-number slot count are both required.' }

  // KAO exports have appeared as canonical lines and as pipe/semicolon-delimited
  // historical cells. A delimiter before the next K## begins a new slot; delimiters
  // within a slot separate its code, time range, and role counts.
  const lines = text
    .split(/\r\n|\n|\r|[|;](?=\s*K\d{1,3}\b)/)
    .map(line => line.trim())
    .filter(Boolean)
  const slots: KaoStaffingSlot[] = []
  for (const line of lines) {
    const fieldSeparator = '(?:\\s+|\\s*[|;]\\s*)'
    const match = line.match(new RegExp(
      `^K(\\d{1,3})${fieldSeparator}(\\d{1,2}:\\d{2})\\s*[-–—]\\s*(\\d{1,2}:\\d{2})${fieldSeparator}H(\\d+)${fieldSeparator}T(\\d+)${fieldSeparator}KT(\\d+)$`,
      'i',
    ))
    if (!match) return { slots: [], error: `Staffing slot "${line}" must use K## start-end H# T# KT#.` }
    const [, rawIndex, startTime, rawEndTime, host, support, technical] = match
    const segmentIndex = Number(rawIndex)
    const endTime = rawEndTime === '24:00' ? '00:00' : rawEndTime
    const counts = [Number(host), Number(support), Number(technical)]
    if (segmentIndex !== slots.length + 1 || !validTime(startTime) || !validTime(endTime)
      || startTime === endTime || counts.some(count => !Number.isInteger(count) || count < 0 || count > MAX_SHIFT_CAPACITY)) {
      return { slots: [], error: 'Staffing slots must be sequential K01…KQ entries with valid times and capacities.' }
    }
    slots.push({
      segment_index: segmentIndex,
      start_time: startTime.padStart(5, '0'),
      end_time: endTime.padStart(5, '0'),
      required_host_count: counts[0],
      required_support_count: counts[1],
      required_technical_count: counts[2],
    })
  }
  if (Number(countText) !== slots.length || slots.length > MAX_SHIFT_CAPACITY) {
    return { slots: [], error: `Declared staffing slot count ${countText} does not match ${slots.length} definitions.` }
  }
  return { slots }
}

function parseNamesBySlot(value: unknown, slots: KaoStaffingSlot[]): { names: Map<number, string[]>; error?: string } {
  const text = (Array.isArray(value) ? value.join('\n') : String(value ?? '')).trim()
  const names = new Map<number, string[]>()
  if (!text || !slots.length) return { names }
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const labeled = lines.some(line => /^K\d{1,3}\s*[:：]/i.test(line))
  if (labeled) {
    for (const line of lines) {
      const match = line.match(/^K(\d{1,3})\s*[:：]\s*(.*)$/i)
      if (!match) return { names, error: 'When staffing names use K## labels, every non-empty line must use a slot label.' }
      const index = Number(match[1])
      if (!slots.some(slot => slot.segment_index === index)) return { names, error: `Staffing names reference unknown slot K${String(index).padStart(2, '0')}.` }
      const values = match[2].split(/[,;]+/).map(name => name.replace(/\s+/g, ' ').trim()).filter(Boolean)
      names.set(index, [...(names.get(index) ?? []), ...values])
    }
    return { names }
  }
  const groups = parseMultilineStaffingNames(text)
  if (groups.length > 1 && groups.length !== slots.length) {
    return { names, error: 'Staffing name lines must match the number of K slots or use explicit K## labels.' }
  }
  if (groups.length === slots.length) slots.forEach((slot, index) => names.set(slot.segment_index, groups[index]))
  else if (slots.length === 1 && groups.length === 1) names.set(slots[0].segment_index, groups[0])
  else if (groups.length > 0) return { names, error: 'Staffing name lines must match the number of K slots or use explicit K## labels.' }
  return { names }
}

const normalizeTimeRange = (value: unknown): [string, string] => {
  const str = String(value ?? '').trim()
  const lines = str.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (lines.length > 1) {
    const firstParts = lines[0].split(/\s*(?:-|–|—|to|đến)\s*/i)
    const lastParts = lines[lines.length - 1].split(/\s*(?:-|–|—|to|đến)\s*/i)
    if (firstParts.length >= 2 && lastParts.length >= 2) {
      return [normalizeTime(firstParts[0]), normalizeTime(lastParts[1])]
    }
  }
  const parts = str.split(/\s*(?:-|–|—|to|đến)\s*/i)
  if (parts.length < 2) return ['', '']
  return [normalizeTime(parts[0]), normalizeTime(parts[1])]
}

const validIsoDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

const explicitSourceValue = (value: unknown) => {
  if (value === null || value === undefined) return false
  if (typeof value === 'number') return Number.isFinite(value)
  const text = String(value).trim()
  return text !== '' && !/^(?:nan|null|undefined)$/i.test(text)
}

const staffingFieldProvided = (source: ScheduleSheetRow, field: PreviewStaffingField | PreviewStaffingNameField) =>
  Object.entries(source).some(([key, value]) => {
    const matched = getCanonicalStaffingField(key) ?? getCanonicalStaffingNameField(key)
    return matched === field && explicitSourceValue(value)
  })

export function parseScheduleRows(
  sourceRows: ScheduleSheetRow[],
  maps: EntityMaps,
  existingShifts: Shift[] = [],
  options: { batchAgency?: AgencyCode | null } = {},
): ImportResult {
  const dateOrder = inferSlashDateOrder(sourceRows)
  if (dateOrder.error) {
    return {
      success: false,
      rows: [],
      validShifts: [],
      errors: [dateOrder.error],
      warnings: [],
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      warningRows: 0,
    }
  }
  const previews: ImportPreviewRow[] = []
  const errors: ImportError[] = []
  const warnings: ImportError[] = []
  const candidates: Array<Omit<Shift, 'id' | 'created_at' | 'updated_at'>> = []

  type ShiftDraft = Omit<Shift, 'id' | 'created_at' | 'updated_at'>
  const normalizeQualifier = normalizeShiftQualifier

  const slotKey = (s: Pick<Shift, 'date' | 'start_time' | 'end_time' | 'brand_id' | 'platform_id'>) =>
    `${s.date}|${normalizeTime(s.start_time)}|${normalizeTime(s.end_time)}|${s.brand_id}|${s.platform_id}`

  const compareShiftQualifiers = (
    a: Pick<Shift, 'studio' | 'campaign_id'>,
    b: Pick<Shift, 'studio' | 'campaign_id'>,
  ): 'distinct' | 'exact' | 'collision' => {
    const stA = normalizeQualifier(a.studio)
    const stB = normalizeQualifier(b.studio)
    const cpA = normalizeQualifier(a.campaign_id)
    const cpB = normalizeQualifier(b.campaign_id)

    // 1. If physical studio differs, they are distinct operational sessions (parallel livestreams)
    if (stA && stB && stA !== stB) return 'distinct'
    // 2. If campaign differs, they are distinct operational sessions (parallel livestreams)
    if (cpA && cpB && cpA !== cpB) return 'distinct'

    // 3. If one specifies a discriminator and the other is blank, identity is ambiguous (collision)
    const studioConflict = (stA && !stB) || (!stA && stB)
    const campaignConflict = (cpA && !cpB) || (!cpA && cpB)
    if (studioConflict || campaignConflict) {
      return 'collision'
    }

    // 4. Qualifiers match (both same studio & campaign, or both empty) -> exact match
    return 'exact'
  }

  const existingSlotMap = new Map<string, Shift[]>()
  for (const s of existingShifts) {
    const key = slotKey(s)
    const list = existingSlotMap.get(key) ?? []
    list.push(s)
    existingSlotMap.set(key, list)
  }
  const candidateSlotMap = new Map<string, ShiftDraft[]>()

  const brandLookupCache = new Map<string, { id?: string; ambiguous: boolean }>()
  const platformLookupCache = new Map<string, { id?: string; ambiguous: boolean }>()
  const campaignLookupCache = new Map<string, { id?: string; ambiguous: boolean }>()

  const cachedBrandIdFor = (value: string) => {
    const norm = normalizeBrandName(value)
    if (!norm) return { ambiguous: false }
    const cached = brandLookupCache.get(norm)
    if (cached) return cached
    const res = brandIdFor(maps.brands, value)
    brandLookupCache.set(norm, res)
    return res
  }

  const cachedPlatformIdFor = (value: string) => {
    const norm = normalizeLookup(value)
    if (!norm) return { ambiguous: false }
    const cached = platformLookupCache.get(norm)
    if (cached) return cached
    const res = entityIdFor(maps.platforms, value)
    platformLookupCache.set(norm, res)
    return res
  }

  const cachedCampaignIdFor = (value: string) => {
    const norm = normalizeLookup(value)
    if (!norm) return { ambiguous: false }
    const cached = campaignLookupCache.get(norm)
    if (cached) return cached
    const res = entityIdFor(maps.campaigns, value)
    campaignLookupCache.set(norm, res)
    return res
  }

  sourceRows.forEach((source, index) => {
    const sourceValues = { ...source }
    delete sourceValues[SOURCE_ROW_NUMBER]
    const normalizedSource = normalizeScheduleImportSourceRow(sourceValues)
    const normalizedRow = normalizeEntries(normalizedSource)
    const normalizedSourceValues = normalizeEntries(sourceValues)
    const rowNumber = sourceRowNumberFor(source, index)
    const rowText = Object.values(normalizedSource).map(value => String(value ?? '')).join(' ').replace(/\s+/g, ' ').trim()
    if (/^total\s*week\s*[1-4]\b/i.test(normalizeLookup(rowText))) return
    const rawDate = valueForNormalized(normalizedRow, normalizedScheduleHeaders.date)
    const [rangeStart, rangeEnd] = normalizeTimeRange(valueForNormalized(normalizedRow, normalizedScheduleHeaders.timeRange))
    const startTime = normalizeTime(valueForNormalized(normalizedRow, normalizedScheduleHeaders.startTime)) || rangeStart
    const rawEndTime = normalizeTime(valueForNormalized(normalizedRow, normalizedScheduleHeaders.endTime)) || rangeEnd
    const endTime = rawEndTime === '24:00' ? '00:00' : rawEndTime
    const brandName = textValue(valueForNormalized(normalizedRow, normalizedScheduleHeaders.brand)).trim()
    const rawPlatformName = textValue(valueForNormalized(normalizedRow, normalizedScheduleHeaders.platform)).trim()
    const platformAlias = normalizeLookup(rawPlatformName)
    const platformName = ['shp', 'shopee', 'shopee live'].includes(platformAlias)
      ? 'Shopee Live'
      : ['tts', 'tiktok', 'tik tok', 'tt shop', 'tiktok shop'].includes(platformAlias)
        ? 'TikTok Shop'
        : rawPlatformName
    const campaignName = String(valueForNormalized(normalizedRow, normalizedScheduleHeaders.campaign) ?? '').trim()
    const suppliedTitle = String(valueForNormalized(normalizedRow, normalizedScheduleHeaders.title) ?? '').trim()
    const title = suppliedTitle || (brandName && platformName ? `${brandName} – ${platformName}` : brandName)
    const externalShiftId = String(customFieldValueFor(normalizedSource, ['External Shift ID', 'External Shift Code', 'Shift ID']) ?? suppliedTitle).trim()
    const externalIdentity = externalScheduleIdentity(externalShiftId)
    const sourceWeekday = customFieldValueFor(normalizedSource, ['Weekday', 'Day of week', 'Ngày trong tuần', 'Thứ'])
    const dateResolution = resolveImportDate(rawDate, dateOrder.order, externalIdentity, sourceWeekday)
    const date = dateResolution.date
    const rawStudio = String(valueForNormalized(normalizedRow, normalizedScheduleHeaders.studio) ?? '')
    const studio = rawStudio.trim()
    const rawExecutionSource = textValue(valueForNormalized(normalizedRow, normalizedScheduleHeaders.executionSource)).trim()
    const executionAgencyCode = normalizeAgencyCode(rawExecutionSource)
    const rawAgencyName = textValue(
      valueForNormalized(normalizedRow, normalizedScheduleHeaders.agencyName)
        ?? customFieldValueFor(normalizedSource, ['agency', 'agency name']),
    ).trim()
    const parsedAgencyCode = rawAgencyName
      ? normalizeAgencyCode(rawAgencyName)
      : executionAgencyCode ?? (options.batchAgency ?? null)
    const agencyCode: AgencyCode | null = parsedAgencyCode
    const agencyExecutionSource = agencyCode
      ? executionSourceForAgency(agencyCode)
      : /^(internal|noi bo)$/i.test(rawAgencyName)
        ? resolveExecutionSource({ explicit: rawAgencyName })
        : undefined
    let executionSource: ReturnType<typeof resolveExecutionSource> | null
    try {
      executionSource = rawExecutionSource && !executionAgencyCode
        ? resolveExecutionSource({ explicit: rawExecutionSource })
        : agencyExecutionSource ?? null
    } catch {
      executionSource = null
    }
    const customFields = normalizedSource.custom_fields && typeof normalizedSource.custom_fields === 'object' && !Array.isArray(normalizedSource.custom_fields)
      ? { ...normalizedSource.custom_fields as Record<string, unknown> }
      : {}
    if (rawAgencyName && !Object.keys(customFields).some(name => ['agency', 'agency name'].includes(normalizeLookup(name)))) {
      customFields.Agency = rawAgencyName
    } else if (agencyCode && !customFields.Agency) {
      customFields.Agency = agencyDisplayLabel(agencyCode)
    }
    const rawNotes = textValue(valueForNormalized(normalizedRow, normalizedScheduleHeaders.notes))
    const notes = rawNotes.trim() ? rawNotes : ''
    const sourcePresence = {
      ...((sourceValues.source_presence as ScheduleImportSourcePresence | undefined) ?? {
      execution_source: Boolean(rawExecutionSource && !executionAgencyCode) || Boolean(rawAgencyName && !normalizeAgencyCode(rawAgencyName) && /^(internal|noi bo)$/i.test(rawAgencyName)),
      agency_code: Boolean(rawAgencyName) || Boolean(executionAgencyCode) || Boolean(options.batchAgency),
      campaign_name: explicitSourceValue(valueForNormalized(normalizedSourceValues, normalizedScheduleHeaders.campaign)),
      studio: explicitSourceValue(valueForNormalized(normalizedSourceValues, normalizedScheduleHeaders.studio)),
      title: explicitSourceValue(valueForNormalized(normalizedSourceValues, normalizedScheduleHeaders.title)),
      notes: explicitSourceValue(valueForNormalized(normalizedSourceValues, normalizedScheduleHeaders.notes)),
      required_host_count: staffingFieldProvided(sourceValues, 'required_host_count'),
      required_support_count: staffingFieldProvided(sourceValues, 'required_support_count'),
      required_technical_count: staffingFieldProvided(sourceValues, 'required_technical_count'),
      host_names: staffingFieldProvided(sourceValues, 'host_names'),
      assistant_names: staffingFieldProvided(sourceValues, 'assistant_names'),
      technical_names: staffingFieldProvided(sourceValues, 'technical_names'),
      }),
      ...(executionAgencyCode ? { execution_source: false, agency_code: true } : {}),
    }
    const staffingValues = {
      required_host_count: normalizedSource.required_host_count,
      required_support_count: normalizedSource.required_support_count,
      required_technical_count: normalizedSource.required_technical_count,
    }
    let staffingNames = {
      host_names: normalizedSource.host_names,
      assistant_names: normalizedSource.assistant_names,
      technical_names: normalizedSource.technical_names,
    }
    const validatedStaffing = validateStaffingValues(staffingValues)
    const rowErrors: string[] = []
    const rowWarnings: string[] = []
    if (dateResolution.error) rowErrors.push(dateResolution.error)
    if (externalIdentity && (externalIdentity.startTime !== startTime || externalIdentity.endTime !== endTime)) {
      rowErrors.push(`Source times ${startTime}-${endTime} do not match External Shift ID times ${externalIdentity.startTime}-${externalIdentity.endTime}.`)
    }
    if (rawAgencyName && !parsedAgencyCode && !/^(internal|noi bo)$/i.test(rawAgencyName)) {
      rowErrors.push(`Agency "${rawAgencyName}" không hợp lệ. Chỉ chấp nhận: ADA, SNAP, Live AI.`)
    }
    const rawAgencyCode = normalizeAgencyCode(rawAgencyName)
    if (rawAgencyCode && executionAgencyCode && rawAgencyCode !== executionAgencyCode) {
      rowErrors.push(`Agency ${agencyDisplayLabel(rawAgencyCode)} conflicts with the Agency value in Execution Source.`)
    }
    if (rawExecutionSource && !executionSource && !executionAgencyCode) rowErrors.push('Execution Source must be Internal or External.')
    if (agencyCode && executionSource && executionSource !== executionSourceForAgency(agencyCode)) {
      rowErrors.push(`Agency ${agencyDisplayLabel(agencyCode)} conflicts with Execution Source. Select ${executionSourceForAgency(agencyCode) === 'internal' ? 'Internal' : 'External'} or change Agency.`)
    }

    if (!date && !dateResolution.error) rowErrors.push('Date is required.')
    else if (!dateResolution.error && !validIsoDate(date)) {
      const slashOrder = dateOrder.order === 'month-first' ? 'MM/DD/YYYY' : 'DD/MM/YYYY'
      rowErrors.push(String(rawDate ?? '').trim().match(SLASH_DATE_PATTERN)
        ? `Date "${String(rawDate).trim()}" is invalid using the inferred ${slashOrder} order.`
        : 'Date must use YYYY-MM-DD, DD/MM/YYYY, or MM/DD/YYYY.')
    }
    if (!startTime) rowErrors.push('Start time is required.')
    else if (!validTime(startTime)) rowErrors.push('Start time must use HH:MM.')
    if (!endTime) rowErrors.push('End time is required.')
    else if (!validTime(endTime)) rowErrors.push('End time must use HH:MM.')
    const resolvedTime = validIsoDate(date) && validTime(startTime) && validTime(endTime)
      ? resolveShiftDateTime(date, startTime, endTime)
      : null
    const rawNameFor = (field: 'host_names' | 'assistant_names' | 'technical_names') =>
      Object.entries(sourceValues).find(([key]) => getCanonicalStaffingNameField(key) === field)?.[1]
    const rawTimeCell = valueForNormalized(normalizedRow, normalizedScheduleHeaders.timeRange)
    const timeLines = String(rawTimeCell ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    const parsedSegments = parseMultilineTimeSegments(rawTimeCell)
    let staffingSegments: PlannedStaffingSegmentDraft[] | undefined
    const slotDefinitionsText = customFieldValueFor(normalizedSource, ['Khung nhân sự', 'Staffing slots', 'Staffing segments'])
    const declaredSlotCount = customFieldValueFor(normalizedSource, ['Số khung', 'Slot count', 'Number of slots'])
    const hasKaoSlotSource = String(slotDefinitionsText ?? '').split(/\r?\n/).some(line => /^K(?:\d|[:\s])/i.test(line.trim()))
    const slotDefinitions = hasKaoSlotSource
      ? parseKaoStaffingSlots(slotDefinitionsText, declaredSlotCount)
      : { slots: [] as KaoStaffingSlot[] }
    if (slotDefinitions.error) rowErrors.push(slotDefinitions.error)
    if (slotDefinitions.slots.length) {
      const roleNames = {
        host: parseNamesBySlot(rawNameFor('host_names'), slotDefinitions.slots),
        support: parseNamesBySlot(rawNameFor('assistant_names'), slotDefinitions.slots),
        technical: parseNamesBySlot(rawNameFor('technical_names'), slotDefinitions.slots),
      }
      for (const [role, parsed] of Object.entries(roleNames)) {
        if (parsed.error) rowErrors.push(`${role}: ${parsed.error}`)
      }
      const parentStart = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5))
      const parentDuration = resolvedTime?.durationMinutes ?? 0
      let previousEnd = -1
      staffingSegments = slotDefinitions.slots.map(slot => {
        const startMinute = Number(slot.start_time.slice(0, 2)) * 60 + Number(slot.start_time.slice(3, 5))
        const endMinute = Number(slot.end_time.slice(0, 2)) * 60 + Number(slot.end_time.slice(3, 5))
        const startOffset = (startMinute - parentStart + 1440) % 1440
        const duration = (endMinute - startMinute + 1440) % 1440
        const endOffset = startOffset + duration
        if (startOffset < previousEnd || endOffset > parentDuration) {
          rowErrors.push(`Staffing segment K${String(slot.segment_index).padStart(2, '0')} overlaps or falls outside the parent shift.`)
        }
        previousEnd = endOffset
        const hostNames = roleNames.host.names.get(slot.segment_index) ?? []
        const supportNames = roleNames.support.names.get(slot.segment_index) ?? []
        const technicalNames = roleNames.technical.names.get(slot.segment_index) ?? []
        if (hostNames.length > slot.required_host_count || supportNames.length > slot.required_support_count
          || technicalNames.length > slot.required_technical_count) {
          rowErrors.push(`Planned names exceed the capacity for staffing segment K${String(slot.segment_index).padStart(2, '0')}.`)
        }
        return {
          ...slot,
          planned_host_names: hostNames,
          planned_support_names: supportNames,
          planned_technical_names: technicalNames,
        }
      })
      const flatten = (values: string[][]) => [...new Set(values.flat())]
      const plannedNames = {
        host: flatten([...roleNames.host.names.values()]),
        support: flatten([...roleNames.support.names.values()]),
        technical: flatten([...roleNames.technical.names.values()]),
      }
      staffingNames = {
        host_names: plannedNames.host.length ? plannedNames.host : staffingNames.host_names,
        assistant_names: plannedNames.support.length ? plannedNames.support : staffingNames.assistant_names,
        technical_names: plannedNames.technical.length ? plannedNames.technical : staffingNames.technical_names,
      }
      sourcePresence.required_host_count = true
      sourcePresence.required_support_count = true
      sourcePresence.required_technical_count = true
    } else if (hasKaoSlotSource) {
      rowErrors.push('Staffing slot count has no valid slot definitions.')
    } else if (timeLines.length > 1) {
      if (parsedSegments.length !== timeLines.length || parsedSegments.some(segment =>
        !validTime(segment.startTime) || !validTime(segment.endTime) || segment.startTime === segment.endTime)) {
        rowErrors.push('Every staffing segment must contain one valid, non-zero time range.')
      } else {
        const groupedNames = {
          host: parseMultilineStaffingNames(rawNameFor('host_names')),
          support: parseMultilineStaffingNames(rawNameFor('assistant_names')),
          technical: parseMultilineStaffingNames(rawNameFor('technical_names')),
        }
        for (const [label, groups] of Object.entries(groupedNames)) {
          if (groups.length > 1 && groups.length !== parsedSegments.length) {
            rowErrors.push(`${label} staffing lines must match the number of time segments.`)
          }
        }
        const parentStart = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5))
        const parentDuration = resolvedTime?.durationMinutes ?? 0
        let previousEnd = -1
        staffingSegments = parsedSegments.map((segment, segmentOffset) => {
          const startMinute = Number(segment.startTime.slice(0, 2)) * 60 + Number(segment.startTime.slice(3, 5))
          const endMinute = Number(segment.endTime.slice(0, 2)) * 60 + Number(segment.endTime.slice(3, 5))
          const startOffset = (startMinute - parentStart + 1440) % 1440
          const duration = (endMinute - startMinute + 1440) % 1440
          const endOffset = startOffset + duration
          if (startOffset < previousEnd || endOffset > parentDuration) {
            rowErrors.push(`Staffing segment ${segment.segmentIndex} overlaps or falls outside the parent shift.`)
          }
          previousEnd = endOffset
          const namesAt = (groups: string[][]) => groups.length === parsedSegments.length ? groups[segmentOffset] : []
          const hostNames = namesAt(groupedNames.host)
          const supportNames = namesAt(groupedNames.support)
          const technicalNames = namesAt(groupedNames.technical)
          return {
            segment_index: segment.segmentIndex,
            start_time: segment.startTime,
            end_time: segment.endTime,
            required_host_count: Math.max(
              sourcePresence.required_host_count ? (validatedStaffing.required_host_count ?? 0) : (validatedStaffing.required_host_count ?? 0),
              hostNames.length,
            ),
            required_support_count: Math.max(
              sourcePresence.required_support_count ? (validatedStaffing.required_support_count ?? 0) : (validatedStaffing.required_support_count ?? 0),
              supportNames.length,
            ),
            required_technical_count: sourcePresence.required_technical_count
              ? Math.max(validatedStaffing.required_technical_count ?? 0, technicalNames.length)
              : technicalNames.length,
            planned_host_names: hostNames,
            planned_support_names: supportNames,
            planned_technical_names: technicalNames,
          }
        })
      }
    }
    if (resolvedTime && !resolvedTime.valid) rowErrors.push(resolvedTime.error || 'Shift duration is invalid.')
    if (resolvedTime?.warning) rowWarnings.push(resolvedTime.warning)
    if (resolvedTime?.crossesMidnight) rowWarnings.push(`Ends on the next day (${resolvedTime.endDate}).`)
    if (!brandName) rowErrors.push('Brand is required.')
    if (!platformName) rowErrors.push('Platform is required.')
    if (!title) rowErrors.push('Shift title is required.')
    const staffingLabels = {
      required_host_count: 'Host',
      required_support_count: 'Support',
      required_technical_count: 'Technical',
    } as const
    previewStaffingFields.forEach(field => {
      if (validatedStaffing[field] === null) {
        rowErrors.push(`Required ${staffingLabels[field]} count must be a whole number from 0 to ${MAX_SHIFT_CAPACITY}.`)
      }
    })

    const brandMatch = cachedBrandIdFor(brandName)
    const platformMatch = cachedPlatformIdFor(platformName)
    const campaignMatch = campaignName ? cachedCampaignIdFor(campaignName) : { ambiguous: false }
    const brandId = brandMatch.id
    const platformId = platformMatch.id
    const campaignId = campaignMatch.id
    if (brandName && brandMatch.ambiguous) rowErrors.push(`Brand "${brandName}" matches multiple master brands.`)
    else if (brandName && !brandId) rowErrors.push(`Brand "${brandName}" was not found.`)
    if (platformName && platformMatch.ambiguous) rowErrors.push(`Platform "${platformName}" matches multiple master-data records.`)
    else if (platformName && !platformId) rowErrors.push(`Platform "${platformName}" was not found.`)
    if (campaignName && campaignMatch.ambiguous) rowErrors.push(`Campaign "${campaignName}" matches multiple master-data records.`)
    else if (campaignName && !campaignId) rowErrors.push(`Campaign "${campaignName}" was not found.`)

    let shift: Omit<Shift, 'id' | 'created_at' | 'updated_at'> | undefined
    let duplicateCandidate: Omit<Shift, 'id' | 'created_at' | 'updated_at'> | undefined
    let duplicateReference: Omit<Shift, 'id' | 'created_at' | 'updated_at'> | undefined
    let isInFileDuplicate = false
    let isEnrichment = false
    if (brandId && platformId && rowErrors.length === 0) {
      shift = {
        execution_source: executionSource,
        agency_code: agencyCode,
        date,
        start_time: startTime,
        end_time: endTime,
        brand_id: brandId,
        platform_id: platformId,
        campaign_id: campaignId,
        title,
        studio: studio || undefined,
        ...staffingNames,
        ...(staffingSegments ? { staffing_segments: staffingSegments } : {}),
        required_host_count: staffingSegments?.length ? Math.max(...staffingSegments.map(segment => segment.required_host_count)) : validatedStaffing.required_host_count!,
        required_support_count: staffingSegments?.length ? Math.max(...staffingSegments.map(segment => segment.required_support_count)) : validatedStaffing.required_support_count!,
        required_technical_count: staffingSegments?.length ? Math.max(...staffingSegments.map(segment => segment.required_technical_count)) : validatedStaffing.required_technical_count!,
        registration_locked: false,
        allow_multi_role: false,
        status: 'scheduled',
        product_notes: notes || undefined,
        ...shiftDateTimeFields(date, startTime, endTime)!,
      }
      const key = slotKey(shift)
      const earlierInSlot = candidateSlotMap.get(key) ?? []
      let inSlotFileComparison: 'none' | 'distinct' | 'exact' | 'collision' = 'none'
      let fileConflictCandidate: ShiftDraft | undefined

      for (const prev of earlierInSlot) {
        const comp = compareShiftQualifiers(prev, shift)
        if (comp === 'exact') {
          inSlotFileComparison = 'exact'
          fileConflictCandidate = prev
          break
        }
        if (comp === 'collision') {
          inSlotFileComparison = 'collision'
          fileConflictCandidate = prev
        }
      }

      if (inSlotFileComparison === 'exact') {
        isInFileDuplicate = true
        duplicateReference = fileConflictCandidate
        duplicateCandidate = shift
        if (!hasScheduleImportEnrichment(duplicateReference ?? shift, shift, sourcePresence)) {
          rowWarnings.push('A shift with the same brand, platform, date, and time already exists.')
        }
        shift = undefined
      } else if (inSlotFileComparison === 'collision') {
        duplicateCandidate = shift
        duplicateReference = fileConflictCandidate
        rowWarnings.push('Xung đột ca (Collision): Cùng khung giờ nhưng không xác định rõ Studio/Campaign để phân biệt.')
        shift = undefined
      } else {
        // Not a duplicate within file: check against existing shifts in DB
        const existingInSlot = existingSlotMap.get(key) ?? []
        let existingComparison: 'none' | 'distinct' | 'exact' | 'collision' = 'none'
        let matchingExisting: Shift | undefined

        for (const existing of existingInSlot) {
          const comp = compareShiftQualifiers(existing, shift)
          if (comp === 'exact') {
            existingComparison = 'exact'
            matchingExisting = existing
            break
          }
          if (comp === 'collision') {
            existingComparison = 'collision'
            matchingExisting = existing
          }
        }

        if (existingComparison === 'exact' && matchingExisting) {
          duplicateReference = matchingExisting
          duplicateCandidate = shift
          if (!hasScheduleImportEnrichment(matchingExisting, shift, sourcePresence)) {
            rowWarnings.push('A shift with the same brand, platform, date, and time already exists.')
          } else {
            isEnrichment = true
          }
          shift = undefined
        } else if (existingComparison === 'collision') {
          duplicateCandidate = shift
          duplicateReference = matchingExisting
          rowWarnings.push('Xung đột ca (Collision): Cùng khung giờ nhưng không xác định rõ Studio/Campaign để phân biệt.')
          shift = undefined
        } else {
          // Distinct new shift!
          earlierInSlot.push(shift)
          candidateSlotMap.set(key, earlierInSlot)
          candidates.push(shift)
        }
      }
    }

    const previewStaffingValues = staffingSegments?.length
      ? {
          required_host_count: Math.max(...staffingSegments.map(segment => segment.required_host_count)),
          required_support_count: Math.max(...staffingSegments.map(segment => segment.required_support_count)),
          required_technical_count: Math.max(...staffingSegments.map(segment => segment.required_technical_count)),
        }
      : staffingValues

    rowErrors.forEach(message => errors.push({ row: rowNumber, field: 'row', message }))
    rowWarnings.forEach(message => warnings.push({ row: rowNumber, field: 'duplicate', message }))
    previews.push({
      row: toCanonicalScheduleImportPreviewRow({
        execution_source: executionSource,
        agency_code: agencyCode,
        custom_fields: Object.fromEntries(Object.entries(customFields).map(([key, value]) => [key, String(value ?? '')])),
        row_number: rowNumber,
        date,
        start_time: startTime,
        end_time: endTime,
        end_date: resolvedTime?.endDate,
        crosses_midnight: resolvedTime?.crossesMidnight,
        duration_minutes: resolvedTime?.durationMinutes,
        brand_name: brandName,
        platform_name: platformName,
        campaign_name: campaignName || undefined,
        title,
        studio: studio || undefined,
        ...staffingNames,
        ...(staffingSegments ? { staffing_segments: staffingSegments } : {}),
        ...previewStaffingValues,
        notes: notes || undefined,
        source_presence: sourcePresence,
        warnings: rowWarnings,
        errors: rowErrors,
      }),
      shift,
      duplicateCandidate,
      duplicateReference,
      isInFileDuplicate,
      isEnrichment,
    })
  })

  const validRows = previews.filter(preview => preview.row.errors.length === 0).length
  const invalidRows = previews.filter(preview => preview.row.errors.length > 0).length
  const warningRows = previews.filter(preview => preview.row.warnings.length > 0).length
  return {
    success: invalidRows === 0,
    rows: previews,
    validShifts: previews.flatMap(preview => preview.shift && preview.row.errors.length === 0 ? [preview.shift] : []),
    errors,
    warnings,
    totalRows: previews.length,
    validRows,
    invalidRows,
    warningRows,
  }
}

class ScheduleImportHeaderError extends Error {}

const headerErrorResult = (): ImportResult => ({
  success: false,
  rows: [],
  validShifts: [],
  errors: [{ row: 0, field: 'header', message: HEADER_ERROR_MESSAGE }],
  warnings: [],
  totalRows: 0,
  validRows: 0,
  invalidRows: 0,
  warningRows: 0,
})

const rowsFromWorksheet = (worksheet: XLSX.WorkSheet): {
  rows: ScheduleSheetRow[]
  hasScheduleHeader: boolean
} => {
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: true,
  })
  const detected = detectScheduleHeaderRow(rawRows)
  if (!detected) return { rows: [], hasScheduleHeader: false }

  const usedCustomNames = new Set<string>()
  const headers = rawRows[detected.index].map(header => {
    const field = headerFieldFor(header)
    if (field) return { canonical: canonicalScheduleHeaders[field], custom: null as string | null }
    const base = String(header ?? '').trim()
    if (!base) return { canonical: null, custom: null }
    let name = base
    let suffix = 2
    while (usedCustomNames.has(name.toLocaleLowerCase())) name = `${base} (${suffix++})`
    usedCustomNames.add(name.toLocaleLowerCase())
    return { canonical: null, custom: name }
  })

  const rows = rawRows.slice(detected.index + 1).flatMap((values, dataIndex) => {
    if (!values.some(value => String(value ?? '').trim() !== '')) return []
    const row: ScheduleSheetRow = { [SOURCE_ROW_NUMBER]: detected.index + dataIndex + 2 }
    const customFields: Record<string, string> = {}
    headers.forEach((header, columnIndex) => {
      const value = values[columnIndex] ?? ''
      if (header.custom) customFields[header.custom] = String(value ?? '')
      else if (header.canonical && (!(header.canonical in row) || String(row[header.canonical] ?? '').trim() === '')) row[header.canonical] = value
    })
    if (Object.keys(customFields).length) row.custom_fields = customFields
    return [row]
  })
  return { rows, hasScheduleHeader: true }
}

const rowsFromWorkbook = (data: ArrayBuffer | string, type: 'array' | 'string') => {
  const workbook = XLSX.read(data, {
    type,
    cellDates: false,
    raw: type === 'string',
  })
  let foundScheduleHeader = false
  let parsedScheduleSheets = 0
  let nextGlobalRowNumber = 2
  const rows: ScheduleSheetRow[] = []

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName]
    if (!worksheet) continue
    const sheetResult = rowsFromWorksheet(worksheet)
    if (!sheetResult.hasScheduleHeader) continue
    foundScheduleHeader = true
    // A sheet containing only a header is intentionally ignored as empty.
    if (sheetResult.rows.length === 0) continue

    parsedScheduleSheets += 1
    const preserveSourceRows = parsedScheduleSheets === 1
    for (const row of sheetResult.rows) {
      if (!preserveSourceRows) {
        row[SOURCE_ROW_NUMBER] = nextGlobalRowNumber
        nextGlobalRowNumber += 1
      } else {
        const sourceRowNumber = row[SOURCE_ROW_NUMBER]
        if (typeof sourceRowNumber === 'number') nextGlobalRowNumber = Math.max(nextGlobalRowNumber, sourceRowNumber + 1)
      }
      rows.push(row)
    }
  }

  if (!foundScheduleHeader) throw new ScheduleImportHeaderError(HEADER_ERROR_MESSAGE)
  return rows
}

const normalizeEntityMaps = (maps: EntityMaps): EntityMaps => ({
  brands: new Map(maps.brands),
  platforms: new Map(maps.platforms),
  campaigns: new Map(maps.campaigns),
})

export function parseScheduleTabularData(
  data: ArrayBuffer | string,
  type: 'array' | 'string',
  maps: EntityMaps,
  existingShifts: Shift[] = [],
  options: { batchAgency?: AgencyCode | null } = {},
): ImportResult {
  try {
    return parseScheduleRows(rowsFromWorkbook(data, type), normalizeEntityMaps(maps), existingShifts, options)
  } catch (error) {
    if (error instanceof ScheduleImportHeaderError) return headerErrorResult()
    throw error
  }
}

export async function importShiftsFromExcel(
  file: File,
  brandsMap: Map<string, string>,
  platformsMap: Map<string, string>,
  campaignsMap: Map<string, string>,
  _usersMap?: Map<string, string>,
  existingShifts: Shift[] = [],
  options: { batchAgency?: AgencyCode | null } = {},
): Promise<ImportResult> {
  try {
    return parseScheduleTabularData(await file.arrayBuffer(), 'array', {
      brands: brandsMap,
      platforms: platformsMap,
      campaigns: campaignsMap,
    }, existingShifts, options)
  } catch {
    return {
      success: false,
      rows: [],
      validShifts: [],
      errors: [{ row: 0, field: 'file', message: 'The Excel file could not be parsed.' }],
      warnings: [],
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      warningRows: 0,
    }
  }
}

const mockGoogleRows: ScheduleSheetRow[] = [{
  Date: format(new Date(Date.now() + 4 * 86400000), 'yyyy-MM-dd'),
  'Start time': '10:00',
  'End time': '13:00',
  Brand: 'TechGear Pro',
  Platform: 'TikTok Shop',
  Campaign: 'Flash Sale Week',
  'Shift title': 'Imported Google Sheets shift',
  Studio: 'Studio A',
  'Required Host count': 1,
  'Required Support count': 1,
  'Required Technical count': 1,
  Notes: 'Mock public CSV boundary.',
}]

const normalizeGoogleSheetsUrl = (url: string) => {
  if (url === 'mock://schedule') return url
  const parsed = new URL(url)
  if (parsed.hostname !== 'docs.google.com') return parsed.toString()
  const match = parsed.pathname.match(/\/spreadsheets\/d\/([^/]+)/)
  if (!match) return parsed.toString()
  const gid = parsed.searchParams.get('gid') || parsed.hash.match(/gid=(\d+)/)?.[1] || '0'
  return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`
}

export async function importShiftsFromGoogleSheetsUrl(
  url: string,
  brandsMap: Map<string, string>,
  platformsMap: Map<string, string>,
  campaignsMap: Map<string, string>,
  existingShifts: Shift[] = [],
  options: { batchAgency?: AgencyCode | null } = {},
): Promise<ImportResult> {
  const maps = normalizeEntityMaps({ brands: brandsMap, platforms: platformsMap, campaigns: campaignsMap })
  if (url === 'mock://schedule') return parseScheduleRows(mockGoogleRows, maps, existingShifts, options)
  const normalizedUrl = normalizeGoogleSheetsUrl(url)
  const response = await fetch(normalizedUrl)
  if (!response.ok) throw new Error('The public Google Sheets CSV could not be loaded.')
  return parseScheduleTabularData(await response.text(), 'string', maps, existingShifts, options)
}

type WorkbookSheet = {
  name: string
  rows: Record<string, unknown>[]
  currencyColumns?: string[]
}

const createWorkbook = (sheets: WorkbookSheet[]) => {
  const workbook = XLSX.utils.book_new()
  sheets.forEach(sheet => {
    const worksheet = XLSX.utils.json_to_sheet(sheet.rows)
    const keys = Object.keys(sheet.rows[0] || {})
    const currencyFormat = getExcelCurrencyNumberFormat()
    sheet.currencyColumns?.forEach(column => {
      const columnIndex = keys.indexOf(column)
      if (columnIndex === -1) return
      sheet.rows.forEach((_row, rowIndex) => {
        const cell = worksheet[XLSX.utils.encode_cell({ c: columnIndex, r: rowIndex + 1 })]
        if (cell?.t === 'n') cell.z = currencyFormat
      })
    })
    worksheet['!cols'] = keys.map(key => ({
      wch: Math.min(50, Math.max(key.length, ...sheet.rows.map(row => String(row[key] ?? '').length))),
    }))
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31))
  })
  return workbook
}

const writeWorkbook = (filename: string, sheets: WorkbookSheet[]) => {
  XLSX.writeFile(createWorkbook(sheets), filename)
}

export const buildWorkbookBytes = (sheets: WorkbookSheet[]): Uint8Array => {
  const arrayBuffer = XLSX.write(createWorkbook(sheets), { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  return new Uint8Array(arrayBuffer)
}

export function downloadScheduleImportErrors(
  result: ImportResult,
  translateMessage?: (message: string) => string,
): void {
  const formatMsg = translateMessage ?? ((message: string) => message)
  writeWorkbook(`schedule_import_errors_${format(new Date(), 'yyyy-MM-dd')}.xlsx`, [{
    name: 'Errors',
    rows: result.rows
      .filter(preview => preview.row.errors.length > 0 || preview.row.warnings.length > 0)
      .map(preview => ({
        Row: preview.row.row_number,
        Date: preview.row.date,
        Time: `${preview.row.start_time}-${preview.row.end_time}`,
        Brand: preview.row.brand_name,
        Platform: preview.row.platform_name,
        Campaign: preview.row.campaign_name || '',
        Title: preview.row.title,
        Studio: preview.row.studio || '',
        'Execution Source': preview.row.execution_source || '',
        Errors: preview.row.errors.map(formatMsg).join('\n'),
        Warnings: preview.row.warnings.map(formatMsg).join('\n'),
      })),
  }])
}

export function exportShiftsToExcel(
  shifts: Shift[],
  brands: Map<string, string>,
  platforms: Map<string, string>,
  campaigns: Map<string, string>,
  users: Map<string, string>,
): void {
  writeWorkbook(`shifts_export_${format(new Date(), 'yyyy-MM-dd')}.xlsx`, [{
    name: 'Shifts',
    rows: shifts.map(shift => {
      const resolved = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time)
      return {
      'Start Date': shift.date,
      'End Date': resolved?.endDate || shift.date,
      'Start Time': shift.start_time,
      'End Time': shift.end_time,
      'Crosses Midnight': Boolean(resolved?.crossesMidnight),
      'Duration Minutes': resolved?.durationMinutes ?? '',
      'Shift Title': shift.title || '',
      Brand: brands.get(shift.brand_id) || shift.brand_id,
      Platform: platforms.get(shift.platform_id) || shift.platform_id,
      Campaign: shift.campaign_id ? campaigns.get(shift.campaign_id) || shift.campaign_id : '',
      Studio: shift.studio || '',
      'Execution Source': shift.execution_source || '',
      Host: (shift.host_names && shift.host_names.length > 0)
        ? shift.host_names.join(', ')
        : (shift.host_id ? (users.get(shift.host_id) || shift.host_id) : ''),
      Support: (shift.assistant_names && shift.assistant_names.length > 0)
        ? shift.assistant_names.join(', ')
        : (shift.support_id ? (users.get(shift.support_id) || shift.support_id) : ''),
      Technical: (shift.technical_names && shift.technical_names.length > 0)
        ? shift.technical_names.join(', ')
        : (shift.technical_id ? (users.get(shift.technical_id) || shift.technical_id) : ''),
      'Required Host': shift.required_host_count ?? 1,
      'Required Support': shift.required_support_count ?? 1,
      'Required Technical': shift.required_technical_count ?? 1,
      'Registration Locked': Boolean(shift.registration_locked),
      Status: shift.status,
      'Live Link': shift.live_link || '',
      Notes: shift.product_notes || (shift as unknown as { notes?: string }).notes || '',
    }}),
  }])
}

export function exportShiftStaffingToExcel(
  shift: Shift,
  registrations: ShiftRegistration[],
  users: Map<string, string>,
): void {
  const resolved = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time)
  writeWorkbook(`shift_staffing_${shift.date}_${shift.id}.xlsx`, [{
    name: 'Staffing',
    rows: registrations.map(registration => ({
      'Shift ID': shift.id,
      Studio: shift.studio || '',
      'Start Date': shift.date,
      'End Date': resolved?.endDate || shift.date,
      Time: `${shift.start_time}-${shift.end_time}`,
      'Duration Minutes': resolved?.durationMinutes ?? '',
      Role: registration.operational_role,
      Staff: users.get(registration.user_id) || registration.user_id,
      Status: registration.status,
      Source: registration.source,
      'Requested At': registration.requested_at,
      'Reviewed By': registration.reviewed_by ? users.get(registration.reviewed_by) || registration.reviewed_by : '',
      'Reviewed At': registration.reviewed_at || '',
      Notes: registration.review_notes || '',
    })),
  }])
}

export function buildScheduleImportTemplateSheets() {
  return [
    {
      name: 'Schedule',
      rows: [{
        Date: format(new Date(Date.now() + 86400000), 'yyyy-MM-dd'),
        'Start time': '09:00',
        'End time': '13:00',
        Brand: 'TechGear Pro',
        Platform: 'TikTok Shop',
        'Execution Source': 'Internal',
        Campaign: 'Flash Sale Week',
        'Shift title': 'Morning product live',
        Studio: 'Studio A',
        'Required Host count': DEFAULT_SHIFT_STAFFING.required_host_count,
        'Required Support count': DEFAULT_SHIFT_STAFFING.required_support_count,
        'Required Technical count': DEFAULT_SHIFT_STAFFING.required_technical_count,
        Notes: 'Product focus and setup notes',
      }],
    },
    {
      name: 'Instructions',
      rows: [
        { Field: 'Date', Format: 'YYYY-MM-DD or DD/MM/YYYY', Required: 'Yes' },
        { Field: 'Start time / End time', Format: 'HH:MM (24 hour)', Required: 'Yes' },
        { Field: 'Brand / Platform', Format: 'Existing name', Required: 'Yes' },
        { Field: 'Execution Source', Format: 'Internal or External; blank legacy imports remain unclassified', Required: 'For new files' },
        { Field: 'Campaign', Format: 'Existing name', Required: 'No' },
        { Field: 'Shift title', Format: 'Text', Required: 'Yes' },
        { Field: 'Studio', Format: 'Text', Required: 'No' },
        { Field: 'Required role counts', Format: 'Whole number >= 1 (defaults to 1 when blank)', Required: 'Yes' },
        { Field: 'Notes', Format: 'Text', Required: 'No' },
      ],
    },
  ]
}

export function downloadExcelTemplate(): void {
  writeWorkbook('shift_import_template.xlsx', buildScheduleImportTemplateSheets())
}

export type ReportExportContext = {
  /** Minimal context for a report whose source Shift is RLS-hidden.
   * It is not a substitute for an editable full Shift. */
  historicalShiftContexts?: Record<string,{
    date:string;start_time:string;end_time:string
    brand_id:string;platform_id:string;campaign_id:string|null
  }>
  shifts: Shift[]
  campaigns: Campaign[]
  users: User[]
  brands: Map<string, string>
  platforms: Map<string, string>
  images?: ReportImage[]
  registrations?: ShiftRegistration[]
  dashboardUpdates?: DashboardUpdate[]
  liveImages?: LiveReportImage[]
  storedFiles?: StoredFileArtifact[]
}

export const REPORT_EXPORT_COLUMN_ORDER = [
  // 1. Shift & Schedule Metadata
  'Report ID',
  'Shift ID',
  'Start Date',
  'End Date',
  'Time',
  'Shift Duration Minutes',
  'Brand',
  'Platform',
  'Campaign',
  'Studio',
  'Host',
  'Support',
  'Technical',

  // 2. Canonical Financial & Sales KPIs
  'Revenue',
  'GMV',
  'Estimated GMV',
  'Orders',
  'SKU Orders',
  'Buyers',
  'Items Sold',
  'Add to Cart',
  'Average Order Value',
  'Average Basket Size',
  'GPM',
  'Advertising Cost',
  'ROI GMV Max',

  // 3. Canonical Viewership & Engagement KPIs
  'Total Views',
  'Total Viewers',
  'Impressions',
  'Current Viewers',
  'Peak Viewers',
  'Engaged Viewers',
  'Average Viewers',
  'Average Watch Time (s)',
  'Product Clicks',
  'CTR',
  'CVR',
  'CTOR',
  'Comment Rate',
  'Likes',
  'Comments',
  'Shares',
  'New Followers',
  'Live Duration Minutes',

  // 4. Report Lifecycle & Approval Metadata
  'Report Status',
  'Metrics Confirmed',
  'Confirmed At',
  'Confirmed By',
  'Submitted At',
  'Submitted By',

  // 5. Narrative & Feedback Fields
  'Traffic Throughout the Session',
  'Platform Vouchers',
  'Shop Vouchers',
  'Best-performing Time Slots',
  'Customer Interest in Products and Gifts',
  'Main Customer Comment Topics',
  'Live Pricing Feedback',
  'Top-selling Products',
  'Issues Encountered During the Live',
] as const

export const REPORT_CURRENCY_COLUMNS = [
  'Revenue',
  'GMV',
  'Estimated GMV',
  'Average Order Value',
  'Average Basket Size',
  'Advertising Cost',
]

export const buildReportExportRows = (reports: Report[], context: ReportExportContext) => reports.map(report => {
  const shift = context.shifts.find(candidate => candidate.id === report.shift_id)
  const historical = shift ? undefined : context.historicalShiftContexts?.[report.id]
  const date = shift?.date ?? historical?.date
  const startTime = shift?.start_time ?? historical?.start_time
  const endTime = shift?.end_time ?? historical?.end_time
  const resolved = date && startTime && endTime
    ? resolveShiftDateTime(date, startTime.slice(0,5), endTime.slice(0,5)) : null
  const campaign = context.campaigns.find(candidate => candidate.id === (shift?.campaign_id ?? historical?.campaign_id))
  const userName = (id?: string) => id ? context.users.find(user => user.id === id)?.full_name || id : ''
  const assignedNames = (role: 'host' | 'support' | 'technical', fallbackId?: string) => {
    const ids = new Set([
      ...(fallbackId ? [fallbackId] : []),
      ...(context.registrations || [])
        .filter(registration => registration.shift_id === shift?.id && registration.operational_role === role && (registration.status === 'approved' || registration.status === 'manually_assigned'))
        .map(registration => registration.user_id),
    ])
    return [...ids].map(userName).join(', ')
  }

  const pMetrics = (report.platform_metrics || {}) as Record<string, unknown>
  const nMetrics = (report.normalized_metrics || {}) as Record<string, unknown>

  const getMetric = (...keys: (ReportMetricKey | string)[]): number | '' => {
    for (const key of keys) {
      const val = pMetrics[key] ?? nMetrics[key]
      if (typeof val === 'number' && Number.isFinite(val)) {
        return val
      }
    }
    return ''
  }

  const revenueVal = getMetric('revenue', 'sales') !== ''
    ? getMetric('revenue', 'sales')
    : (report.revenue ?? '')

  const gmvVal = getMetric('gmv') !== ''
    ? getMetric('gmv')
    : (report.gmv ?? revenueVal)

  const ordersVal = getMetric('orders') !== ''
    ? getMetric('orders')
    : (report.orders ?? '')

  // On Shopee, average_basket_size is a distinct canonical metric. Legacy
  // report.average_order_value is projected from that metric, not independent AOV.
  const aovVal = getMetric('average_order_value') !== ''
    ? getMetric('average_order_value')
    : (report.dashboard_platform === 'shopee_live'
      ? ''
      : (report.average_order_value ?? (typeof revenueVal === 'number' && typeof ordersVal === 'number' && ordersVal > 0 ? revenueVal / ordersVal : '')))

  const liveDurationMinutes = report.live_duration_minutes ?? (
    getMetric('live_duration_seconds') !== '' ? Number(getMetric('live_duration_seconds')) / 60 : ''
  )

  const rawRow: Record<string, unknown> = {
    // 1. Shift & Schedule Metadata
    'Report ID': report.id,
    'Shift ID': report.shift_id,
    'Start Date': date || '',
    'End Date': resolved?.endDate || date || '',
    Time: startTime && endTime ? `${startTime}-${endTime}` : '',
    'Shift Duration Minutes': resolved?.durationMinutes ?? '',
    Brand: context.brands.get(shift?.brand_id ?? historical?.brand_id ?? '') || shift?.brand_id || historical?.brand_id || '',
    Platform: context.platforms.get(shift?.platform_id ?? historical?.platform_id ?? '') || shift?.platform_id || historical?.platform_id || '',
    Campaign: campaign?.name || '',
    Studio: shift?.studio || '',
    Host: assignedNames('host', shift?.host_id),
    Support: assignedNames('support', shift?.support_id),
    Technical: assignedNames('technical', shift?.technical_id),

    // 2. Canonical Financial & Sales KPIs
    Revenue: revenueVal,
    GMV: gmvVal,
    'Estimated GMV': getMetric('estimated_gmv'),
    Orders: ordersVal,
    'SKU Orders': getMetric('sku_orders'),
    Buyers: getMetric('buyers'),
    'Items Sold': getMetric('items_sold'),
    'Add to Cart': getMetric('add_to_cart'),
    'Average Order Value': aovVal,
    'Average Basket Size': getMetric('average_basket_size'),
    GPM: getMetric('gpm'),
    'Advertising Cost': getMetric('advertising_cost'),
    'ROI GMV Max': getMetric('roi_gmv_max'),

    // 3. Canonical Viewership & Engagement KPIs
    'Total Views': getMetric('total_views'),
    'Total Viewers': getMetric('total_viewers'),
    Impressions: getMetric('impressions'),
    'Current Viewers': getMetric('current_viewers'),
    'Peak Viewers': getMetric('pcu', 'peak_concurrent_viewers') !== '' ? getMetric('pcu', 'peak_concurrent_viewers') : (report.peak_viewer ?? ''),
    'Engaged Viewers': getMetric('engaged_viewers'),
    // Shopee legacy average_viewer is actually total_viewers; TikTok uses
    // current_viewers. Never export either under a misleading average label.
    'Average Viewers': getMetric('average_viewers', 'average_concurrent_viewers') !== ''
      ? getMetric('average_viewers', 'average_concurrent_viewers')
      : (report.dashboard_platform === 'other' ? (report.average_viewer ?? '') : ''),
    'Average Watch Time (s)': getMetric('average_view_duration_seconds'),
    // Shopee legacy product_clicks is projected from add_to_cart; it is not
    // an independent product-click KPI.
    'Product Clicks': getMetric('product_clicks') !== ''
      ? getMetric('product_clicks')
      : (report.dashboard_platform === 'shopee_live' ? '' : (report.product_clicks ?? '')),
    CTR: getMetric('ctr', 'live_ctr', 'click_rate') !== '' ? getMetric('ctr', 'live_ctr', 'click_rate') : (report.ctr ?? ''),
    CVR: getMetric('conversion_rate', 'click_to_order_rate') !== '' ? getMetric('conversion_rate', 'click_to_order_rate') : (report.cvr ?? ''),
    CTOR: getMetric('ctor'),
    'Comment Rate': getMetric('comment_rate'),
    Likes: getMetric('likes') !== '' ? getMetric('likes') : (report.likes ?? ''),
    Comments: getMetric('comments') !== '' ? getMetric('comments') : (report.comments ?? ''),
    Shares: getMetric('shares') !== '' ? getMetric('shares') : (report.shares ?? ''),
    'New Followers': getMetric('new_followers'),
    'Live Duration Minutes': liveDurationMinutes,

    // 4. Report Lifecycle & Approval Metadata
    'Report Status': report.status || (report.metrics_confirmed ? 'confirmed' : 'draft'),
    'Metrics Confirmed': Boolean(report.metrics_confirmed),
    'Confirmed At': report.confirmed_at || '',
    'Confirmed By': userName(report.confirmed_by),
    'Submitted At': report.created_at,
    'Submitted By': userName(report.submitted_by),

    // 5. Narrative & Feedback Fields
    'Traffic Throughout the Session': report.final_recap?.traffic_summary || '',
    'Platform Vouchers': report.final_recap?.platform_vouchers || '',
    'Shop Vouchers': report.final_recap?.shop_vouchers || '',
    'Best-performing Time Slots': report.final_recap?.best_performing_time_slots || '',
    'Customer Interest in Products and Gifts': report.final_recap?.customer_product_gift_interest || '',
    'Main Customer Comment Topics': report.final_recap?.main_comment_topics || '',
    'Live Pricing Feedback': report.final_recap?.live_price_feedback || '',
    'Top-selling Products': report.final_recap?.top_selling_products || '',
    'Issues Encountered During the Live': report.final_recap?.live_issues || '',
  }

  const orderedRow: Record<string, unknown> = {}
  for (const col of REPORT_EXPORT_COLUMN_ORDER) {
    orderedRow[col] = rawRow[col] ?? ''
  }
  return orderedRow
})

export function exportReportsToExcel(reports: Report[], context: ReportExportContext): void {
  writeWorkbook('reports_filtered_' + format(new Date(), 'yyyy-MM-dd') + '.xlsx', [{
    name: 'Reports',
    rows: buildReportExportRows(reports, context),
    currencyColumns: REPORT_CURRENCY_COLUMNS,
  }])
}

export function exportReportDetailToExcel(report: Report, context: ReportExportContext): void {
  writeWorkbook('report_' + report.id + '.xlsx', [{
    name: 'Report',
    rows: buildReportExportRows([report], context),
    currencyColumns: REPORT_CURRENCY_COLUMNS,
  }])
}

const workbookScalar = (value: unknown): string | number | boolean => {
  if (value === null) return '(null)'
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'string' || typeof value === 'boolean') return value
  return JSON.stringify(value) ?? ''
}

function buildAllMetricRows(report: Report): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  const append = (source: string, entries: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) {
      if (value === undefined) continue
      let meaning = ''
      if (report.dashboard_platform === 'shopee_live' && key === 'average_viewer' && source === 'report_fields') {
        meaning = 'Legacy projection of total_viewers; not average concurrent viewers'
      }
      if (report.dashboard_platform === 'shopee_live' && key === 'product_clicks' && source === 'report_fields') {
        meaning = 'Legacy projection of add_to_cart; not independent product clicks'
      }
      rows.push({
        'Report ID': report.id,
        Source: source,
        'Metric Key': key,
        Value: workbookScalar(value),
        'Semantic Note': meaning,
      })
    }
  }

  append('platform_metrics', report.platform_metrics || {})
  append('normalized_metrics', report.normalized_metrics || {})
  append('report_fields', {
    revenue: report.revenue,
    gmv: report.gmv,
    orders: report.orders,
    peak_viewer: report.peak_viewer,
    average_viewer: report.average_viewer,
    viewers: report.viewers,
    product_clicks: report.product_clicks,
    ctr: report.ctr,
    cvr: report.cvr,
    average_order_value: report.average_order_value,
    live_duration_minutes: report.live_duration_minutes,
    likes: report.likes,
    comments: report.comments,
    shares: report.shares,
  })
  return rows.length ? rows : [{ 'Report ID': report.id, Source: 'none', 'Metric Key': '', Value: '', 'Semantic Note': 'No metrics recorded' }]
}

function buildLiveTimelineRows(report: Report, context: ReportExportContext): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  for (const snapshot of (context.dashboardUpdates ?? []).filter(item => item.shift_id === report.shift_id)) {
    const append = (source: string, metrics: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(metrics).sort(([a], [b]) => a.localeCompare(b))) {
        if (value === undefined) continue
        rows.push({
          'Shift ID': report.shift_id,
          'Snapshot ID': snapshot.id,
          'Captured Time': snapshot.time,
          'Metric Source': source,
          'Metric Key': key,
          Value: workbookScalar(value),
          Notes: snapshot.notes ?? '',
          'Screenshot Reference': snapshot.screenshot_storage_path ?? snapshot.screenshot_url ?? '',
          'Recorded At': snapshot.created_at,
        })
      }
    }
    append('snapshot_fields', {
      revenue: snapshot.revenue,
      gmv: snapshot.gmv,
      orders: snapshot.orders,
      peak_viewers: snapshot.peak_viewers,
      current_viewers: snapshot.current_viewers,
      total_views: snapshot.total_views,
      total_viewers: snapshot.total_viewers,
      likes: snapshot.likes,
      comments: snapshot.comments,
      shares: snapshot.shares,
    })
    append('normalized_metrics', snapshot.normalized_metrics ?? {})
  }
  return rows.length ? rows : [{
    'Shift ID': report.shift_id,
    'Snapshot ID': '',
    'Captured Time': '',
    'Metric Source': 'none',
    'Metric Key': '',
    Value: '',
    Notes: 'No dashboard snapshots recorded for this shift',
    'Screenshot Reference': '',
    'Recorded At': '',
  }]
}

function buildEvidenceRows(report: Report, context: ReportExportContext): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = []
  const append = (kind: string, id: string, field: string, value: unknown, time = '') => {
    if (value === undefined || value === null) return
    const raw = String(workbookScalar(value))
    // Excel cells are limited to 32,767 characters; split OCR/evidence safely.
    for (let offset = 0; offset < raw.length || offset === 0; offset += 30000) {
      rows.push({
        'Report ID': report.id,
        Type: kind,
        'Source ID': id,
        Field: field,
        'Chunk Index': Math.floor(offset / 30000) + 1,
        Value: raw.slice(offset, offset + 30000),
        'Recorded At': time,
      })
    }
  }
  for (const image of (context.images ?? []).filter(item => item.report_id === report.id)) {
    append('dashboard_image', image.id, 'image_type', image.image_type, image.created_at)
    append('dashboard_image', image.id, 'original_name', image.original_name, image.created_at)
    append('dashboard_image', image.id, 'image_url', image.image_url, image.created_at)
    append('dashboard_image', image.id, 'storage_path', image.storage_path, image.created_at)
  }
  for (const image of (context.liveImages ?? []).filter(item => item.report_id === report.id)) {
    append('live_image', image.id, 'category', image.category, image.created_at)
    append('live_image', image.id, 'file_url', image.file_url, image.created_at)
    append('live_image', image.id, 'file_name', image.file_name, image.created_at)
  }
  for (const file of (context.storedFiles ?? []).filter(item => item.report_id === report.id && !item.deleted_at)) {
    append('stored_file', file.id, 'logical_category', file.logical_category, file.created_at)
    append('stored_file', file.id, 'provider', file.provider, file.created_at)
    append('stored_file', file.id, 'external_file_id', file.external_file_id, file.created_at)
    append('stored_file', file.id, 'folder_path', file.folder_path, file.created_at)
    append('stored_file', file.id, 'file_name', file.file_name, file.created_at)
    append('stored_file', file.id, 'checksum_sha256', file.checksum_sha256, file.created_at)
  }
  append('report_ocr', report.id, 'ocr_review', report.ocr_review)
  append('report_ocr', report.id, 'raw_ocr_output', report.raw_ocr_output)
  return rows.length ? rows : [{
    'Report ID': report.id,
    Type: 'none',
    'Source ID': '',
    Field: '',
    'Chunk Index': 1,
    Value: 'No evidence metadata recorded',
    'Recorded At': '',
  }]
}

export function buildReportDetailWorkbookBytes(report: Report, context: ReportExportContext): Uint8Array {
  return buildWorkbookBytes([
    {
      name: '01_SUMMARY',
      rows: buildReportExportRows([report], context),
      currencyColumns: REPORT_CURRENCY_COLUMNS,
    },
    { name: '02_ALL_METRICS', rows: buildAllMetricRows(report) },
    { name: '03_LIVE_TIMELINE', rows: buildLiveTimelineRows(report, context) },
    { name: '04_EVIDENCE', rows: buildEvidenceRows(report, context) },
  ])
}
export function exportReportImageMetadataToExcel(
  images: ReportImage[],
  reports: Report[],
): void {
  writeWorkbook(`report_images_${format(new Date(), 'yyyy-MM-dd')}.xlsx`, [{
    name: 'Images',
    rows: buildReportImageMetadataRows(images, reports),
  }])
}

export function buildReportImageMetadataRows(
  images: ReportImage[],
  reports: Report[],
): Record<string, unknown>[] {
  const reportIds = new Set(reports.map(report => report.id))
  return images.filter(image => reportIds.has(image.report_id)).map(image => ({
    'Report ID': image.report_id,
    Category: image.image_type,
    'Original Name': image.original_name || '',
    'Storage Path': image.storage_path || '',
    'Mock URL': image.image_url.startsWith('blob:') ? 'Local mock object URL' : image.image_url,
    'MIME Type': image.mime_type || '',
    'Size Bytes': image.size_bytes || 0,
    'Created At': image.created_at,
  }))
}

export function downloadReportTemplate(): void {
  writeWorkbook('report_template.xlsx', [{
    name: 'Report',
    currencyColumns: ['Revenue', 'GMV', 'Average Order Value'],
    rows: [{
      'Shift ID': '',
      Revenue: 0,
      GMV: 0,
      Orders: 0,
      Viewers: 0,
      'Product Clicks': 0,
      CTR: 0,
      CVR: 0,
      'Average Order Value': 0,
      'Live Duration Minutes': 0,
      'What Went Well': '',
      'Improvement Areas': '',
      'Traffic Throughout the Session': '',
      'Platform Vouchers': '',
      'Shop Vouchers': '',
      'Best-performing Time Slots': '',
      'Customer Interest in Products and Gifts': '',
      'Main Customer Comment Topics': '',
      'Live Pricing Feedback': '',
      'Top-selling Products': '',
      'Issues Encountered During the Live': '',
    }],
  }])
}

export function exportSwapsToExcel(
  swaps: SwapRequest[],
  shifts: Shift[],
  users: Map<string, string>,
  brands: Map<string, string>,
  campaigns: Map<string, string>,
  filename = `swap_requests_${format(new Date(), 'yyyy-MM-dd')}.xlsx`,
): void {
  writeWorkbook(filename, [{
    name: 'Swaps',
    rows: swaps.map(swap => {
      const shift = shifts.find(candidate => candidate.id === swap.shift_id)
      const resolved = shift ? resolveShiftDateTime(shift.date, shift.start_time, shift.end_time) : null
      const originalId = swap.original_staff_id || swap.requester_id
      const replacementId = swap.replacement_staff_id || swap.counterpart_id || swap.new_host_id || swap.new_support_id || swap.new_technical_id
      return {
        'Request ID': swap.id,
        'Shift ID': swap.shift_id,
        'Start Date': shift?.date || '',
        'End Date': resolved?.endDate || shift?.date || '',
        Time: shift ? `${shift.start_time}-${shift.end_time}` : '',
        'Shift Duration Minutes': resolved?.durationMinutes ?? '',
        Brand: shift ? brands.get(shift.brand_id) || shift.brand_id : '',
        Campaign: shift?.campaign_id ? campaigns.get(shift.campaign_id) || shift.campaign_id : '',
        Role: swap.operational_role || (swap.new_support_id ? 'support' : swap.new_technical_id ? 'technical' : 'host'),
        'Original Staff': users.get(originalId) || originalId,
        'Replacement Staff': replacementId ? users.get(replacementId) || replacementId : '',
        Status: swap.status,
        Reason: swap.reason,
        Notes: swap.notes || '',
        'Approval History': (swap.approval_history || [])
          .map(item => `${item.action} by ${users.get(item.actor_id) || item.actor_id} at ${item.at}${item.notes ? `: ${item.notes}` : ''}`)
          .join('\n'),
        'Created At': swap.created_at,
        'Updated At': swap.updated_at,
        Mode: swap.mode || 'replacement',
        'Source Registration': swap.source_registration_id || '',
        'Target Shift': swap.target_shift_id || '',
        'Counterpart Registration': swap.counterpart_registration_id || '',
        'Responded At': swap.responded_at || '',
        'Completed At': swap.completed_at || '',
      }
    }),
  }])
}

export function downloadSwapRequestTemplate(): void {
  writeWorkbook('swap_request_template.xlsx', [{
    name: 'Swap Request',
    rows: [{
      'Shift ID': '',
      Role: 'host',
      'Original Staff Email': '',
      'Replacement Staff Email': '',
      Reason: '',
      Notes: '',
    }],
  }])
}
