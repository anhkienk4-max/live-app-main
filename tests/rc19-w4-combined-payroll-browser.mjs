import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'

// The production exporter uses quoted cells, CRLF records and a UTF-8 BOM.
// Keep an independent parser: the browser download must reconcile actual bytes.
export function parsePayrollCsv(bytes) {
  assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191], 'COMBINED_CSV_BOM_REQUIRED')
  const text = bytes.subarray(3).toString('utf8'), records = []
  const token = /"((?:[^"]|"")*)"(,|\r\n)/uy
  let cursor = 0, cells = []
  while (cursor < text.length) {
    token.lastIndex = cursor
    const match = token.exec(text)
    assert.ok(match, 'COMBINED_CSV_QUOTED_RECORD_REQUIRED')
    cells.push(match[1].replaceAll('""', '"'))
    cursor = token.lastIndex
    if (match[2] === '\r\n') { records.push(cells); cells = [] }
  }
  assert.equal(cells.length, 0, 'COMBINED_CSV_INCOMPLETE_RECORD')
  const headers = records.shift()
  assert.ok(headers?.length, 'COMBINED_CSV_HEADERS_REQUIRED')
  assert.equal(new Set(headers).size, headers.length, 'COMBINED_CSV_DUPLICATE_HEADERS')
  return records.map(row => {
    assert.equal(row.length, headers.length, 'COMBINED_CSV_ROW_WIDTH')
    return Object.fromEntries(headers.map((key, i) => [key, row[i]]))
  })
}

const digest = value => createHash('sha256').update(value).digest('hex')
const numbers = ['actual_minutes', 'payable_minutes', 'overtime_minutes', 'actual_seconds',
  'payable_seconds', 'overtime_seconds', 'rate_vnd_per_hour', 'gross_vnd', 'adjustment_vnd', 'net_vnd']
const duration = seconds => `${Math.floor(seconds / 3600)} giờ ${Math.floor(seconds % 3600 / 60)} phút ${seconds % 60} giây`
const money = amount => new Intl.NumberFormat('vi-VN').format(amount) + ' đ'

