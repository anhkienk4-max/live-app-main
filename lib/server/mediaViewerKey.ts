import 'server-only'
import {createHash,createHmac,createPrivateKey,createPublicKey,generateKeyPairSync,sign, type KeyObject} from 'node:crypto'
import {isMediaPath} from '@/lib/media/mediaViewerPolicy'
import {PRODUCTION_SUPABASE_REF,resolveSupabaseTarget,STAGING_SUPABASE_REF} from '@/lib/supabase/environmentIdentity'

type MediaKeySettings={
  appOrigin:string;issuer:string;mediaOrigin:string;audience:'ada-media-monitor';
  kid:string;privateKey:KeyObject
}
const GLOBAL_DEV_KEY_SLOT = '__adaDevEphemeralMediaKeyPair' as const
const noSlash=(v:string)=>v.replace(/\/$/,'')
const loopbackOrHttpsOrigin=(raw:string)=>{
  const url=new URL(raw)
  const isLoopback=url.protocol==='http:'&&(url.hostname==='127.0.0.1'||url.hostname==='localhost')
  if((url.protocol!=='https:'&&!isLoopback)||url.username||url.password||url.pathname!=='/'
    ||url.search||url.hash||raw!==noSlash(url.origin))throw new Error('MEDIA_ORIGIN_INVALID')
  return url.origin
}
const httpsOrigin=(raw:string,expectedHost?:string)=>{
  const url=new URL(raw)
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'
    ||url.search||url.hash||url.port||raw!==noSlash(url.origin)
    ||expectedHost&&url.hostname!==expectedHost)throw new Error('MEDIA_ORIGIN_INVALID')
  return url.origin
}
/** Explicit server-side release scope; never rely on a browser flag for authorization. */
export function isRemoteMediaDeferred(env:NodeJS.ProcessEnv=process.env):boolean{
  return env.MEDIA_REMOTE_WAN_DEFERRED==='true'
}
/** Loads secret lazily; importing or building the app never issues credentials. */
export function loadMediaKeySettings(env:NodeJS.ProcessEnv=process.env):MediaKeySettings{
  if(isRemoteMediaDeferred(env)||env.MEDIA_VIEWER_ENABLED!=='true')throw new Error('MEDIA_VIEWER_DISABLED')
  const privatePem=env.MEDIA_JWT_ES256_PRIVATE_KEY_PEM?.replace(/\\n/g,'\n')
  if(!privatePem||privatePem.length>10000)throw new Error('MEDIA_SIGNING_KEY_MISSING')
  const kid=env.MEDIA_JWT_KID
  if(!kid||!/^[A-Za-z0-9_-]{4,64}$/.test(kid))throw new Error('MEDIA_KID_INVALID')
  const privateKey=createPrivateKey(privatePem)
  const publicKey=createPublicKey(privateKey).export({format:'jwk'})
  if(privateKey.asymmetricKeyType!=='ec'||publicKey.crv!=='P-256')
    throw new Error('MEDIA_KEY_CURVE_INVALID')
  const appOrigin=httpsOrigin(env.MEDIA_APP_ORIGIN??'')
  const issuer=httpsOrigin(env.MEDIA_JWT_ISSUER??'')
  if(issuer!==appOrigin)throw new Error('MEDIA_ISSUER_MISMATCH')
  const mediaOrigin=httpsOrigin(env.MEDIA_PUBLIC_HLS_ORIGIN??'')
  if(mediaOrigin===appOrigin)throw new Error('MEDIA_ORIGIN_COLLISION')
  // A Preview issuer must never operate against the Production database,
  // even if a shared Vercel Preview configuration inherited Production vars.
  if(env.VERCEL_ENV==='preview'){
    if(appOrigin==='https://ops5729.top'
      ||mediaOrigin==='https://media.ops5729.top'
      ||env.MEDIA_JWT_KID?.toLowerCase().startsWith('prod'))
      throw new Error('MEDIA_PREVIEW_PROD_ISSUER_BLOCKED')
    if(env.VERCEL!=='1'||env.VERCEL_TARGET_ENV&&env.VERCEL_TARGET_ENV!=='preview'
      ||env.NEXT_PUBLIC_USE_MOCK_DATA==='true')
      throw new Error('MEDIA_PREVIEW_ENV_INVALID')
    const clientUrl=env.NEXT_PUBLIC_SUPABASE_URL
    const serverUrl=env.SUPABASE_URL
    if(!clientUrl||!serverUrl)
      throw new Error('MEDIA_STAGING_SUPABASE_REQUIRED')
    const clientRef=resolveSupabaseTarget(clientUrl).projectRef
    const serverRef=resolveSupabaseTarget(serverUrl).projectRef
    if(clientRef!==STAGING_SUPABASE_REF||serverRef!==STAGING_SUPABASE_REF)
      throw new Error('MEDIA_STAGING_SUPABASE_MISMATCH')
    if(env.NEXT_PUBLIC_MEDIA_GATEWAY_ORIGIN!==mediaOrigin)
      throw new Error('MEDIA_STAGING_GATEWAY_MISMATCH')
  }
  return {appOrigin,issuer,mediaOrigin,audience:'ada-media-monitor',kid,privateKey}
}
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url')
export function getPublicMediaJwks(settings:MediaKeySettings){
  const jwk=createPublicKey(settings.privateKey).export({format:'jwk'})
  return {keys:[{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y,kid:settings.kid,use:'sig',alg:'ES256'}]}
}
export function signMediaViewerGrant({settings,path,now=Date.now(),validUntil}:{
  settings:MediaKeySettings;path:string;now?:number;validUntil?:number
}){
  if(!isMediaPath(path)||!Number.isFinite(now))throw new Error('MEDIA_PATH_INVALID')
  const iat=Math.floor(now/1000)
  if(validUntil!==undefined&&!Number.isFinite(validUntil))throw new Error('MEDIA_GRANT_EXPIRED')
  const exp=validUntil===undefined?iat+90:Math.min(iat+90,Math.floor(validUntil/1000))
  if(!Number.isFinite(exp)||exp*1000<=now)throw new Error('MEDIA_GRANT_EXPIRED')
  const first=encode({alg:'ES256',typ:'JWT',kid:settings.kid})
  const second=encode({iss:settings.issuer,aud:settings.audience,iat,nbf:iat-1,
    exp,mediamtx_permissions:[{action:'read',path}]})
  const message=first+'.'+second
  const signature=sign('sha256',Buffer.from(message),{key:settings.privateKey,dsaEncoding:'ieee-p1363'})
  return {token:message+'.'+signature.toString('base64url'),
    expiresAt:new Date(exp*1000).toISOString(),
    url:settings.mediaOrigin+'/'+path+'/index.m3u8'}
}

