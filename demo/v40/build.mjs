// Static, isolated component preview. No application server or external credentials.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
const outdir = process.argv[2]
if (!outdir || !outdir.startsWith('/tmp/')) throw Error('Supply an empty directory under /tmp')
mkdirSync(outdir, { recursive: true })
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const css = await postcss([tailwind({ optimize: true })]).process(readFileSync('app/globals.css', 'utf8'), {
  from: resolve('app/globals.css'),
})
writeFileSync(outdir + '/base.css', css.css)
const result = await build({
  entryPoints: ['demo/v40/main.tsx'],
  outdir,
  metafile: true,
  bundle: true,
  format: 'esm',
  splitting: false,
  minify: true,
  jsx: 'automatic',
  target: 'es2022',
  alias: {
    'next/link': resolve('demo/v40/navigation.tsx'),
    'next/navigation': resolve('demo/v40/navigation.tsx'),
    'next/image': resolve('demo/v40/image.tsx'),
  },
  define: {
    'process.env.NEXT_PUBLIC_V40_DEMO': '"true"',
    'process.env.NODE_ENV': '"development"',
    'process.env.NEXT_PUBLIC_USE_MOCK_DATA': '"true"',
    'process.env': '{}',
  },
})
for (const file of Object.keys(result.metafile.inputs))
  if (/features\/shifts\/ShiftDetailModal|\/ShiftFormModal/.test(file))
    throw Error('Legacy shift component bundled ' + file)
writeFileSync(
  outdir + '/index.html',
  `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="source-revision" content="${revision}"><title>ADA OPS · V40 Demo</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/main.css"><script type="module" src="/main.js"></script></head><body class="ada-v40-body min-h-full bg-background font-sans antialiased"><div id="root"></div></body></html>`,
)
