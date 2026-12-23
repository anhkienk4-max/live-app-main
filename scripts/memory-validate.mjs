import fs from 'node:fs'
import path from 'node:path'
import { MEMORY_DIR, ROOT, readJson, deriveRepository, generatedMarkdown, projectStatePointer, git } from './project-memory-lib.mjs'

const required = ['current-state.json', 'modules.json', 'business-rules.json', 'flows.json', 'ui-contracts.json', 'data-contracts.json', 'permissions.json', 'defects.json', 'release-gates.json']
const errors = []
const fail = (message) => errors.push(message)
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const records = {}

for (const name of required) {
  const absolute = path.join(MEMORY_DIR, name)
  if (!fs.existsSync(absolute)) {
    fail(`missing ${name}`)
    continue
  }
  try {
    records[name] = readJson(name)
  } catch (error) {
    fail(`invalid JSON in ${name}: ${error.message}`)
  }
}

for (const [name, record] of Object.entries(records)) {
  if (!isObject(record)) {
    fail(`${name} must contain a JSON object`)
    continue
  }
  if (record.schema_version !== 1) fail(`${name} must declare schema_version 1`)
  if (typeof record.record_type !== 'string') fail(`${name} must declare record_type`)
}

const state = records['current-state.json']
const modules = records['modules.json']
const rules = records['business-rules.json']
const defects = records['defects.json']
const memoryOnlyPaths = new Set([
  'project-memory/current-state.json',
  'project-memory/generated/project-memory.md',
  'PROJECT_STATE.md',
])

const commitExists = (sha) => {
  try {
    git(['cat-file', '-e', sha + '^{commit}'])
    return true
  } catch {
    return false
  }
}