export function signMediaPublishGrant({settings,path,sub,now=Date.now()}:{
  settings:MediaKeySettings;path:string;sub?:string;now?:number
}){
  if(!isMediaPath(path)||!Number.isFinite(now))throw new Error('MEDIA_PATH_INVALID')
  const iat=Math.floor(now/1000),exp=iat+90
  const first=encode({alg:'ES256',typ:'JWT',kid:settings.kid})
  const second=encode({iss:settings.issuer,aud:settings.audience,...(sub?{sub}:{}),iat,nbf:iat-1,
    exp,mediamtx_permissions:[{action:'publish',path}]})
  const message=first+'.'+second
  const signature=sign('sha256',Buffer.from(message),{key:settings.privateKey,dsaEncoding:'ieee-p1363'})
  return {token:message+'.'+signature.toString('base64url'),
    expiresAt:new Date(exp*1000).toISOString(),
    whipUrl:settings.mediaOrigin+'/'+path+'/whip'}
}

export function deterministicShiftMediaPath(shiftId:string):string{
  const sanitized=shiftId.trim().toLowerCase().replace(/[^a-z0-9_]+/g,'_').slice(0,40).replace(/^_+|_+$/g,'')||'room'
  const suffix=createHash('md5').update(shiftId).digest('hex').slice(0,8)
  return `shift_${sanitized}_${suffix}`
}

