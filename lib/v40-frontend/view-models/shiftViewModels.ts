export {
  buildMonthGridDates,
  buildV40DayEntries,
  buildWeekDates,
  defaultDemoAnchorDate,
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
  layoutV40WeekUnits,
  resolveBrandBadgeColors,
  resolveEventTone,
  shiftStaffingSummary,
  startOfWeekSunday,
  V40_STATUS_LABELS_EN,
  V40_STATUS_LABELS_VI,
  v40WeekScale,
  weekdayLabelVn,
  type V40DayEntry,
  type V40WeekUnit,
} from '../mappers/shiftViewMappers'

export function formatVnd(value: number): string {
  return `${Math.round(value).toLocaleString('vi-VN')} ₫`
}
