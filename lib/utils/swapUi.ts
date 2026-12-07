import { hasPermission } from '@/lib/permissions'
import type { SwapRequest, SwapStatus, User } from '@/lib/types/database.types'

export type SwapUiActions = {
  showAccept: boolean
  showCounterpartReject: boolean
  showApprove: boolean
  showReviewerReject: boolean
  showCancel: boolean
}

export type SwapStatusPresentation = {
  label: SwapStatus | 'swapExpired'
  tone: 'warning' | 'info' | 'success' | 'danger' | 'neutral'
}

function replacementFor(swap: SwapRequest): string | null {
  return swap.replacement_staff_id || swap.new_host_id || swap.new_support_id || swap.new_technical_id || swap.counterpart_id || null
}

export function formatSegmentCode(segmentIndex?: number | null): string {
  if (segmentIndex == null) return 'Toàn ca'
  return `K${String(segmentIndex).padStart(2, '0')}`
}

export function formatSegmentTimeRange(startAt?: string | null, endAt?: string | null, timeZone = 'Asia/Ho_Chi_Minh'): string {
  if (!startAt || !endAt) return ''
  try {
    const s = new Date(startAt)
    const e = new Date(endAt)
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    return `${formatter.format(s)}–${formatter.format(e)}`
  } catch {
    return `${startAt}–${endAt}`
  }
}

type SwapHistoryEvent = NonNullable<SwapRequest['approval_history']>[number]

export function isSwapExpiryEvent(event: SwapHistoryEvent): boolean {
  return event.action === 'cancelled' && event.actor_id === 'system'
    && event.reason === 'SWAP_REQUEST_EXPIRED' && event.to_status === 'cancelled'
}

export function getSwapMutationRefreshCode(error: unknown): 'SWAP_REQUEST_EXPIRED' | 'STALE_WRITE' | 'SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED' | 'SHIFT_NOT_SCHEDULED' | null {
  if (!(error instanceof Error)) return null
  const code = 'code' in error ? error.code : undefined
  for (const known of ['SWAP_REQUEST_EXPIRED', 'STALE_WRITE', 'SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED', 'SHIFT_NOT_SCHEDULED'] as const) {
    if (code === known || error.message === known) return known
  }
  return null
}

export function getSwapStatusPresentation(status: SwapStatus, history?: SwapRequest['approval_history']): SwapStatusPresentation {
  const lastEvent = history?.at(-1)
  if (status === 'cancelled' && lastEvent && isSwapExpiryEvent(lastEvent)) return { label: 'swapExpired', tone: 'danger' }
  if (status === 'pending') return { label: status, tone: 'warning' }
  if (status === 'accepted') return { label: status, tone: 'info' }
  if (status === 'approved' || status === 'completed') return { label: status, tone: 'success' }
  if (status === 'rejected' || status === 'cancelled') return { label: status, tone: 'danger' }
  return { label: status, tone: 'neutral' }
}

export function getSwapUiActions(swap: SwapRequest, actor: User | null): SwapUiActions {
  const active = swap.status === 'pending' || swap.status === 'accepted'
  const isProductionMode = swap.mode === 'replacement' || swap.mode === 'exchange'
  const isRequester = actor?.id === swap.requester_id
  const isCounterpart = actor?.id === replacementFor(swap)
  const canReview = Boolean(actor && hasPermission(actor, 'swaps.approve'))
  const participantPending = swap.status === 'pending' && isProductionMode && isCounterpart
  const reviewerAccepted = swap.status === 'accepted' && isProductionMode && canReview

  return {
    showAccept: participantPending,
    showCounterpartReject: participantPending,
    showApprove: reviewerAccepted,
    showReviewerReject: reviewerAccepted,
    showCancel: active && isRequester,
  }
}
