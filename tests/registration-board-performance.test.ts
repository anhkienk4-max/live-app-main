import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const board = readFileSync('components/features/calendar/ShiftRegistrationBoard.tsx', 'utf8')
const actions = readFileSync('components/features/calendar/ShiftRegistrationActions.tsx', 'utf8')
const workspace = readFileSync('components/v40/calendar/V40CalendarWorkspace.tsx', 'utf8')

test('registration mutations refresh operational data without reloading master data', () => {
  assert.match(board, /const loadReferenceData = React\.useCallback/)
  assert.match(board, /const loadRegistrationOperationalData = React\.useCallback/)
  assert.match(board, /Promise\.all\(\[loadReferenceData\(signal\), loadRegistrationOperationalData\(signal\)\]\)/)
  assert.match(board, /void loadRegistrationOperationalData\(\)/)
  assert.doesNotMatch(board.slice(board.indexOf('const runAction'), board.indexOf('const removalImpact')), /loadReferenceData/)
  assert.doesNotMatch(board.slice(board.indexOf('const runAction'), board.indexOf('const removalImpact')), /brandService\.getAll|platformService\.getAll|campaignService\.getAll|userService\.getAll/)
})

test('successful actions keep their controls guarded through the authoritative refresh', () => {
  const runAction = board.slice(board.indexOf('const runAction'), board.indexOf('const removalImpact'))
  assert.match(runAction, /await action\(\)[\s\S]*const refreshed = await loadRegistrationOperationalData\(\)/)
  assert.ok(runAction.indexOf('const refreshed = await loadRegistrationOperationalData()') < runAction.indexOf('setBusyId(null)'))
  assert.match(board, /const actionId = removalTarget\.kind === 'cancel'[\s\S]*await loadRegistrationOperationalData\(\)[\s\S]*setBusyId\(null\)/)
})

test('late reference data cannot gate or invent operational board state', () => {
  assert.match(board, /if \(userLoading \|\| !currentUser\) return <div data-route-readiness="pending"><ContentSkeleton \/><\/div>/)
  assert.match(board, /const studioOptions = React\.useMemo\(\(\) => buildStudioFilterOptions\(studios\.map/)
  assert.match(board, /brandName\(brands, shift\.brand_id\)/)
  assert.match(board, /platformName\(platforms, shift\.platform_id\)/)
  assert.match(board, /campaignName\(campaigns, shift\.campaign_id\)/)
  assert.match(board, /users\.find\(user => user\.id === registration\.user_id\) \|\| \{ full_name: registration\.user_id \}/)
  assert.doesNotMatch(board, /if \(!shift \|\| !staff\) return null/)
  assert.match(board, /\|\| '—'/)
})

test('operational refreshes ignore stale responses and unmounted boards', () => {
  assert.match(board, /type OperationalLoadState = \{[\s\S]*active: boolean[\s\S]*latest:/)
  assert.match(board, /if \(!isCurrent\(loadVersion\)\)/)
  assert.match(board, /return getLatest\(\)/)
  assert.match(board, /const loadState = state\.current[\s\S]*loadState\.active = true[\s\S]*loadState\.active = false/)
})

test('role dialog opens immediately, reads only selected shift context and never mutates before confirmation', () => {
  assert.match(actions, /<DialogTrigger/)
  assert.match(actions, /if \(!roleDialogOpen \|\| !currentUser\?\.id/)
  assert.match(actions, /withReadDeadline\(\(\) => Promise\.all\(\[/)
  const serviceCalls = [...actions.matchAll(/shiftRegistrationService\.(\w+)\(/g)].map(match => match[1])
  assert.deepEqual(serviceCalls, ['getSegmentsForShift', 'getForShift'])
  assert.match(actions, /return \(\) => controller.abort\(\)/)
  assert.match(actions, /await runEligibleRegistration\(state, selectedRole => onRegister\(selectedRole, state.segment\?\.id\)\)/)
  assert.match(actions, /if \(busyRole \|\| disabled \|\| state.state !== 'eligible' \|\| !segmentReadReady/)
  assert.match(actions, /onClick=\{\(\) => \{ if \(confirmRole\) void runRegister\(confirmRole\) \}\}/)
  assert.doesNotMatch(actions, /onAnimationEnd|onTransitionEnd/)
})

test('registration tabs mount lazily and stop fetching when inactive', () => {
  assert.match(workspace, /const \[visitedTabs, setVisitedTabs\]/)
  assert.doesNotMatch(workspace, /keepMounted value="open"/)
  assert.doesNotMatch(workspace, /keepMounted value="mine"/)
  assert.match(workspace, /visitedTabs\.has\(['"]open['"]\)/)
  assert.match(workspace, /visitedTabs\.has\(['"]mine['"]\)/)
})

test('reference failure cannot be cleared by an unrelated operational refresh', () => {
  assert.match(board, /const loadError = referenceError \|\| operationalError/)
  assert.match(board, /setReferenceError\(error\)/)
  assert.match(board, /setOperationalError\(error\)/)
  assert.match(board, /withReadDeadline\(\(\) => getCalendarReferences\(currentUser\), 30_000, signal\)/)
})
