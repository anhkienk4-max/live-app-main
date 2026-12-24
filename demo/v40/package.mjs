// Only the four reviewed static assets are sent to the protected demo project.
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const [input, output] = process.argv.slice(2)
if (!input?.startsWith('/tmp/') || !output?.startsWith('/tmp/')) throw Error('Use isolated build folders')
mkdirSync(output, { recursive: true })
const assets = ['base.css', 'main.css', 'main.js', 'index.html']
const parts = []
for (const file of assets) {
  const raw = readFileSync(join(input, file))
  const zip = gzipSync(raw, { level: 9 })
  const paths = []
  for (let start = 0; start < zip.length; start += 85000) {
    const name = file.replace('.', '-') + '-' + paths.length + '.gzpart'
    paths.push(name)
    writeFileSync(join(output, name), zip.subarray(start, start + 85000))
  }
  parts.push({ file, paths, sha256: createHash('sha256').update(raw).digest('hex') })
}
writeFileSync(join(output, 'manifest.json'), JSON.stringify(parts))
writeFileSync(
  join(output, 'verify.mjs'),
  `
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
mkdirSync('dist',{recursive:true})
for(const asset of JSON.parse(readFileSync('manifest.json','utf8'))){
 const raw=gunzipSync(Buffer.concat(asset.paths.map(p=>readFileSync(p))))
 if(createHash('sha256').update(raw).digest('hex')!==asset.sha256)throw Error('Build verification failed')
 writeFileSync('dist/'+asset.file,raw)
}`,
)
writeFileSync(
  join(output, 'vercel.json'),
  JSON.stringify({
    framework: null,
    buildCommand: 'node verify.mjs',
    installCommand: '',
    outputDirectory: 'dist',
    rewrites: [{ source: '/((?!.*\\.).*)', destination: '/index.html' }],
    headers: [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          {
            key: 'Content-Security-Policy',
            value:
              "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; img-src 'self' data: blob:",
          },
        ],
      },
    ],
  }),
)
