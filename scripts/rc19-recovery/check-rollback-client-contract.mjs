import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

export function retiredSignatures(sql) {
  const revoked=[...sql.matchAll(/^REVOKE ALL ON FUNCTION public\.([a-z_]+)\(([^)]*)\) FROM PUBLIC, anon, authenticated, service_role;/gmi)]
  const granted=new Set([...sql.matchAll(/^GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO authenticated;/gmi)].map(m=>m[1]))
  return revoked.filter(m=>!granted.has(m[1])).map(m=>({name:m[1],signature:`${m[1]}(${m[2]})`}))
}
export function classifyClient(source, retired) {
  const tree=ts.createSourceFile('client.ts',source,ts.ScriptTarget.Latest,true)
  const calls=new Set();let dynamic=false
  function visit(node) {
    if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.name.text==='rpc') {
      const arg=node.arguments[0]
      if(arg&&ts.isStringLiteralLike(arg))calls.add(arg.text);else dynamic=true
    }
    ts.forEachChild(node,visit)
  }
  visit(tree)
  const retiredNames=new Set(retired.map(r=>r.name))
  const dependencies=[...calls].filter(name=>retiredNames.has(name)).sort()
  return {classification:tree.parseDiagnostics.length||dynamic?'UNRESOLVED_DYNAMIC_OR_INVALID_SOURCE':dependencies.length?'INCOMPATIBLE_RETIRED_MUTATIONS':calls.has('shift_swap_operation_v1')?'RECEIPT_CLIENT_SOURCE_CANDIDATE':'UNRESOLVED_NO_RECEIPT_CLIENT',
    rpc_calls:[...calls].sort(),retired_dependencies:dependencies,dynamic_rpc:dynamic,
    scope:'static client module only; not deployed-tree identity or runtime compatibility',runtime_verified:false}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const migration='supabase/migrations/20261127100000_rc19_w4_segment_aware_swap_receipts.sql'
  const retired=retiredSignatures(readFileSync(migration,'utf8'))
  const refs=['9b571c9869dfa453fb4a2d6de205ee492bdf0433','fd87de94b2e1aaba52031efffaf0a177e58610e8','72571ce5179d8e3977bccebd5669be97660ffcff','e573b97b','HEAD']
  const clients=refs.map(ref=>{
    try{
      const sha=execFileSync('git',['rev-parse',`${ref}^{commit}`],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
      const source=execFileSync('git',['show',`${sha}:lib/services/supabaseSwapRequestService.ts`],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
      return {source_sha:sha,module_sha256:createHash('sha256').update(source).digest('hex'),...classifyClient(source,retired),exact_deployed_tree_verified:false}
    }catch{return {source_ref:ref,classification:'SOURCE_NOT_AVAILABLE',exact_deployed_tree_verified:false,runtime_verified:false}}
  })
  console.log(JSON.stringify({schema:'rc19-rollback-client-source-contract/v1',retired_signatures:retired,clients,full_07_07:false,permissions_changed:false},null,2))
}