// Credentials are passed in-process from the canonical Combined fixture. They
// are never returned, written to the manifest, or included in failure messages.
export async function executeCombinedPayrollBrowser({ appOrigin, applicationSha, marker, pool,
  admin, member, outsider, leader, periodId, shiftId, shiftDate, shiftTitle, stage,
  expectedLineCount = 3, expectedOwnLines = 1, expectedOwnSeconds = 7200 }) {
  const target = new URL(appOrigin)
  assert.equal(target.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'COMBINED_EXPORT_LOOPBACK_REQUIRED')
  assert.equal(target.port, '3000')
  assert.match(applicationSha, /^[a-f0-9]{40}$/u)
  assert.equal(applicationSha, process.env.RC19_W4_EXPECTED_APPLICATION_SHA)
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  assert.equal((await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1', [marker])).rows.length, 1)
  const readLocked = async () => (await pool.query(`select to_jsonb(p) as period,
    (select jsonb_agg(to_jsonb(l) order by l.id) from public.workforce_payroll_lines l
      where l.period_id=p.id and l.voided_at is null) as lines
    from public.workforce_payroll_periods p where p.id=$1`, [periodId])).rows
  const before = await readLocked()
  assert.equal(before.length, 1)
  assert.equal(before[0].period.status, 'locked')
  const lines = before[0].lines
  assert.equal(lines.length, expectedLineCount, 'COMBINED_EXPORT_LINE_COUNT_REQUIRED')
  for (const line of lines) {
    assert.equal(Number(line.rate_vnd_per_hour), 360000)
    assert.equal(Number(line.overtime_seconds), 0, 'COMBINED_EXPORT_SCOPE_NO_OVERTIME')
    assert.equal(Number(line.adjustment_vnd), 0)
    assert.equal(Number(line.gross_vnd), Number(line.payable_seconds) * 100)
    assert.equal(Number(line.net_vnd), Number(line.gross_vnd))
  }
  const own = lines.filter(line => line.staff_id === member.businessUserId)
  assert.equal(own.length, expectedOwnLines)
  assert.equal(own.reduce((sum, line) => sum + line.actual_seconds, 0), expectedOwnSeconds)
  const unchanged = async () => assert.deepEqual(await readLocked(), before, 'COMBINED_BROWSER_CHANGED_LOCKED_HISTORY')
  let interactions = 0, downloadCount = 0
  const browser = await chromium.launch({ headless: true })
  const contexts = []
  const login = async actor => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(new URL('/login', appOrigin).href, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]').first().fill(actor.email)
    await page.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]').first().fill(actor.password)
    await page.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]').first().click()
    interactions++
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 20_000 })
    const cookies = (await context.cookies()).filter(cookie => /-auth-token(?:\.\d+)?$/u.test(cookie.name))
      .sort((a, b) => a.name.localeCompare(b.name)).map(cookie => cookie.value).join('')
    let session
    try { session = JSON.parse(cookies.startsWith('base64-') ? Buffer.from(cookies.slice(7), 'base64').toString('utf8') : cookies) } catch { /* fail closed */ }
    assert.ok([session?.user?.id, session?.currentSession?.user?.id].includes(actor.authUserId), 'COMBINED_EXPORT_BROWSER_IDENTITY')
    return page
  }
  const payslipPath = '/api/workforce/my-payslip?year=' + shiftDate.slice(0, 4)
  const exportPath = '/api/workforce/payroll?period_id=' + encodeURIComponent(periodId) + '&export=csv'
  try {
    stage('browser_member_locked_payslip')
    const memberPage = await login(member)
    const responsePromise = memberPage.waitForResponse(response => {const u=new URL(response.url());return u.pathname==='/api/workforce/my-payslip'&&u.searchParams.get('year')===shiftDate.slice(0,4)}, { timeout: 20_000 })
    await memberPage.goto(new URL('/my-payslip', appOrigin).href)
    const yearInput=memberPage.getByLabel('Năm phiếu lương',{exact:true})
    await yearInput.waitFor({state:'visible',timeout:20_000})
    if(await yearInput.inputValue()!==shiftDate.slice(0,4)){await yearInput.fill(shiftDate.slice(0,4));interactions++}
    const response = await responsePromise
    assert.equal(response.status(), 200, 'COMBINED_PAYSLIP_HTTP_STATUS')
    assert.match(response.headers()['cache-control'] ?? '', /no-store/u)
    const body = await response.json()
    assert.equal(body.scope, 'own_locked_only')
    const statement = body.statements.find(item => item.period_id === periodId)
    assert.ok(statement, 'COMBINED_PAYSLIP_PERIOD_MISSING')
    assert.equal(statement.status, 'locked')
    assert.deepEqual(statement.lines.map(line => line.line_id).sort(), own.map(line => line.id).sort())
    assert.deepEqual(statement.compensation_adjustments, [])
    for (const expected of own) {
      const actual = statement.lines.find(line => line.line_id === expected.id)
      assert.equal(actual.shift_id, shiftId)
      assert.equal(actual.operational_role, expected.operational_role)
      assert.equal(actual.attendance_review, 'approved')
      for (const key of numbers) assert.equal(actual[key], Number(expected[key]), 'COMBINED_PAYSLIP_FIELD_' + key.toUpperCase())
    }
    assert.equal(statement.total_net_vnd, own.reduce((sum, line) => sum + Number(line.net_vnd), 0))
    const ownRows = memberPage.getByRole('table').getByRole('row').filter({ hasText: shiftTitle })
    await expect(ownRows).toHaveCount(own.length, { timeout: 20_000 })
    const rendered = await ownRows.allInnerTexts()
    for (const expected of own) {
      assert.equal(rendered.filter(text => text.includes(duration(expected.actual_seconds)) && text.includes(money(Number(expected.net_vnd)))).length,
        own.filter(line => line.actual_seconds === expected.actual_seconds && Number(line.net_vnd) === Number(expected.net_vnd)).length,
        'COMBINED_PAYSLIP_RENDERED_SECONDS_AND_NET')
    }
    const freshPage = await login(member)
    const reauthenticated = await freshPage.request.get(new URL(payslipPath, appOrigin).href)
    assert.equal(reauthenticated.status(), 200)
    assert.deepEqual((await reauthenticated.json()).statements.find(item => item.period_id === periodId), statement, 'COMBINED_PAYSLIP_REAUTH_CHANGED')
    await unchanged()

    stage('browser_payroll_negative_authorization')
    const forged = await memberPage.request.get(new URL(payslipPath + '&staff_id=' + outsider.businessUserId, appOrigin).href)
    assert.equal(forged.status(), 400)
    await unchanged()
    const memberExport = await memberPage.request.get(new URL(exportPath, appOrigin).href)
    assert.equal(memberExport.status(), 403)
    await unchanged()
    const leaderPage = await login(leader)
    const leaderExport = await leaderPage.request.get(new URL(exportPath, appOrigin).href)
    assert.equal(leaderExport.status(), 403)
    await unchanged()
    const outsiderPage = await login(outsider)
    const otherPayslip = await outsiderPage.request.get(new URL(payslipPath, appOrigin).href)
    assert.equal(otherPayslip.status(), 200)
    const other = await otherPayslip.json()
    assert.ok(other.statements.every(item => item.lines.length === 0 && item.compensation_adjustments.length === 0), 'COMBINED_CROSS_USER_PAYSLIP_LEAK')
    await unchanged()
    const anonymous = await browser.newContext()
    contexts.push(anonymous)
    const anonymousExport = await anonymous.request.get(new URL(exportPath, appOrigin).href)
    assert.equal(anonymousExport.status(), 401)
    await unchanged()

    stage('browser_admin_period_selection')
    const adminPage = await login(admin)
    // The period manager selects its first result and switches to the review
    // workspace. Verify that selection independently; the list row is hidden.
    const detailPromise = adminPage.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/api/workforce/payroll' && url.searchParams.get('period_id') === periodId && !url.searchParams.has('export')
    }, { timeout: 20_000 })
    await adminPage.goto(new URL('/payroll', appOrigin).href)
    const detail = await detailPromise
    assert.equal(detail.status(), 200, 'COMBINED_BROWSER_PERIOD_DETAILS_HTTP')
    const selected = await detail.json()
    assert.equal(selected.period.id, periodId, 'COMBINED_BROWSER_SELECTED_PERIOD_ID')
    assert.equal(selected.period.status, 'locked', 'COMBINED_BROWSER_SELECTED_PERIOD_LOCK')
    assert.deepEqual(selected.lines.map(line => line.id).sort(), lines.map(line => line.id).sort(), 'COMBINED_BROWSER_SELECTED_PERIOD_LINES')
    const csvButton = adminPage.getByRole('button', { name: 'Tải CSV khóa sổ', exact: true })
    await csvButton.waitFor({ state: 'visible', timeout: 20_000 })
    stage('browser_admin_csv_download')
    const downloadCsv = async () => {
      const downloaded = adminPage.waitForEvent('download', { timeout: 20_000 })
      const exported = adminPage.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === '/api/workforce/payroll' && url.searchParams.get('period_id') === periodId && url.searchParams.get('export') === 'csv'
      }, { timeout: 20_000 })
      await csvButton.click()
      interactions++
      const [download, api] = await Promise.all([downloaded, exported])
      assert.equal(api.status(), 200)
      assert.match(api.headers()['content-type'] ?? '', /^text\/csv/u)
      assert.match(api.headers()['content-disposition'] ?? '', /^attachment; filename="payroll-/u)
      assert.equal(api.headers()['cache-control'], 'no-store')
      assert.equal(await download.failure(), null)
      assert.equal(download.suggestedFilename(), 'payroll.csv')
      const path = await download.path()
      assert.ok(path, 'COMBINED_CSV_DOWNLOAD_PATH_REQUIRED')
      const bytes = readFileSync(path)
      downloadCount++
      await download.delete()
      return bytes
    }
    const bytes = await downloadCsv(), csv = parsePayrollCsv(bytes)
    assert.equal(csv.length, lines.length, 'COMBINED_CSV_LINE_CARDINALITY')
    assert.equal(new Set(csv.map(line => line.segment_id)).size, csv.length)
    const matched = []
    for (const line of lines) {
      const actual = csv.find(row => row.segment_id === line.segment_id)
      assert.ok(actual, 'COMBINED_CSV_SEGMENT_MISSING')
      assert.equal(actual.staff_id, line.staff_id)
      assert.equal(actual.operational_role, line.operational_role)
      assert.equal(actual.calculation_version, line.calculation_version)
      assert.equal(actual.adjustment_type, 'payroll_line')
      assert.equal(actual.source_case_id, '')
      for (const key of [...numbers, 'overtime_multiplier_basis_points']) assert.equal(actual[key], String(line[key]), 'COMBINED_CSV_FIELD_' + key.toUpperCase())
      matched.push({ line_id: line.id, segment_id: line.segment_id, actual_seconds: line.actual_seconds,
        payable_seconds: line.payable_seconds, net_vnd: Number(line.net_vnd), csv_net_vnd: Number(actual.net_vnd) })
    }
    assert.deepEqual(await downloadCsv(), bytes, 'COMBINED_CSV_REPEAT_BYTES_CHANGED')
    await unchanged()
    const after = await readLocked()
    return { schema: 'rc19-w4-combined-browser-payroll/v1', application_sha: applicationSha, runtime_marker: marker,
      helper_sha256: digest(readFileSync(new URL(import.meta.url))), period_id: periodId, shift_id: shiftId,
      actor_business_user_ids: { admin: admin.businessUserId, member: member.businessUserId, leader: leader.businessUserId, outsider: outsider.businessUserId },
      interaction_count: interactions, download_count: downloadCount, download_bytes: bytes.length, csv_sha256: digest(bytes),
      matched_lines: matched, csv_total_net_vnd: csv.reduce((sum, line) => sum + Number(line.net_vnd), 0),
      own_payslip_line_ids: statement.lines.map(line => line.line_id), own_payslip_net_vnd: statement.total_net_vnd,
      reauthenticated_payslip: true, negative_authorization: { forged_owner: forged.status(), member_export: memberExport.status(),
        leader_export: leaderExport.status(), anonymous_export: anonymousExport.status(), other_member_lines: 0 },
      locked_snapshot_sha256_before: digest(JSON.stringify(before)), locked_snapshot_sha256_after: digest(JSON.stringify(after)),
      independent_postgres_readback: after, credentials_included: false,
      scope: 'Same-fixture locked lines, own Payslip UI and actual CSV download; no overtime or compensation claim' }
  } finally {
    for (const context of contexts) await context.close()
    await browser.close()
  }
}