export function loadLiveSessionMediaSettings(env:NodeJS.ProcessEnv=process.env):MediaKeySettings{
  if(isRemoteMediaDeferred(env))throw new Error('MEDIA_VIEWER_DISABLED')
  if(env.MEDIA_VIEWER_ENABLED==='true'&&env.MEDIA_DEV_EPHEMERAL_KEY_ENABLED!=='true'){
    return loadMediaKeySettings(env)
  }
  const canUseDevEphemeral=
    env.MEDIA_DEV_EPHEMERAL_KEY_ENABLED==='true'
    &&env.VERCEL!=='1'
    &&!env.VERCEL_ENV
    &&env.NODE_ENV!=='production'
  if(!canUseDevEphemeral){
    return loadMediaKeySettings(env)
  }
  for(const urlKey of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_URL'] as const){
    const rawUrl=env[urlKey]
    if(rawUrl&&resolveSupabaseTarget(rawUrl).projectRef===PRODUCTION_SUPABASE_REF){
      throw new Error('MEDIA_DEV_PROD_TARGET_FORBIDDEN')
    }
  }
  const configuredPem=env.MEDIA_JWT_ES256_PRIVATE_KEY_PEM?.replace(/\\n/g,'\n')
  let activePair:{kid:string;privateKey:KeyObject}
  if(configuredPem){
    const privateKey=createPrivateKey(configuredPem)
    const jwk=createPublicKey(privateKey).export({format:'jwk'})
    if(privateKey.asymmetricKeyType!=='ec'||jwk.crv!=='P-256'){
      throw new Error('MEDIA_KEY_CURVE_INVALID')
    }
    const kid=env.MEDIA_JWT_KID
    if(!kid||!/^[A-Za-z0-9_-]{4,64}$/.test(kid)){
      throw new Error('MEDIA_KID_INVALID')
    }
    activePair={kid,privateKey}
  }else{
    const globalScope=globalThis as unknown as Record<string,{kid:string;privateKey:KeyObject}|undefined>
    if(!globalScope[GLOBAL_DEV_KEY_SLOT]){
      const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
      globalScope[GLOBAL_DEV_KEY_SLOT]={kid:'ada-dev-ephemeral-p256',privateKey:pair.privateKey}
    }
    activePair=globalScope[GLOBAL_DEV_KEY_SLOT]!
  }
  const appOrigin=loopbackOrHttpsOrigin(env.MEDIA_APP_ORIGIN??env.NEXT_PUBLIC_APP_ORIGIN??'http://127.0.0.1:3210')
  const mediaOrigin=loopbackOrHttpsOrigin(env.MEDIA_ORIGIN??env.NEXT_PUBLIC_MEDIA_ORIGIN??'http://127.0.0.1:8898')
  if(mediaOrigin===appOrigin)throw new Error('MEDIA_ORIGIN_COLLISION')
  return {
    appOrigin,
    issuer:appOrigin,
    mediaOrigin,
    audience:'ada-media-monitor',
    kid:activePair.kid,
    privateKey:activePair.privateKey,
  }
}

export type MediaIceServerEntry={
  urls:string|string[]
  username?:string
  credential?:string
}

