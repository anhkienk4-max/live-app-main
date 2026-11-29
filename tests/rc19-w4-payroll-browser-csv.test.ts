import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePayrollCsv } from './rc19-w4-combined-payroll-browser.mjs'

const csv = (text: string) => Buffer.from('\ufeff' + text)

test('browser payroll CSV parser preserves quoted notes and exact numeric strings', () => {
  const rows = parsePayrollCsv(csv('"segment_id","net_vnd","reason"\r\n"actual-1","100","comma, doubled ""quote""\r\nnext line"\r\n'))
  assert.deepEqual(rows, [{ segment_id: 'actual-1', net_vnd: '100', reason: 'comma, doubled "quote"\r\nnext line' }])
})

test('browser payroll CSV parser refuses malformed or ambiguous downloads', () => {
  for (const bytes of [
    Buffer.from('"segment_id"\r\n"a"\r\n'),
    csv('"segment_id","segment_id"\r\n"a","b"\r\n'),
    csv('"segment_id","net_vnd"\r\n"a"\r\n'),
    csv('"segment_id"\r\n"unterminated'),
    csv('segment_id\r\na\r\n'),
    csv(''),
  ]) assert.throws(() => parsePayrollCsv(bytes))
})
