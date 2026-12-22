import { z } from 'zod'

export const maintenanceActions = {
  schedule: 'Lịch ca',
  staffing: 'Phân ca và đổi ca',
  live: 'Chỉnh sửa và gỡ mốc trực tiếp',
  reports: 'Nộp và duyệt báo cáo',
  attendance: 'Quản lý công và nhập công',
  storage: 'Kho file vận hành',
  payroll: 'Bảng lương',
} as const

export type MaintenanceAction = keyof typeof maintenanceActions
const action = z.enum(['schedule', 'staffing', 'live', 'reports', 'attendance', 'storage', 'payroll'])
const timestamp = z.string().datetime({ offset: true })
const id = z.string().trim().min(1).max(160)
const phase = z.enum(['reminder', 'start'])
export const maintenanceCommand = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('claim'), id: z.string().uuid(), phase }),
  z.object({ operation: z.literal('shown'), id: z.string().uuid(), phase, token: z.string().uuid() }),
  z.object({ operation: z.literal('read'), id: z.string().uuid(), phase }),
  z.object({ operation: z.literal('ack'), id: z.string().uuid(), phase }),
  z.object({ operation: z.literal('list') }),
  z.object({ operation: z.literal('detail'), id: z.string().uuid(), page: z.number().int().min(0).max(100000) }),
  z.object({
    operation: z.literal('create'),
    title: z.string().trim().min(1).max(150),
    message: z.string().trim().min(1).max(2000),
    startsAt: timestamp, endsAt: timestamp,
    reminderMinutes: z.number().int().min(0).max(1440),
    requiresAck: z.boolean(),
    actions: z.array(action).max(7),
    brandId: id.optional(),
    accountIds: z.array(id).max(3000),
  }),
  z.object({ operation: z.literal('cancel'), id: z.string().uuid() }),
  z.object({
    operation: z.literal('grant'), id: z.string().uuid(), action,
    accountId: id, expiresAt: timestamp, reason: z.string().trim().min(1).max(500),
  }),
  z.object({ operation: z.literal('revoke'), id: z.string().uuid(), exceptionId: z.string().uuid() }),
])

export type MaintenanceCommand = z.infer<typeof maintenanceCommand>
export type MaintenancePhase = z.infer<typeof phase>

export interface MaintenanceReceipt {
  shown_at: string | null
  read_at: string | null
  acknowledged_at: string | null
}

export interface MaintenanceNotice extends MaintenanceReceipt {
  id: string
  title: string
  message: string
  starts_at: string
  ends_at: string
  cancelled_at: string | null
  phase: MaintenancePhase
  requires_ack: boolean
  popup_due: boolean
  blocked_actions: MaintenanceAction[]
}

export const maintenanceTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
})

export function maintenanceIctInput(date: Date) {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16)
}

export function maintenanceIctTimestamp(value: string) {
  return new Date(`${value}+07:00`).toISOString()
}
