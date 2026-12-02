import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { classifyClient, retiredSignatures } from '../scripts/rc19-recovery/check-rollback-client-contract.mjs'
const retired=retiredSignatures(readFileSync('supabase/migrations/20261127100000_rc19_w4_segment_aware_swap_receipts.sql','utf8'))
test('authoritative migration retires nine overloads without treating the receipt grant as retired',()=>{
 assert.equal(retired.length,9);assert.ok(!retired.some(r=>r.name==='shift_swap_operation_v1'))
})
test('client retirement detection parses actual call sites and ignores comments/string examples',()=>{
 const result=classifyClient(`// client.rpc('create_shift_swap_request')\nconst example="client.rpc('approve_shift_swap_request')";client.rpc('shift_swap_operation_v1',{});`,retired)
 assert.equal(result.classification,'RECEIPT_CLIENT_SOURCE_CANDIDATE');assert.deepEqual(result.retired_dependencies,[]);assert.equal(result.runtime_verified,false)
 const old=classifyClient(`client.rpc('approve_shift_swap_request',{});`,retired)
 assert.equal(old.classification,'INCOMPATIBLE_RETIRED_MUTATIONS');assert.deepEqual(old.retired_dependencies,['approve_shift_swap_request'])
})
test('dynamic RPC names never receive a compatible-source classification',()=>{
 assert.equal(classifyClient(`client.rpc(name,{});client.rpc('shift_swap_operation_v1',{});`,retired).classification,'UNRESOLVED_DYNAMIC_OR_INVALID_SOURCE')
})
