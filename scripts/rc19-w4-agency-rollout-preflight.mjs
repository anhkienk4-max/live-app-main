#!/usr/bin/env node
// Independent RC19 W4 read-only release preflight. No database connection,
// writes, inferred membership, or change to permission/migration semantics.
// Input JSON via stdin; --self-test runs deterministic contract cases.
// operational is true for shifts that require upcoming/current operations.
// A blank agencyCode is valid. canonicalAgencyId is a different authorization
// field, not derived from agencyCode. Catalog-clear is NOT runtime acceptance.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export function evaluate(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new Error('SNAPSHOT_REQUIRED');
  const { shifts, canonicalSchema, enforcementTriggers } = snapshot;
  if (!Array.isArray(shifts) || !Array.isArray(enforcementTriggers) || typeof canonicalSchema !== 'boolean') throw new Error('SNAPSHOT_FIELDS_REQUIRED');
  const expected = ['rc19_shift_registrations_agency_scope', 'rc19_shift_operational_notes_agency_scope', 'rc19_staff_incidents_agency_scope'];
  const seen = new Set();
  const counts = { total: 0, classified: 0, unclassified: 0, canonicalMapped: 0, canonicalUnmapped: 0, operationalUnmapped: 0 };
  const exceptions = [];
  for (const row of shifts) {
    if (!row || typeof row.id !== 'string' || !row.id.trim() || seen.has(row.id) || typeof row.operational !== 'boolean') throw new Error('INVALID_OR_DUPLICATE_SHIFT');
    seen.add(row.id);
    if (!Object.hasOwn(row, 'agencyCode') || !Object.hasOwn(row, 'canonicalAgencyId')) throw new Error('SHIFT_SCOPE_FIELDS_REQUIRED');
    if (row.agencyCode !== null && !['ada','snap','live_ai'].includes(row.agencyCode)) throw new Error('INVALID_AGENCY_CODE');
    if (row.canonicalAgencyId !== null && (!canonicalSchema || typeof row.canonicalAgencyId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.canonicalAgencyId))) throw new Error('INVALID_CANONICAL_AGENCY_ID');
    counts.total++;
    counts[row.agencyCode === null ? 'unclassified' : 'classified']++;
    counts[row.canonicalAgencyId === null ? 'canonicalUnmapped' : 'canonicalMapped']++;
    if (row.operational && row.canonicalAgencyId === null) {
      counts.operationalUnmapped++;
      exceptions.push({ shiftId: row.id, reason: 'CANONICAL_SCOPE_UNRESOLVED' });
    }
  }
  const triggers = new Map();
  for (const trigger of enforcementTriggers) {
    if (!trigger || !expected.includes(trigger.name) || !['O','D','R','A'].includes(trigger.enabled) || triggers.has(trigger.name)) throw new Error('INVALID_TRIGGER_STATE');
    triggers.set(trigger.name, trigger.enabled);
  }
  const activeTriggers = expected.filter(name => ['O','A'].includes(triggers.get(name)));
  const missingOrDisabledTriggers = expected.filter(name => !activeTriggers.includes(name));
  const blockers = [];
  if (!canonicalSchema) blockers.push('CANONICAL_SCHEMA_NOT_PRESENT');
  if (counts.total === 0) blockers.push('EMPTY_SHIFT_INVENTORY');
  if (counts.operationalUnmapped > 0) blockers.push('OPERATIONAL_CANONICAL_SCOPE_REQUIRES_REVIEW');
  if (activeTriggers.length > 0 && counts.operationalUnmapped > 0) blockers.push('ENFORCEMENT_CAN_LOCK_UNMAPPED_OPERATIONS');
  if (missingOrDisabledTriggers.length > 0) blockers.push('ENFORCEMENT_NOT_FULLY_ACTIVE');
  return {
    scope: 'READ_ONLY_ROLLOUT_PREFLIGHT_NOT_RELEASE_AUTHORIZATION',
    classification: { status: 'VALID', blankAllowed: true },
    counts, activeTriggers, missingOrDisabledTriggers, exceptions, blockers,
    catalogStatus: blockers.length ? 'BLOCKED' : 'CATALOG_PREFLIGHT_CLEAR',
    releaseReady: false,
    requiredRuntimeEvidence: ['authoritative_membership_and_shift_mapping','approved_unresolved_shift_operation_policy','authenticated_role_and_cross_scope_acceptance','historical_upgrade_and_rollback_rehearsal']
  };
}
function selfTest(check) {
  const names=['rc19_shift_registrations_agency_scope','rc19_shift_operational_notes_agency_scope','rc19_staff_incidents_agency_scope'];
  const all=names.map(name=>({name,enabled:'O'}));
  const uuid='12345678-1234-4234-8234-123456789abc';
  const row=(id,agencyCode,canonicalAgencyId,operational)=>({id,agencyCode,canonicalAgencyId,operational});
  let n=0; const test=(name,fn)=>{fn();n++;};
  const eq=(a,b)=>check(JSON.stringify(a)===JSON.stringify(b),`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  const fails=(fn,message)=>{let caught=false;try{fn()}catch(e){caught=e.message===message}check(caught,message)};
  test('blank historical classification valid',()=>{const x=evaluate({shifts:[row('old',null,null,false),row('live','ada',uuid,true)],canonicalSchema:true,enforcementTriggers:all});eq(x.classification.blankAllowed,true);eq(x.catalogStatus,'CATALOG_PREFLIGHT_CLEAR');eq(x.releaseReady,false);});
  test('blank classification independent of canonical scope',()=>{const x=evaluate({shifts:[row('s',null,uuid,true)],canonicalSchema:true,enforcementTriggers:all});eq(x.counts.unclassified,1);eq(x.counts.operationalUnmapped,0);eq(x.catalogStatus,'CATALOG_PREFLIGHT_CLEAR')});
  test('classified without canonical scope is unsafe under enforcement',()=>{const x=evaluate({shifts:[row('s','ada',null,true)],canonicalSchema:true,enforcementTriggers:all});check(x.blockers.includes('ENFORCEMENT_CAN_LOCK_UNMAPPED_OPERATIONS'),'lock risk');eq(x.counts.classified,1)});
  test('unmapped active blank accepted as data but not permission',()=>{const x=evaluate({shifts:[row('s',null,null,true)],canonicalSchema:true,enforcementTriggers:all});eq(x.classification.status,'VALID');eq(x.catalogStatus,'BLOCKED');eq(x.counts.operationalUnmapped,1)});
  test('old production schema is not ready',()=>{const x=evaluate({shifts:[row('s',null,null,true)],canonicalSchema:false,enforcementTriggers:[]});check(x.blockers.includes('CANONICAL_SCHEMA_NOT_PRESENT'),'missing schema');eq(x.activeTriggers.length,0)});
  test('disabled or replica-only trigger not accepted',()=>{const x=evaluate({shifts:[row('s','snap',uuid,true)],canonicalSchema:true,enforcementTriggers:[{name:names[0],enabled:'D'},{name:names[1],enabled:'R'},{name:names[2],enabled:'A'}]});eq(x.activeTriggers,[names[2]]);eq(x.catalogStatus,'BLOCKED')});
  test('duplicates fail closed',()=>fails(()=>evaluate({shifts:[row('s',null,null,true),row('s',null,null,false)],canonicalSchema:false,enforcementTriggers:[]}),'INVALID_OR_DUPLICATE_SHIFT'));
  test('invalid code fails closed',()=>fails(()=>evaluate({shifts:[row('s','unknown',null,true)],canonicalSchema:false,enforcementTriggers:[]}),'INVALID_AGENCY_CODE'));
  test('omitted canonical key fails closed',()=>fails(()=>evaluate({shifts:[{id:'s',agencyCode:null,operational:true}],canonicalSchema:false,enforcementTriggers:[]}),'SHIFT_SCOPE_FIELDS_REQUIRED'));
  test('empty inventory does not pass',()=>{const x=evaluate({shifts:[],canonicalSchema:true,enforcementTriggers:all});check(x.blockers.includes('EMPTY_SHIFT_INVENTORY'),'empty inventory');eq(x.releaseReady,false)});
  test('canonical scope cannot be inferred from legacy code',()=>fails(()=>evaluate({shifts:[row('s','ada','ada',true)],canonicalSchema:true,enforcementTriggers:all}),'INVALID_CANONICAL_AGENCY_ID'));
  test('no false GO even when catalog clear',()=>eq(evaluate({shifts:[row('s','live_ai',uuid,true)],canonicalSchema:true,enforcementTriggers:all}).releaseReady,false));
  return n;
}
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv.includes('--self-test')) {
  const passed = selfTest((value,message)=>assert.ok(value,message));
  console.log(JSON.stringify({passed,failed:0,scope:'pure contract tests'}));
} else if (isMain) {
  try {
    const result = evaluate(JSON.parse(readFileSync(0,'utf8')));
    console.log(JSON.stringify(result,null,2));
    if (result.catalogStatus === 'BLOCKED') process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({status:'INVALID_INPUT',error:error instanceof Error && /^[A-Z0-9_]{3,100}$/u.test(error.message)?error.message:'SNAPSHOT_JSON_INVALID'}));
    process.exitCode = 1;
  }
}
