import { z } from 'zod'

export const STUDIO_BOOKING_KINDS = [
  'live',
  'production',
  'livecut',
  'prep',
  'training',
  'maintenance',
  'blocked',
] as const

export type StudioBookingKind = (typeof STUDIO_BOOKING_KINDS)[number]

export const studioRoomUpsertSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120),
  brand_id: z.string().trim().min(1).max(120).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  layout: z.string().trim().max(120).nullable().optional(),
  equipment: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  ready: z.boolean().default(true),
  open_minute: z.number().int().min(0).max(1439).default(0),
  close_minute: z.number().int().min(1).max(1440).default(1440),
  setup_minutes: z.number().int().min(0).max(240).default(0),
  clean_minutes: z.number().int().min(0).max(240).default(0),
  hourly_cost_vnd: z.number().int().min(0).max(100_000_000).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  expected_version: z.number().int().positive().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
}).refine((val) => !val.id || val.expected_version !== undefined, {
  message: 'STUDIO_ROOM_VERSION_REQUIRED',
  path: ['expected_version'],
})

export const studioBookingUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  room_id: z.string().trim().min(1).max(120),
  shift_id: z.string().trim().min(1).max(120).nullable().optional(),
  brand_id: z.string().trim().min(1).max(120).nullable().optional(),
  kind: z.enum(STUDIO_BOOKING_KINDS),
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(2000).nullable().optional(),
  start_at: z.string().datetime({ offset: true }),
  end_at: z.string().datetime({ offset: true }),
  expected_version: z.number().int().positive().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
}).refine((val) => !val.id || val.expected_version !== undefined, {
  message: 'STUDIO_BOOKING_VERSION_REQUIRED',
  path: ['expected_version'],
})

export const studioCancelBookingSchema = z.object({
  id: z.string().uuid(),
  expected_version: z.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const studioAssignmentItemSchema = z.object({
  shift_id: z.string().trim().min(1).max(120),
  studio: z.string().trim().max(120).nullable(),
})

export const studioBatchAssignSchema = z.object({
  assignments: z.array(studioAssignmentItemSchema).min(1).max(500),
  expected_versions: z.record(z.string(), z.number().int().positive()),
  reason: z.string().trim().min(1).max(500),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const studioUndoBatchSchema = z.object({
  event_id: z.string().uuid(),
  reason: z.string().trim().min(1).max(500),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const studioSavePlanSchema = z.object({
  name: z.string().trim().min(1).max(160),
  assignments: z.array(studioAssignmentItemSchema).min(1).max(500),
  notes: z.string().max(1000).nullable().optional(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const studioArchivePlanSchema = z.object({
  plan_id: z.string().uuid(),
})

export const studioCommandSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('upsert_room'), payload: studioRoomUpsertSchema }),
  z.object({ operation: z.literal('upsert_booking'), payload: studioBookingUpsertSchema }),
  z.object({ operation: z.literal('cancel_booking'), payload: studioCancelBookingSchema }),
  z.object({ operation: z.literal('batch_assign'), payload: studioBatchAssignSchema }),
  z.object({ operation: z.literal('undo_batch'), payload: studioUndoBatchSchema }),
  z.object({ operation: z.literal('save_plan'), payload: studioSavePlanSchema }),
  z.object({ operation: z.literal('archive_plan'), payload: studioArchivePlanSchema }),
])

export type StudioCommand = z.infer<typeof studioCommandSchema>