const expectedOriginRepository = 'anhkienk4-max/live-app-main'
const originIsExpectedRepository = () => {
  try {
    const remote = git(['remote', 'get-url', 'origin'])
    const scp = /^(?:git@github\.com:)(.+?)(?:\.git)?$/i.exec(remote)
    const url = scp ? null : new URL(remote)
    const repository = scp?.[1] || (url && ['https:', 'ssh:'].includes(url.protocol) && url.hostname.toLowerCase() === 'github.com'
      ? url.pathname.replace(/^\//, '').replace(/\.git$/i, '')
      : '')
    return repository?.toLowerCase() === expectedOriginRepository
  } catch {
    return false
  }
}

const originBranchCommit = (branch) => {
  if (typeof branch !== 'string' || !branch || branch.startsWith('-')) return null
  try {
    if (git(['check-ref-format', '--branch', branch]) !== branch) return null
    return git(['rev-parse', '--verify', `refs/remotes/origin/${branch}^{commit}`])
  } catch {
    return null
  }
}

const isAncestor = (ancestor, descendant) => {
  try {
    git(['merge-base', '--is-ancestor', ancestor, descendant])
    return true
  } catch {
    return false
  }
}

// The canonical integration branch is intentionally ahead of main during
// release review. Permit only the exact same-repository GitHub merge ref for
// that direction; never accept arbitrary ancestor targets or detached SHAs.
const isReviewedReleasePullRequest = (state, live, canonicalCommit, targetCommit) => {
  const releaseBranch = process.env.GITHUB_HEAD_REF === 'codex/rc19-singapore-migration'
    ? 'codex/rc19-singapore-migration'
    : state.repository.branch
  if (state.repository.branch !== 'integration/rc19-w4-codex02'
      || process.env.GITHUB_BASE_REF !== 'main'
      || process.env.GITHUB_HEAD_REF !== releaseBranch
      || !process.env.GITHUB_EVENT_PATH
      || process.env.GITHUB_SHA !== live.head) return false
  try {
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
    const pr = event.pull_request
    const head = pr?.head?.sha
    const base = pr?.base?.sha
    const releaseCommit = originBranchCommit(releaseBranch)
    if (!releaseCommit
        || event.repository?.full_name?.toLowerCase() !== expectedOriginRepository
        || pr?.head?.repo?.full_name?.toLowerCase() !== expectedOriginRepository
        || pr?.base?.repo?.full_name?.toLowerCase() !== expectedOriginRepository
        || pr.head.ref !== releaseBranch || pr.base.ref !== 'main'
        || !/^[a-f0-9]{40}$/u.test(head ?? '') || base !== targetCommit
        || !isAncestor(base, head) || !isAncestor(head, releaseCommit)
        || !isAncestor(canonicalCommit, head)
        || !isAncestor(state.repository.head, head)) return false
    const parents = git(['rev-list', '--parents', '-n', '1', live.head]).split(' ')
    return parents.length === 3 && parents[0] === live.head
      && parents[1] === base && parents[2] === head
  } catch {
    return false
  }
}

const isMergedMainMemoryState = (state, live) => {
  if (process.env.GITHUB_ACTIONS !== 'true'
      || !['push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)
      || process.env.GITHUB_REF_TYPE !== 'branch'
      || process.env.GITHUB_REF_NAME !== 'main'
      || live.head !== live.origin_main) return false
  if (!commitExists(state.repository.origin_main) || !commitExists(state.repository.head)) return false
  try {
    const parents = git(['rev-list', '--parents', '-n', '1', live.origin_main]).split(' ')
    if (parents.length < 2 || parents[1] !== state.repository.origin_main) return false
    if (!isAncestor(state.repository.head, live.origin_main)) return false
    return changedPathsBetween(state.repository.head, live.origin_main).every((changedPath) => memoryOnlyPaths.has(changedPath))
  } catch {
    return false
  }
}

const changedPathsBetween = (from, to) => {
  const output = git(['diff', '--name-only', '--diff-filter=ACDMRTUXB', from, to])
  return output ? output.split(/\r?\n/).filter(Boolean) : []
}

if (state) {
  if (state.base?.sha !== '73b1999ea07cbc227d1bd4052088cc6c6f4cc8e5') fail('current-state base SHA is not the GL-03 expected base')
  if (state.hardening?.main_sha !== '73b1999ea07cbc227d1bd4052088cc6c6f4cc8e5') fail('current-state main SHA is not the GL-03 expected base')
  if (state.hardening?.g1_technical_baseline !== 'NOT_YET_CLOSED') fail('G1 technical baseline must remain NOT_YET_CLOSED')
  if (state.hardening?.production_uat !== 'PAUSED') fail('production UAT must remain PAUSED')
  if (state.hardening?.go_live !== 'NO') fail('go-live must remain NO')
  if (!state.repository?.head || !state.repository?.branch || !state.repository?.origin_main) fail('current-state repository identity is incomplete')
  if (!Array.isArray(state.inventory?.routes)) fail('current-state routes inventory is missing')
  if (!Array.isArray(state.inventory?.tests?.files)) fail('current-state tests inventory is missing')
  if (!Array.isArray(state.inventory?.migrations?.files)) fail('current-state migrations inventory is missing')
  try {
    const live = deriveRepository()
    const storedHead = state.repository.head
    if (!commitExists(storedHead)) fail('current-state repository.head is not a valid commit')
    else if (!isAncestor(storedHead, live.head)) fail('current-state repository.head is not an ancestor of live Git')
    else {
      const relevantChanges = changedPathsBetween(storedHead, live.head).filter((changedPath) => !memoryOnlyPaths.has(changedPath))
      if (relevantChanges.length) fail('current-state repository.head is stale; relevant changes since snapshot: ' + relevantChanges.join(', '))
    }
    if (process.env.GITHUB_ACTIONS === 'true') {
      if (!originIsExpectedRepository()) {
        fail('CI origin remote does not identify the expected repository')
      } else {
        const canonicalCommit = originBranchCommit(state.repository.branch)
        if (!canonicalCommit) fail('canonical source branch does not resolve from the expected origin')

        if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
          const targetBranch = process.env.GITHUB_BASE_REF
          const targetCommit = originBranchCommit(targetBranch)
          if (!targetCommit) fail('Pull request target branch does not resolve from the expected origin')
          else if (canonicalCommit && !isAncestor(canonicalCommit, targetCommit)
            && !isReviewedReleasePullRequest(state, live, canonicalCommit, targetCommit))
            fail('Pull request target does not descend from the canonical source branch or match the verified release merge ref')
        } else if (['push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)) {
          const eventBranch = process.env.GITHUB_REF_TYPE === 'branch' ? process.env.GITHUB_REF_NAME : ''
          const eventCommit = originBranchCommit(eventBranch)
          const eventSha = process.env.GITHUB_SHA?.toLowerCase()
          if (!eventCommit) fail('CI event branch does not resolve from the expected origin')
          else if (!/^[a-f0-9]{40,64}$/.test(eventSha || '') || live.head !== eventSha || !isAncestor(eventSha, eventCommit)) {
            fail('CI event ref does not match the checked-out source SHA')
          }
        } else {
          fail('unrecognized GitHub Actions event for Memory validation')
        }
      }
    } else if (live.branch === 'DETACHED') {
      fail('local Memory validation requires a named branch')
    } else if (!originIsExpectedRepository()) {
      fail('local origin remote does not identify the expected repository')
    } else {
      const canonicalCommit = originBranchCommit(state.repository.branch)
      if (!canonicalCommit) fail('canonical source branch does not resolve from the expected origin')
      else if (!isAncestor(canonicalCommit, live.head)) fail('local checkout does not descend from the canonical source branch')
    }
    if (state.repository.origin_main !== live.origin_main && !isMergedMainMemoryState(state, live)) {
      fail('current-state repository.origin_main does not match live Git')
    }
  } catch (error) {
    fail(`could not verify live Git: ${error.message}`)
  }
}

const maturity = new Set(['IMPLEMENTED', 'UNIT_VERIFIED', 'INTEGRATION_VERIFIED', 'E2E_VERIFIED', 'UAT_VERIFIED', 'RELEASED'])
const expectedModules = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'SETTINGS_PROFILE', 'EXTERNAL_PROVIDERS'])
if (modules) {
  const ids = modules.modules?.map((module) => module.id) || []
  if (ids.length !== expectedModules.size || ids.some((id) => !expectedModules.has(id))) fail('module inventory does not match required initial modules')
  if (new Set(ids).size !== ids.length) fail('module IDs must be unique')
  for (const entry of modules.modules || []) {
    if (!maturity.has(entry.maturity)) fail(`${entry.id} has invalid maturity ${entry.maturity}`)
    if (entry.maturity === 'DONE' || entry.status === 'DONE') fail(`${entry.id} must not use DONE maturity`)
  }
}

