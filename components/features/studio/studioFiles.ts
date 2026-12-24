import { isShiftRoomEditable, normalizeRoomName, parseStudioImportRows, type StudioRoomRecord, type StudioShiftSummary } from '@/lib/studio/v40StudioEngine'

export async function importStudioFile(file: File): Promise<unknown[][]> {
  if (file.size > 8_000_000) throw new Error('Tệp tối đa 8 MB.')
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error('Chọn tệp CSV hoặc XLSX.')
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true })
  const name = workbook.SheetNames[0]
  if (!name) return []
  return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1 })
}

export async function parseStudioText(raw: string) {
  if (!raw.trim()) return []
  if (raw.length > 8_000_000) throw new Error('Dữ liệu dán vượt quá 8 MB.')
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(raw.replace(/^\uFEFF/, ''), { type: 'string', raw: true })
  return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1, blankrows: false })
}

export function prepareStudioImport(rows: unknown[][], shifts: StudioShiftSummary[], selected: StudioShiftSummary[], rooms: StudioRoomRecord[]) {
  if (!rows.length) return { changes: [], issues: ['Chưa có dữ liệu để nhập.'] }
  const single = rows.every((row) => row.length <= 1) && !shifts.some((shift) => shift.id === String(rows[0]?.[0] ?? '').trim())
    && !/^(shift[_\s]?id|m[ãa]\s*ca)$/i.test(String(rows[0]?.[0] ?? '').trim())
  if (single && rows.length !== selected.length) return { changes: [], issues: ['Số dòng phòng phải bằng số ca đã chọn.'] }
  const tuples = rows.map((row, i): [unknown, unknown] => single ? [selected[i]?.id, row[0]] : [row[0], row[1]])
  const parsed = parseStudioImportRows(tuples, shifts)
  const changes: { shift: StudioShiftSummary; room: string | null }[] = []
  const issues: string[] = []
  for (const row of parsed) {
    const shift = shifts.find((item) => item.id === row.shiftId)
    const room = row.studio ? rooms.find((item) => normalizeRoomName(item.name) === normalizeRoomName(row.studio)) : null
    if (row.error || !shift || !isShiftRoomEditable(shift) || row.studio && !room) {
      issues.push(`Dòng ${row.rowNumber} · ${row.shiftId}: ${row.error ?? (!shift || !isShiftRoomEditable(shift) ? 'Ca không thể chỉnh phòng.' : 'Phòng nằm ngoài danh mục.')}`)
    } else {
      changes.push({ shift, room: room?.name ?? null })
    }
  }
  return { changes, issues }
}

export async function exportStudioFile(sheets: Record<string, (string | number | null)[][]>, name: string, csv = false) {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  for (const [title, values] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(values.map((row) => row.map((cell) =>
      typeof cell === 'string' && /^[\s]*[=+@-]/.test(cell) ? `'${cell}` : cell,
    ))), title)
  }
  XLSX.writeFile(workbook, `${name}.${csv ? 'csv' : 'xlsx'}`, csv ? { bookType: 'csv' } : {})
}