const STRICT_SERVER_ICE_URL_PATTERN=/^(stun|stuns|turn|turns):(?:\[[0-9a-f:]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?$/iu

function assertValidServerIceUrl(rawUrl:string,turnOnly=false):string{
  const url=rawUrl.trim()
  const match=url.length<=512?STRICT_SERVER_ICE_URL_PATTERN.exec(url):null
  if(!match||(match[2]&&(Number(match[2])<1||Number(match[2])>65535))){
    throw new Error('MEDIA_ICE_SERVERS_INVALID')
  }
  const scheme=match[1].toLowerCase()
  const isTurn=scheme==='turn'||scheme==='turns'
  if(turnOnly&&!isTurn)throw new Error('MEDIA_ICE_SERVERS_INVALID')
  if(!isTurn&&match[3])throw new Error('MEDIA_ICE_SERVERS_INVALID')
  return url
}

function parseIceServerEntries(raw:string):unknown[]{
  const trimmed=raw.trim()
  if(!trimmed)return []
  if(trimmed.startsWith('[')){
    let parsed:unknown
    try{
      parsed=JSON.parse(trimmed)
    }catch{
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    if(!Array.isArray(parsed)||parsed.length>16)throw new Error('MEDIA_ICE_SERVERS_INVALID')
    return parsed
  }
  const items=trimmed.split(',').map(item=>item.trim()).filter(Boolean)
  if(items.length>16)throw new Error('MEDIA_ICE_SERVERS_INVALID')
  return items.map(urls=>({urls}))
}

function validateServerIceEntry(entry:unknown,turnOnly=false):MediaIceServerEntry{
  if(!entry||typeof entry!=='object'||Array.isArray(entry))throw new Error('MEDIA_ICE_SERVERS_INVALID')
  const candidate=entry as Record<string,unknown>
  const rawUrls=typeof candidate.urls==='string'
    ?[candidate.urls]
    :Array.isArray(candidate.urls)
      ?candidate.urls
      :null
  if(!rawUrls||rawUrls.length===0||rawUrls.length>16)throw new Error('MEDIA_ICE_SERVERS_INVALID')
  const validUrls:string[]=[]
  let needsTurnCredentials=false
  for(const rawUrl of rawUrls){
    if(typeof rawUrl!=='string')throw new Error('MEDIA_ICE_SERVERS_INVALID')
    const url=assertValidServerIceUrl(rawUrl,turnOnly)
    if(/^turns?:/iu.test(url))needsTurnCredentials=true
    validUrls.push(url)
  }
  const server:MediaIceServerEntry={urls:validUrls.length===1?validUrls[0]:validUrls}
  if(needsTurnCredentials){
    if(typeof candidate.username!=='string'||!candidate.username.trim()
      ||typeof candidate.credential!=='string'||!candidate.credential){
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    server.username=candidate.username.trim()
    server.credential=candidate.credential
  }else if(candidate.username!==undefined||candidate.credential!==undefined){
    throw new Error('MEDIA_ICE_SERVERS_INVALID')
  }
  return server
}

function parseTurnUrlList(raw:string):string[]{
  const trimmed=raw.trim()
  if(!trimmed)return []
  let candidates:unknown[]
  if(trimmed.startsWith('[')){
    try{
      const parsed:unknown=JSON.parse(trimmed)
      if(!Array.isArray(parsed))throw new Error('MEDIA_ICE_SERVERS_INVALID')
      candidates=parsed
    }catch{
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
  }else{
    candidates=trimmed.split(',').map(item=>item.trim()).filter(Boolean)
  }
  if(candidates.length===0||candidates.length>16)throw new Error('MEDIA_ICE_SERVERS_INVALID')
  return candidates.map(item=>{
    if(typeof item!=='string')throw new Error('MEDIA_ICE_SERVERS_INVALID')
    return assertValidServerIceUrl(item,true)
  })
}

export function resolveServerMediaIceServers({
  mediaOrigin,
  sub,
  now=Date.now(),
  ttlSeconds=90,
  env=process.env,
}:{
  mediaOrigin:string
  sub?:string
  now?:number
  ttlSeconds?:number
  env?:NodeJS.ProcessEnv
}):MediaIceServerEntry[]{
  if(env.NEXT_PUBLIC_MEDIA_TURN_SHARED_SECRET?.trim()||env.NEXT_PUBLIC_MEDIA_TURN_SECRET?.trim()){
    throw new Error('MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN')
  }
  const publicIceRaw=env.NEXT_PUBLIC_MEDIA_ICE_SERVERS?.trim()
  if(publicIceRaw){
    for(const entry of parseIceServerEntries(publicIceRaw)){
      if(entry&&typeof entry==='object'&&'credential' in entry&&(entry as Record<string,unknown>).credential!==undefined){
        throw new Error('MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN')
      }
      validateServerIceEntry(entry,false)
    }
  }

  const servers:MediaIceServerEntry[]=[]
  const serverIceRaw=env.MEDIA_ICE_SERVERS?.trim()
  if(serverIceRaw){
    const entries=parseIceServerEntries(serverIceRaw)
    if(entries.length===0)throw new Error('MEDIA_ICE_SERVERS_INVALID')
    for(const entry of entries){
      servers.push(validateServerIceEntry(entry,false))
    }
  }

  const turnUrlsRaw=env.MEDIA_TURN_URLS?.trim()
  const turnSecret=env.MEDIA_TURN_SHARED_SECRET?.trim()
  if(Boolean(turnUrlsRaw)!==Boolean(turnSecret)){
    throw new Error('MEDIA_TURN_CONFIG_INCOMPLETE')
  }
  if(turnUrlsRaw&&turnSecret){
    if(!Number.isFinite(now)||!Number.isFinite(ttlSeconds)||ttlSeconds<=0){
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    const turnUrls=parseTurnUrlList(turnUrlsRaw)
    const boundedTtl=Math.min(Math.max(Math.floor(ttlSeconds),30),300)
    const exp=Math.floor(now/1000)+boundedTtl
    const actorTag=(sub||'ada_media').replace(/[^A-Za-z0-9_.-]+/g,'_').slice(0,48)||'ada_media'
    const username=`${exp}:${actorTag}`
    const credential=createHmac('sha1',turnSecret).update(username).digest('base64')
    servers.push({
      urls:turnUrls.length===1?turnUrls[0]:turnUrls,
      username,
      credential,
    })
  }

  if(servers.length>0)return servers

  if(publicIceRaw){
    return parseIceServerEntries(publicIceRaw).map(entry=>validateServerIceEntry(entry,false))
  }

  try{
    const parsed=new URL(mediaOrigin)
    if(['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)){
      return []
    }
  }catch{
    throw new Error('MEDIA_ORIGIN_INVALID')
  }

  return [
    {urls:'stun:stun.l.google.com:19302'},
    {urls:'stun:stun.cloudflare.com:3478'},
  ]
}

export type MediaSigningSettings=ReturnType<typeof loadMediaKeySettings>