const expectedDefects = {
  'RW-001': ['FIXED', undefined],
  'RW-002': ['OPEN', undefined],
  'RW-003': ['OPEN', 'P1'],
  'RW-004': ['OPEN', 'P1'],
}
if (defects) {
  const byId = Object.fromEntries((defects.defects || []).map((defect) => [defect.id, defect]))
  for (const [id, [status, priority]] of Object.entries(expectedDefects)) {
    if (!byId[id]) fail(`missing defect ${id}`)
    else {
      if (byId[id].status !== status) fail(`${id} status must remain ${status}`)
      if (priority && byId[id].priority !== priority) fail(`${id} priority must remain ${priority}`)
    }
  }
  if (Object.keys(byId).length !== Object.keys(expectedDefects).length) fail('defect register contains unexpected IDs')
  if (byId['RW-001']?.resolution !== 'merged PR #20') fail('RW-001 must record merged PR #20')
}

const requiredRules = {
  'BR-001': 'preferred_roles != operational_roles',
  'BR-002': 'server_mutation_success requires authoritative_persistence',
  'BR-003': 'same_filter_dimension.multi_select = OR',
  'BR-004': 'different_filter_dimensions = AND',
  'BR-005': 'confirmed_assignment > imported_staffing_label > unassigned',
  'BR-006': 'frontend_hiding != authorization',
  'BR-007': 'backend_or_rpc_permission = authoritative',
}
if (rules) {
  const byId = Object.fromEntries((rules.rules || []).map((rule) => [rule.id, rule]))
  for (const [id, expression] of Object.entries(requiredRules)) {
    if (!byId[id]) fail(`missing business rule ${id}`)
    else if (byId[id].expression !== expression) fail(`${id} expression is not canonical`)
  }
  if (byId['BR-005'] && JSON.stringify(byId['BR-005'].precedence) !== JSON.stringify(['confirmed assignment', 'imported staffing label', 'unassigned'])) fail('BR-005 precedence is not canonical')
}

const generatedPath = path.join(MEMORY_DIR, 'generated', 'project-memory.md')
if (!fs.existsSync(generatedPath)) fail('generated/project-memory.md is missing; run npm run memory:sync')
else if (state && modules && defects && rules && fs.readFileSync(generatedPath, 'utf8') !== generatedMarkdown(state, modules, defects, rules)) fail('generated/project-memory.md is out of sync; run npm run memory:sync')
const pointerPath = path.join(ROOT, 'PROJECT_STATE.md')
if (!fs.existsSync(pointerPath) || fs.readFileSync(pointerPath, 'utf8') !== projectStatePointer()) fail('PROJECT_STATE.md must remain the generated pointer')

if (errors.length) {
  console.error(`Memory validation failed with ${errors.length} error(s):`)
  for (const error of errors) console.error(`- ${error}`)
  process.exitCode = 1
} else {
  console.log(`Memory validation passed: ${required.length} canonical JSON records and generated projections are consistent.`)
}
