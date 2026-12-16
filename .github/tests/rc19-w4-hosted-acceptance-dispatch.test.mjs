import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const workflow = readFileSync('.github/workflows/rc19-w4-hosted-application-acceptance.yml', 'utf8')
const caller = readFileSync('.github/workflows/rc19-w4-hosted-application-acceptance-caller.yml', 'utf8')
const marker = JSON.parse(readFileSync('.github/rc19-w4-acceptance-ready.json', 'utf8'))
const applicationPin = readFileSync('.github/rc19-w4-reviewed-application.sha', 'utf8').trim()

test('caller, harness, and application identities remain independently pinned', () => {
  assert.match(workflow, /postgrest:v16\.6/u)
  assert.match(workflow, /EXPECTED_CALLER_SHA[\s\S]*?\$GITHUB_SHA/u)
  assert.ok(caller.includes('EXPECTED_CALLER_SHA: ' + String.fromCharCode(36) + '{{ github.sha }}'))
  assert.ok(caller.includes('run: node --test .github/tests/rc19-w4-hosted-acceptance-dispatch.test.mjs'))
  const harnessPin = caller.match(/REVIEWED_HARNESS_SHA: ([0-9a-f]{40})/u)?.[1]
  const reusablePin = caller.match(/rc19-w4-hosted-application-acceptance\.yml@([0-9a-f]{40})/u)?.[1]
  assert.ok(harnessPin)
  assert.equal(harnessPin, reusablePin)
  assert.equal(marker.harness_sha, harnessPin)
  assert.equal(marker.application_sha, applicationPin)
  assert.equal(applicationPin, 'bdbc11ad46ab346d43af11dbdde00e5e743b80a9')
  assert.ok(['d_matrix_wan_disabled', 'd08_arrival_ui', 'strict_temporal_b1_b2'].includes(marker.dispatch_profile))
})

test('private-bucket API transition follows fresh PG17 identity and precedes DEFECT-03', () => {
  const markerWrite = workflow.indexOf('COMMENT ON DATABASE postgres IS')
  const bucketBaseline = workflow.indexOf('DISPOSABLE_BUCKET_BASELINE_READ_FAILED')
  const bucketUpdate = workflow.indexOf("client.storage.updateBucket('live-dashboard-images', options)")
  const bucketPrivateReadback = workflow.indexOf('DISPOSABLE_BUCKET_PRIVATE_READBACK_FAILED')
  const defect03 = workflow.indexOf(
    'defect03_target = "20261215083813_rc19_storage_agency_authorization_defect03.sql"',
    bucketPrivateReadback
  )
  assert.ok(markerWrite >= 0 && markerWrite < bucketBaseline)
  assert.ok(bucketBaseline < bucketUpdate && bucketUpdate < bucketPrivateReadback && bucketPrivateReadback < defect03)
  assert.ok(defect03 > bucketPrivateReadback, 'DEFECT-03 staging must occur after the private-bucket API readback')
  assert.match(workflow, /pre_marker_identity[\s\S]*?postgres\|170012\|/u)
  assert.match(workflow, /client\.storage\.getBucket\('live-dashboard-images'\)/u)
  assert.match(workflow, /client\.storage\.updateBucket\('live-dashboard-images', options\)/u)
  assert.match(workflow, /DISPOSABLE_BUCKET_PRIVATE_READBACK_FAILED/u)
  assert.match(workflow, /DISPOSABLE_BUCKET_SETTINGS_CHANGED/u)
  assert.match(workflow, /\.steps\.disposable_private_bucket=/u)
})

test('fresh PG17 accepts only the stock initdb comment or an empty comment', () => {
  const identityGuard = workflow.match(/case "\$pre_marker_identity" in([\s\S]*?)esac/u)?.[1]
  assert.ok(identityGuard, 'the pre-marker database identity must use an explicit whitelist')
  const allowedIdentities = [...identityGuard.matchAll(/"([^"]+)"/gu)].map((match) => match[1]).filter((value) => value.startsWith('postgres|'))
  assert.deepEqual(allowedIdentities, [
    'postgres|170012|',
    'postgres|170012|default administrative connection database'
  ])
  assert.match(identityGuard, /\*\)[\s\S]*?exit 1/u, 'unknown database comments and identities must fail closed')
})

test('the three acceptance profiles have explicit guarded tuples', () => {
  const profiles = ['d_matrix_wan_disabled', 'd08_arrival_ui', 'strict_temporal_b1_b2']
  for (const profile of profiles) {
    assert.ok(workflow.includes(profile))
    assert.ok(caller.includes(profile))
  }
  assert.match(caller, /case "\$dispatch_profile" in/u)
  assert.match(caller, /\.wan_disabled_uat \| if type == "boolean" then tostring else error/u,
    'both boolean values must survive jq -e without accepting missing or string values')
  assert.match(caller, /D01\|D02\|D03\|D04\|D04-MANAGER\|D05\|D06\|D07 & D09\|D07-D09-PRIVACY\|D08\|D08-DETAIL\|D10\|D11/u)
  assert.match(caller, /D08-ARRIVAL-UI/u)
  assert.match(caller, /strict_temporal_acceptance:/u)
  assert.match(workflow, /D-matrix dispatch tuple mismatch/u)
  assert.match(workflow, /D08 arrival dispatch tuple mismatch/u)
  assert.match(workflow, /Strict B1\/B2 dispatch tuple mismatch/u)
  assert.match(workflow, /dispatch_profile:\$profile/u)
  assert.match(workflow, /caller_sha:\$caller/u)
})

test('post-migration cold start preserves the marked database volume', () => {
  const coldStart = workflow.indexOf('supabase start > "$RUNNER_TEMP/rc19-w4-app-cold-start.log"')
  const stop = workflow.lastIndexOf('supabase stop', coldStart)
  const preserveComment = workflow.indexOf('Preserve the marked database volume')
  assert.ok(coldStart > 0 && stop >= 0)
  assert.ok(preserveComment >= 0 && preserveComment < stop)
  assert.equal(workflow.slice(stop - 10, stop), '          ')
  assert.match(workflow, /^ {10}# Preserve the marked database volume[^\n]*\n {10}supabase stop > \/dev\/null/mu)
  const restartSequence = workflow.slice(stop, coldStart)
  assert.match(restartSequence, /supabase stop > \/dev\/null/u)
  assert.doesNotMatch(restartSequence, /--no-backup/u)
  assert.ok(workflow.indexOf('DISPOSABLE_BUCKET_PRIVATE_READBACK_FAILED') < stop)
})
