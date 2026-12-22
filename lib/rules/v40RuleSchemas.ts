import { z } from 'zod'

export const RULE_REVIEW_STATES = ['unclassified', 'review', 'mapped', 'gap'] as const
export type RuleReviewState = (typeof RULE_REVIEW_STATES)[number]

export const RULE_GUIDANCE_STATUSES = ['pending', 'approved', 'rejected', 'superseded'] as const
export type RuleGuidanceStatus = (typeof RULE_GUIDANCE_STATUSES)[number]

export const opsRuleUpsertReviewSchema = z.object({
  rule_id: z.string().trim().regex(/^QT-[0-9]{2,4}$/),
  review_state: z.enum(RULE_REVIEW_STATES),
  note: z.string().max(2000).nullable().optional(),
  expected_version: z.number().int().positive().nullable().optional(),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const opsRuleSubmitGuidanceSchema = z.object({
  rule_id: z.string().trim().regex(/^QT-[0-9]{2,4}$/),
  brand_id: z.string().trim().min(1).max(120).nullable().optional(),
  platform_id: z.string().trim().min(1).max(120).nullable().optional(),
  campaign_id: z.string().trim().min(1).max(120).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  effective_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  reason: z.string().trim().min(1).max(500),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const opsRuleReviewGuidanceSchema = z.object({
  guidance_id: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().min(1).max(500),
  idempotency_key: z.string().trim().min(8).max(128).optional(),
})

export const opsRuleCommandSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('upsert_review'), payload: opsRuleUpsertReviewSchema }),
  z.object({ operation: z.literal('submit_guidance'), payload: opsRuleSubmitGuidanceSchema }),
  z.object({ operation: z.literal('review_guidance'), payload: opsRuleReviewGuidanceSchema }),
])

export type OpsRuleCommand = z.infer<typeof opsRuleCommandSchema>
