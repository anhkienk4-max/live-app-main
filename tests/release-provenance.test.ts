import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import type { AuthenticatedServerUser } from '@/lib/server/authGuards'
import { createReleaseProvenanceHandler } from '@/lib/server/releaseProvenanceHandler'

const admin:AuthenticatedServerUser={id:'auth-admin',businessUserId:'admin-1',systemPermission:'admin'}
const request=()=>new Request('https://ops.example/api/internal/release-provenance')

test('Admin provenance response binds build SHA, workflow run and Vercel deployment without secrets',async()=>{
  const response=await createReleaseProvenanceHandler({
    resolveUser:async()=>admin,
    env:{
      RC19_BUILD_COMMIT_SHA:'A'.repeat(40),
      RC19_BUILD_WORKFLOW_RUN_ID:'42580721243',
      VERCEL_DEPLOYMENT_ID:'dpl_AbC_123',
      VERCEL_ENV:'production',
      SUPABASE_SECRET_KEY:'must-not-be-returned',
    },
  })(request())
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{
    ok:true,provenance_status:'complete',build_commit_sha:'a'.repeat(40),
    deployment_id:'dpl_AbC_123',build_workflow_run_id:'42580721243',
    vercel_environment:'production',
  })
})

test('Vercel Git SHA fallback remains incomplete without a deployment ID',async()=>{
  const response=await createReleaseProvenanceHandler({
    resolveUser:async()=>admin,
    env:{VERCEL_GIT_COMMIT_SHA:'b'.repeat(40)},
  })(request())
  assert.deepEqual(await response.json(),{
    ok:true,provenance_status:'incomplete',build_commit_sha:'b'.repeat(40),
    deployment_id:null,build_workflow_run_id:null,vercel_environment:null,
  })
})

test('Invalid provenance values are omitted and non-admin actors are denied',async()=>{
  const env={RC19_BUILD_COMMIT_SHA:'not-a-sha',VERCEL_GIT_COMMIT_SHA:'c'.repeat(39),
    VERCEL_DEPLOYMENT_ID:'deployment-secret',RC19_BUILD_WORKFLOW_RUN_ID:'../../run'}
  const invalidResponse=await createReleaseProvenanceHandler({resolveUser:async()=>admin,env})(request())
  assert.equal((await invalidResponse.json()).provenance_status,'incomplete')

  const denied=await createReleaseProvenanceHandler({
    resolveUser:async()=>({...admin,id:'auth-member',systemPermission:'member'}),env,
  })(request())
  assert.equal(denied.status,403)
})

for(const [name,explicit,provider,expected] of [
  ['different valid SHAs','a'.repeat(40),'b'.repeat(40),'BUILD_SHA_CONFLICT'],
  ['invalid explicit SHA','not-a-sha','b'.repeat(40),'BUILD_SHA_INVALID'],
  ['invalid provider SHA','a'.repeat(40),'not-a-sha','BUILD_SHA_INVALID'],
] as const){
  test('provenance fails closed for '+name,async()=>{
    const response=await createReleaseProvenanceHandler({resolveUser:async()=>admin,env:{
      RC19_BUILD_COMMIT_SHA:explicit,VERCEL_GIT_COMMIT_SHA:provider,
      VERCEL_DEPLOYMENT_ID:'dpl_AbC_123',VERCEL_ENV:'production',
    }})(request())
    assert.equal(response.status,200)
    assert.equal(response.headers.get('Cache-Control'),'no-store')
    const body=await response.json()
    assert.equal(body.provenance_status,'incomplete')
    assert.equal(body.build_commit_sha,null)
    assert.equal(body.provenance_error,expected)
  })
}

test('matching normalized SHAs attest one identity',async()=>{
  const response=await createReleaseProvenanceHandler({resolveUser:async()=>admin,env:{
    RC19_BUILD_COMMIT_SHA:' '+'A'.repeat(40)+' ',VERCEL_GIT_COMMIT_SHA:'a'.repeat(40),
    VERCEL_DEPLOYMENT_ID:'dpl_AbC_123',VERCEL_ENV:'production',
  }})(request())
  const body=await response.json()
  assert.equal(body.provenance_status,'complete')
  assert.equal(body.build_commit_sha,'a'.repeat(40))
  assert.equal(body.provenance_error,undefined)
})

test('valid provider SHA alone with deployment ID remains supported',async()=>{
  const response=await createReleaseProvenanceHandler({resolveUser:async()=>admin,env:{
    VERCEL_GIT_COMMIT_SHA:'b'.repeat(40),VERCEL_DEPLOYMENT_ID:'dpl_AbC_123',VERCEL_ENV:'production',
  }})(request())
  const body=await response.json()
  assert.equal(body.provenance_status,'complete')
  assert.equal(body.build_commit_sha,'b'.repeat(40))
})

test('RC19 manual production cutover: main and integration must not trigger Git auto-deployment', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const policy = config.git?.deploymentEnabled
  assert.equal(policy?.main, false, 'main must not deploy before the approved migration')
  assert.equal(policy?.['integration/rc19-w4-codex02'], false, 'integration must not create Preview deployments')
  assert.ok(Object.values(policy).every(value => value === false), 'no conflicting enabled branch rule')
})
