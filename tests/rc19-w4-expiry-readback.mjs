import assert from 'node:assert/strict'

// Always read persisted state once, even when a later fixture has consumed
// the earlier fixture's polling window. Never extend the actual expiry window.
export async function readExpiredRace({ read, now, wait, deadline, beforeVersion }) {
  assert.ok(Number.isFinite(deadline), 'EXPIRY_RACE_DEADLINE_INVALID')
  let current = await read()
  while (current.request.status !== 'cancelled' && await now() < deadline + 150000) {
    await wait(1000)
    current = await read()
  }
  assert.equal(current.request.status, 'cancelled', 'EXPIRY_RACE_NOT_EXPIRED')
  assert.equal(current.request.version, beforeVersion + 1, 'EXPIRY_RACE_VERSION')
  const events = current.request.approval_history.filter(e => e.reason === 'SWAP_REQUEST_EXPIRED')
  assert.equal(events.length, 1, 'EXPIRY_RACE_EVENT_COUNT')
  const event = events[0]
  assert.equal(event.actor_id, 'system', 'EXPIRY_RACE_ACTOR')
  assert.equal(event.to_status, 'cancelled', 'EXPIRY_RACE_STATUS')
  assert.equal(Date.parse(event.deadline_at), deadline, 'EXPIRY_RACE_DEADLINE')
  const expiredAt = Date.parse(event.at)
  assert.ok(expiredAt >= deadline && expiredAt < deadline + 150000, 'EXPIRY_RACE_EVENT_OUTSIDE_WINDOW')
  return current
}

// Readback permits only alphanumeric/underscore/hyphen parameters. Preserve the
// full persisted PostgreSQL timestamp (including microseconds) as ASCII hex.
// Decode only inside the read-only SQL query; never expand the SQL quote guard.
export function encodeExpiryCronTimestamp(value) {
  assert.equal(typeof value, 'string', 'EXPIRY_CRON_TIMESTAMP_TYPE')
  assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u, 'EXPIRY_CRON_TIMESTAMP_FORMAT')
  assert.ok(Number.isFinite(Date.parse(value)), 'EXPIRY_CRON_TIMESTAMP_INVALID')
  return Buffer.from(value, 'utf8').toString('hex')
}

export const expiryCronDeliverySql = `select count(*)::int as count from cron.job_run_details d
  join cron.job j on j.jobid=d.jobid
  where j.jobname='rc19-expire-unapproved-swaps' and d.status='succeeded'
  and d.start_time <= convert_from(decode($1,'hex'),'UTF8')::timestamptz
  and d.end_time >= convert_from(decode($1,'hex'),'UTF8')::timestamptz`
