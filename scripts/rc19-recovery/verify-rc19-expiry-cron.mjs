// Read-only scoped cron delivery proof. Never execute the expiry function manually.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const fail = code => { throw new Error(code) }
export function validateTarget(env) {
  const container = env.RC19_W4_RUNTIME_DATABASE_CONTAINER ?? ''
  const marker = env.RC19_W4_RUNTIME_DATABASE_MARKER ?? ''
  if (!/^supabase_db_rc19-w4-\d+-\d+$/.test(container)) fail('UNMARKED_CONTAINER')
  if (!/^RC19_W4_APPLICATION_\d+_\d+$/.test(marker)) fail('UNMARKED_RUNTIME')
  if (container.slice('supabase_db_rc19-w4-'.length).replace('-', '_') !== marker.slice('RC19_W4_APPLICATION_'.length)) fail('MARKER_CONTAINER_MISMATCH')
  let url
  try { url = new URL(env.RC19_W4_RUNTIME_DATABASE_URL) } catch { fail('INVALID_RUNTIME_URL') }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.port !== '55432' || url.pathname !== '/postgres' || url.username !== 'postgres') fail('NON_DISPOSABLE_DATABASE_URL')
  return { container, marker }
}
export function checkJob(row) {
  if (!row || row.job_count !== 1 || !row.active || row.schedule !== '* * * * *' || row.command !== 'select private.rc19_expire_unapproved_swaps();' || row.username !== 'postgres' || row.database !== 'postgres') fail('CRON_CONTRACT_MISMATCH')
  if (!row.log_run || !row.scheduler_denied_anon || !row.scheduler_denied_authenticated || !row.scheduler_denied_service) fail('CRON_LOG_OR_PRIVILEGE_MISMATCH')
}
export function checkDelivery(rows) {
  if (!Array.isArray(rows)) fail('INVALID_CRON_READBACK')
  if (rows.some(row => row.status === 'failed')) fail('CRON_EXECUTION_FAILED')
  return rows.some(row => row.status === 'succeeded' && row.ended === true)
}
function read(container, sql) {
  try {
    const output = execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { input: `BEGIN READ ONLY;\n${sql}\nCOMMIT;\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 15000 }).trim()
    return JSON.parse(output)
  } catch { fail('READ_ONLY_POSTGRES_PROBE_FAILED') }
}
export async function verify(env = process.env) {
  const { container, marker } = validateTarget(env)
  const identity = read(container, `SELECT json_build_object('database',current_database(),'version',current_setting('server_version_num')::integer/10000,'marker_count',(SELECT count(*) FROM public.rc19_w4_application_runtime_probe WHERE marker='${marker}'));`)
  if (identity.database !== 'postgres' || identity.version !== 17 || identity.marker_count !== 1) fail('PG17_RUNTIME_MARKER_MISMATCH')
  const job = read(container, `SELECT coalesce(jsonb_agg(jsonb_build_object('id',jobid::text,'job_count',(SELECT count(*) FROM cron.job WHERE jobname='rc19-expire-unapproved-swaps'),'active',active,'schedule',schedule,'command',command,'username',username,'database',database,'log_run',current_setting('cron.log_run',true)='on','scheduler_denied_anon',NOT has_function_privilege('anon','private.rc19_expire_unapproved_swaps()','EXECUTE'),'scheduler_denied_authenticated',NOT has_function_privilege('authenticated','private.rc19_expire_unapproved_swaps()','EXECUTE'),'scheduler_denied_service',NOT has_function_privilege('service_role','private.rc19_expire_unapproved_swaps()','EXECUTE'))),'[]'::jsonb) FROM cron.job WHERE jobname='rc19-expire-unapproved-swaps';`)
  if (job.length !== 1) fail('CRON_JOB_MISSING_OR_DUPLICATE')
  checkJob(job[0])
  const id = job[0].id
  if (!/^\d+$/.test(id)) fail('INVALID_CRON_JOB_ID')
  const baseline = read(container, `SELECT json_build_object('runid',coalesce(max(runid),0)::text) FROM cron.job_run_details WHERE jobid=${id};`)
  if (!/^\d+$/.test(baseline.runid)) fail('INVALID_CRON_BASELINE')
  // Fresh real scheduler run only; prior logs cannot satisfy this assertion.
  const until = Date.now() + 130000
  do {
    const rows = read(container, `SELECT coalesce(jsonb_agg(jsonb_build_object('status',status,'ended',end_time IS NOT NULL)),'[]'::jsonb) FROM cron.job_run_details WHERE jobid=${id} AND runid>${baseline.runid};`)
    if (checkDelivery(rows)) return { status: 'SCOPED_CRON_DELIVERY_PASS', runtime_marker: marker, postgres_major: 17, new_run_observed: true, scheduler_privileges_denied: true, expiry_business_acceptance: false, roster_invariance_verified: false, production_authorized: false }
    await sleep(2000)
  } while (Date.now() < until)
  fail('FRESH_CRON_DELIVERY_TIMEOUT')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await verify(), null, 2)) }
  catch (error) { console.log(JSON.stringify({ status: 'NOT_ACCEPTED', code: error.message, expiry_business_acceptance: false, production_authorized: false })); process.exitCode = 1 }
}
