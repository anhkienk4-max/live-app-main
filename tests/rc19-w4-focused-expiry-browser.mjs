import { writeFileSync } from 'node:fs'
import { prepareCombinedExpiryBrowser } from './rc19-w4-combined-expiry-browser.mjs'
let probe
try {
  const mode=process.env.RC19_W4_FOCUSED_EXPIRY_MODE ?? 'exchange'
  if (!['exchange','replacement'].includes(mode)) throw new Error('EXPIRY_FOCUSED_MODE_INVALID')
  probe=await prepareCombinedExpiryBrowser({appOrigin:process.env.RC19_W4_NEXT_BASE_URL,applicationSha:process.env.RC19_W4_EXPECTED_APPLICATION_SHA,marker:process.env.RC19_W4_RUNTIME_DATABASE_MARKER,focusedExchange:mode==='exchange',focusedReplacement:mode==='replacement'})
  const result=await probe.finish()
  writeFileSync(process.env.RC19_W4_FOCUSED_EXPIRY_RECEIPT,JSON.stringify(result))
  console.log('RC19_FOCUSED_EXPIRY_BROWSER_PASS')
} catch(error) {
  const code=String(error?.message??'').match(/\b(?:COMBINED_EXPIRY|EXPIRY)_[A-Z0-9_]{3,100}\b/u)?.[0]??'FOCUSED_EXPIRY_UNCLASSIFIED'
  console.log('RC19_FOCUSED_EXPIRY_FAILURE='+code)
  process.exitCode=1
} finally {
  await probe?.close()
}
