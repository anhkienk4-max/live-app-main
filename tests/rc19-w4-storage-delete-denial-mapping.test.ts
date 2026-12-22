import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration =
  readFileSync('supabase/migrations/20261215110948_rc19_w4_storage_delete_denial_mapping.sql', 'utf8')
const priorMigration =
  readFileSync('supabase/migrations/20261215083813_rc19_storage_agency_authorization_defect03.sql', 'utf8')
const acceptanceHarness =
  readFileSync('scripts/rc19-w4-application-acceptance.mjs', 'utf8')
const functionBody = migration.match(
  /CREATE OR REPLACE FUNCTION private\.rc19_w4_can_delete_report_storage_object\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$/,
)?.[1]

test('RC19 STG-09: only expected report deletion denials map to the Storage RLS false contract', () => {
  assert.ok(functionBody, 'forward migration must replace the Storage RLS predicate')
  assert.match(migration, /RETURNS boolean[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = ''/)

  const businessDenials = functionBody.match(
    /denial_sqlstate = 'P0001' AND denial_message IN \(([\s\S]*?)\)/,
  )?.[1]
  const authorizationDenials = functionBody.match(
    /denial_sqlstate = '42501' AND denial_message IN \(([\s\S]*?)\)/,
  )?.[1]
  assert.ok(businessDenials)
  assert.ok(authorizationDenials)

  for (const message of [
    'REPORT_CONFIRMED',
    'REPORT_NOT_FOUND',
    'REPORT_IMAGE_OBJECT_SHARED',
  ]) {
    assert.ok(businessDenials.includes("'" + message + "'"), message)
  }

  for (const message of [
    'AUTHENTICATION_REQUIRED',
    'REPORT_SCOPE_DENIED',
    'OPERATION_NOT_ALLOWED',
  ]) {
    assert.ok(authorizationDenials.includes("'" + message + "'"), message)
  }

  assert.match(functionBody, /WHEN SQLSTATE 'P0001' OR SQLSTATE '42501'/)
  assert.match(functionBody, /GET STACKED DIAGNOSTICS[\s\S]*?RETURNED_SQLSTATE[\s\S]*?MESSAGE_TEXT/)
  assert.match(functionBody, /IF \(denial_sqlstate = 'P0001'[\s\S]*?\)\s*OR \(denial_sqlstate = '42501'/)
  assert.match(functionBody, /END IF;\s*RAISE;/, 'unrecognized state/message pairs must be re-raised')
  assert.equal((functionBody.match(/\bRAISE;/g) ?? []).length, 1)
})

test('RC19 STG-09: public report business errors and existing authorization grants remain unchanged', () => {
  assert.match(priorMigration, /RAISE EXCEPTION 'REPORT_CONFIRMED' USING ERRCODE = 'P0001'/)
  assert.match(priorMigration, /RAISE EXCEPTION 'REPORT_NOT_FOUND' USING ERRCODE = 'P0001'/)
  assert.match(priorMigration, /RAISE EXCEPTION 'REPORT_IMAGE_OBJECT_SHARED' USING ERRCODE = 'P0001'/)
  assert.match(migration, /private\.rc19_w4_report_image_delete_allowed\(image_id, p_kind, true\)/)
  assert.doesNotMatch(
    migration,
    /CREATE OR REPLACE FUNCTION private\.rc19_w4_report_image_delete_allowed/,
    'the typed business helper must not be replaced',
  )
  assert.doesNotMatch(
    migration,
    /^\s*(?:GRANT|REVOKE|ALTER|DROP)\b/im,
    'forward fix must not broaden grants, change ownership, or rewrite policies',
  )
})

test('RC19 STG-09: disposable acceptance exercises Storage HTTP denial and independent persisted readback', () => {
  assert.match(acceptanceHarness, /storage-stg09-confirmed-report-delete-denial/)
  assert.match(acceptanceHarness, /const encodedPath = path\.split\('\/'\)\.map\(encodeURIComponent\)\.join\('\/'\)/)
  assert.match(acceptanceHarness, /fetch\(`\$\{url\}\/storage\/v1\/object\/report-images\/\$\{encodedPath\}`/)
  assert.match(acceptanceHarness, /const deleteThroughStorageApi = async \(actor, path\) => \{[\s\S]*?method: 'DELETE'/)
  assert.doesNotMatch(acceptanceHarness, /const deleteThroughStorageApi = async \(actor, path\) => fetch\([\s\S]*?prefixes: \[path\]/)
  assert.match(acceptanceHarness, /p_expected_version: reportVersionRow\.version_number/)
  assert.match(acceptanceHarness, /\[400, 403, 404\]\.includes\(deniedDelete\.status\)/)
  assert.match(acceptanceHarness, /serviceObjectReadback\(objectPaths\.confirmed_denial\)/)
  assert.match(acceptanceHarness, /persistedHash !== expectedHash/)
  assert.match(acceptanceHarness, /storage\.objects WHERE bucket_id='report-images'/)
  assert.match(acceptanceHarness, /positiveDelete\.status !== 200/)
  assert.doesNotMatch(acceptanceHarness, /process\.env\.RC19_W4_RUNTIME_SERVICE_ROLE_KEY\s*=|console\.(?:log|error).*access_token/)
})
