import { existsSync, readFileSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const projectRoot = resolvePath(dirname(fileURLToPath(import.meta.url)), '..')

function resolve(specifier, context, nextResolve) {
  // `server-only` is a Next.js build-time boundary. Node contract tests run
  // outside React Server Components, so resolve its documented empty marker.
  if (specifier === 'server-only') {
    const empty = resolvePath(projectRoot, 'node_modules/server-only/empty.js')
    if (existsSync(empty)) return { url: pathToFileURL(empty).href, shortCircuit: true }
  }
  // Export real Next classes through ESM on both Node 22 and Node 24.
  if (specifier === 'next/server') {
    const serverShim = resolvePath(projectRoot, 'tests/next-server-test-shim.mjs')
    if (existsSync(serverShim)) return { url: pathToFileURL(serverShim).href, shortCircuit: true }
  }
  if (specifier === 'next/headers') {
    const headersJs = resolvePath(projectRoot, 'node_modules/next/headers.js')
    if (existsSync(headersJs)) return { url: pathToFileURL(headersJs).href, shortCircuit: true }
  }
  if (specifier === 'next/navigation') {
    const navigationShim = resolvePath(projectRoot, 'tests/next-navigation-test-shim.mjs')
    if (existsSync(navigationShim)) return { url: pathToFileURL(navigationShim).href, shortCircuit: true }
  }
  if (specifier === 'next/link') {
    const linkShim = resolvePath(projectRoot, 'tests/next-link-test-shim.mjs')
    if (existsSync(linkShim)) return { url: pathToFileURL(linkShim).href, shortCircuit: true }
  }
  if (specifier === 'next/image') {
    const imageShim = resolvePath(projectRoot, 'tests/next-image-test-shim.mjs')
    if (existsSync(imageShim)) return { url: pathToFileURL(imageShim).href, shortCircuit: true }
  }
  if (specifier === 'next/dynamic') {
    const dynamicShim = resolvePath(projectRoot, 'tests/next-dynamic-test-shim.mjs')
    if (existsSync(dynamicShim)) return { url: pathToFileURL(dynamicShim).href, shortCircuit: true }
  }
  let candidate
  if (specifier.startsWith('@/')) {
    candidate = resolvePath(projectRoot, specifier.slice(2))
  } else if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL?.startsWith('file:')
  ) {
    candidate = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier)
  }

  if (candidate) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true }
    }
    for (const extension of ['.ts', '.tsx', '.js', '.mjs']) {
      if (existsSync(`${candidate}${extension}`)) {
        return { url: pathToFileURL(`${candidate}${extension}`).href, shortCircuit: true }
      }
      const indexCandidate = resolvePath(candidate, `index${extension}`)
      if (existsSync(indexCandidate)) {
        return { url: pathToFileURL(indexCandidate).href, shortCircuit: true }
      }
    }
  }

  return nextResolve(specifier, context)
}

function load(url, context, nextLoad) {
  // Node renders component markup in contract tests; Next.js handles the CSS in the application.
  if (url.startsWith('file:') && url.endsWith('.css') && fileURLToPath(url).startsWith(projectRoot)) {
    return { format: 'module', source: 'export {}', shortCircuit: true }
  }
  if (url.startsWith('file:') && url.endsWith('.json')) {
    const filename = fileURLToPath(url)
    if (!filename.startsWith(projectRoot) || /[/\\]node_modules[/\\]/u.test(filename)) return nextLoad(url, context)
    return { format: 'module', source: `export default ${readFileSync(filename, 'utf8').trim()};`, shortCircuit: true }
  }
  if (url.startsWith('file:') && /\.(?:ts|tsx)$/.test(url)) {
    const filename = fileURLToPath(url)
    const source = readFileSync(filename, 'utf8')
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: filename,
    })
    return { format: 'module', source: transpiled.outputText, shortCircuit: true }
  }
  return nextLoad(url, context)
}

registerHooks({ resolve, load })
