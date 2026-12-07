import assert from 'node:assert/strict'
import test from 'node:test'

import { getSwapStatusPresentation, getSwapUiActions, getSwapMutationRefreshCode, isSwapExpiryEvent } from '../lib/utils/swapUi.ts'
import type { SwapRequest, User } from '../lib/types/database.types.ts'

const baseSwap = (status: SwapRequest['status']): SwapRequest => ({
  id: 'swap-1',
  shift_id: 'shift-1',
  requester_id: 'requester-1',
  replacement_staff_id: 'replacement-1',
  reason: 'Need replacement coverage',
  mode: 'replacement',
  status,
  created_at: '2032-01-01T00:00:00Z',
  updated_at: '2032-01-01T00:00:00Z',
})

const member: User = {
  id: 'replacement-1',
  email: 'replacement@example.test',
  full_name: 'Replacement',
  role: 'staff',
  system_permission: 'member',
  operational_roles: ['host'],
  status: 'active',
  account_status: 'active',
  join_date: '2032-01-01',
  created_at: '2032-01-01T00:00:00Z',
  updated_at: '2032-01-01T00:00:00Z',
}

const admin: User = { ...member, id: 'admin-1', system_permission: 'admin', role: 'admin' }

function actionNames(actions: ReturnType<typeof getSwapUiActions>) {
  return Object.entries(actions).filter(([, visible]) => visible).map(([name]) => name)
}

test('completed status uses successful presentation', () => {
  assert.deepEqual(getSwapStatusPresentation('completed'), { label: 'completed', tone: 'success' })
})

test('completed swap has no mutation actions', () => {
  assert.deepEqual(actionNames(getSwapUiActions(baseSwap('completed'), admin)), [])
})

test('dual-role replacement Admin gets only participant actions while pending', () => {
  const dualRoleAdmin: User = { ...admin, id: 'replacement-1' }
  assert.deepEqual(actionNames(getSwapUiActions(baseSwap('pending'), dualRoleAdmin)), ['showAccept', 'showCounterpartReject'])
})

test('pending and accepted actions belong to their respective actors', () => {
  const pending = baseSwap('pending')
  assert.deepEqual(actionNames(getSwapUiActions(pending, member)), ['showAccept', 'showCounterpartReject'])
  assert.deepEqual(actionNames(getSwapUiActions(pending, admin)), [])

  const accepted = baseSwap('accepted')
  assert.deepEqual(actionNames(getSwapUiActions(accepted, member)), [])
  assert.deepEqual(actionNames(getSwapUiActions(accepted, admin)), ['showApprove', 'showReviewerReject'])
})

const expiryEvent: NonNullable<SwapRequest['approval_history']>[number] = {
  action: 'cancelled', actor_id: 'system', reason: 'SWAP_REQUEST_EXPIRED',
  from_status: 'accepted', to_status: 'cancelled', at: '2032-01-01T01:00:00Z',
}

test('system expiry is a presentation label only for terminal cancelled requests', () => {
  assert.equal(isSwapExpiryEvent(expiryEvent), true)
  assert.deepEqual(getSwapStatusPresentation('cancelled', [expiryEvent]), { label: 'swapExpired', tone: 'danger' })
  assert.deepEqual(getSwapStatusPresentation('completed', [expiryEvent]), { label: 'completed', tone: 'success' })
  assert.deepEqual(actionNames(getSwapUiActions({ ...baseSwap('cancelled'), approval_history: [expiryEvent] }, admin)), [])
})

test('manual cancellation, missing history and nonterminal history do not display expiry', () => {
  const manual = { ...expiryEvent, actor_id: member.id }
  assert.equal(isSwapExpiryEvent(manual), false)
  assert.equal(getSwapStatusPresentation('cancelled', [manual]).label, 'cancelled')
  assert.equal(getSwapStatusPresentation('cancelled').label, 'cancelled')
  assert.equal(getSwapStatusPresentation('cancelled', [{ ...expiryEvent, reason: 'manual' }]).label, 'cancelled')
  assert.equal(getSwapStatusPresentation('cancelled', [expiryEvent, manual]).label, 'cancelled')
  assert.equal(getSwapStatusPresentation('pending', [expiryEvent]).label, 'pending')
})

test('refresh only on authoritative expiry, assignment and stale mutation errors', () => {
  for (const code of ['SWAP_REQUEST_EXPIRED', 'STALE_WRITE', 'SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED', 'SHIFT_NOT_SCHEDULED'] as const) {
    assert.equal(getSwapMutationRefreshCode(new Error(code)), code)
    assert.equal(getSwapMutationRefreshCode(Object.assign(new Error('RPC failed'), { code })), code)
  }
  assert.equal(getSwapMutationRefreshCode(new Error('other SWAP_REQUEST_EXPIRED text')), null)
  assert.equal(getSwapMutationRefreshCode(new Error('NETWORK_ERROR')), null)
  assert.equal(getSwapMutationRefreshCode(null), null)
})


test('expired PASS and Exchange have no action for any actor and require persisted system history', () => {
  const leader: User = { ...member, id: 'leader-1', system_permission: 'leader' }
  const requester: User = { ...member, id: 'requester-1' }
  for (const mode of ['replacement', 'exchange'] as const) {
    for (const actor of [requester, member, leader, admin, null]) {
      const expired: SwapRequest = { ...baseSwap('cancelled'), mode, counterpart_id: member.id, approval_history: [expiryEvent] }
      assert.deepEqual(actionNames(getSwapUiActions(expired, actor)), [])
      assert.equal(getSwapStatusPresentation(expired.status, expired.approval_history).label, 'swapExpired')
    }
  }
  assert.equal(getSwapMutationRefreshCode(new Error('SHIFT_NOT_SCHEDULED')), 'SHIFT_NOT_SCHEDULED')
  assert.equal(getSwapStatusPresentation('accepted').label, 'accepted')
  assert.equal(getSwapStatusPresentation('cancelled').label, 'cancelled')
})
