import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const DEFAULT_CONTRACT_FILES = [
  'lib/v40-frontend/contracts/roles.ts',
  'lib/v40-frontend/contracts/common.ts',
  'lib/v40-frontend/contracts/storage.ts',
  'lib/v40-frontend/contracts/domain.ts',
  'lib/v40-frontend/contracts/dataSource.ts',
]

const BUILTIN_TYPE_NAMES = new Set([
  'File',
  'Blob',
  'FormData',
  'Date',
  'URL',
  'Uint8Array',
  'ArrayBuffer',
  'ReadableStream',
  'AbortSignal',
  'RegExp',
  'Error',
  'Map',
  'Set',
])

export function stableCanonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(v => stableCanonicalJson(v)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableCanonicalJson(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function canonicalizeTsType(checker, type, seen = new Set(), depth = 0) {
  if (!type) return { kind: 'unknown' }
  if (depth > 14) return { kind: 'depth_limit', name: checker.typeToString(type) }

  const flags = type.getFlags()
  if (flags & ts.TypeFlags.String) return { kind: 'primitive', value: 'string' }
  if (flags & ts.TypeFlags.Number) return { kind: 'primitive', value: 'number' }
  if (flags & ts.TypeFlags.Boolean) return { kind: 'primitive', value: 'boolean' }
  if (flags & ts.TypeFlags.Null) return { kind: 'primitive', value: 'null' }
  if (flags & ts.TypeFlags.Undefined) return { kind: 'primitive', value: 'undefined' }
  if (flags & ts.TypeFlags.Void) return { kind: 'primitive', value: 'void' }
  if (flags & ts.TypeFlags.Never) return { kind: 'primitive', value: 'never' }
  if (flags & ts.TypeFlags.Unknown) return { kind: 'primitive', value: 'unknown' }
  if (flags & ts.TypeFlags.Any) return { kind: 'primitive', value: 'any' }

  if (type.isStringLiteral() || type.isNumberLiteral()) {
    return { kind: 'literal', value: type.value }
  }
  if (flags & ts.TypeFlags.BooleanLiteral) {
    return { kind: 'literal', value: type.intrinsicName === 'true' }
  }

  if (type.isUnion()) {
    const members = type.types.map(t => canonicalizeTsType(checker, t, seen, depth + 1))
    const keyed = new Map()
    for (const m of members) keyed.set(stableCanonicalJson(m), m)
    const sorted = [...keyed.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v)
    return { kind: 'union', members: sorted }
  }

  if (type.isIntersection()) {
    const members = type.types.map(t => canonicalizeTsType(checker, t, seen, depth + 1))
    const keyed = new Map()
    for (const m of members) keyed.set(stableCanonicalJson(m), m)
    const sorted = [...keyed.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v)
    return { kind: 'intersection', members: sorted }
  }

  const symbol = type.getSymbol() || type.aliasSymbol
  const symbolName = symbol ? symbol.getName() : ''

  if (BUILTIN_TYPE_NAMES.has(symbolName)) {
    return { kind: 'builtin', name: symbolName }
  }

  if (symbolName === 'Promise' || symbolName === 'Array' || symbolName === 'ReadonlyArray') {
    const typeArgs = checker.getTypeArguments(type)
    if (symbolName === 'Promise') {
      return {
        kind: 'promise',
        resolves: canonicalizeTsType(checker, typeArgs[0], seen, depth + 1),
      }
    }
    return {
      kind: 'array',
      item: canonicalizeTsType(checker, typeArgs[0], seen, depth + 1),
    }
  }

  if (checker.isTupleType(type)) {
    const args = checker.getTypeArguments(type)
    return {
      kind: 'tuple',
      items: args.map(t => canonicalizeTsType(checker, t, seen, depth + 1)),
    }
  }

  if (symbolName === 'Record') {
    const args = checker.getTypeArguments(type)
    return {
      kind: 'record',
      key: canonicalizeTsType(checker, args[0], seen, depth + 1),
      value: canonicalizeTsType(checker, args[1], seen, depth + 1),
    }
  }

  // Handle TypeReference to Array/ReadonlyArray via index info or type args
  const typeId = type.id || `${symbolName}:${checker.typeToString(type)}`
  if (seen.has(typeId)) {
    return { kind: 'recursive_ref', name: symbolName || 'anonymous' }
  }

  const nextSeen = new Set(seen)
  nextSeen.add(typeId)

  const callSigs = type.getCallSignatures()
  if (callSigs.length > 0 && type.getProperties().length === 0) {
    const sig = callSigs[0]
    return {
      kind: 'function',
      params: sig.getParameters().map(p => ({
        name: p.getName(),
        optional: Boolean(p.flags & ts.SymbolFlags.Optional),
        type: canonicalizeTsType(checker, checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration || p.declarations?.[0]), nextSeen, depth + 1),
      })),
      returns: canonicalizeTsType(checker, sig.getReturnType(), nextSeen, depth + 1),
    }
  }

  const props = type.getProperties()
  if (props.length > 0) {
    const fields = props
      .map(p => {
        const decl = p.valueDeclaration || p.declarations?.[0]
        const propType = decl ? checker.getTypeOfSymbolAtLocation(p, decl) : checker.getAnyType()
        return {
          name: p.getName(),
          optional: Boolean(p.flags & ts.SymbolFlags.Optional),
          type: canonicalizeTsType(checker, propType, nextSeen, depth + 1),
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
    return {
      kind: 'object',
      fields,
    }
  }

  return { kind: 'opaque', name: symbolName || checker.typeToString(type) }
}

function extractInterfaceMethods(checker, sourceFile, interfaceName, prefix = '') {
  const out = {}
  if (!sourceFile) return out
  for (const stmt of sourceFile.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === interfaceName) {
      const ifaceType = checker.getTypeAtLocation(stmt)
      for (const prop of ifaceType.getProperties()) {
        const decl = prop.valueDeclaration || prop.declarations?.[0]
        const propType = decl ? checker.getTypeOfSymbolAtLocation(prop, decl) : null
        if (!propType) continue
        const sigs = propType.getCallSignatures()
        const key = prefix ? `${prefix}.${prop.getName()}` : prop.getName()
        if (sigs.length > 0) {
          const sig = sigs[0]
          out[key] = {
            params: sig.getParameters().map(p => ({
              name: p.getName(),
              optional: Boolean(p.flags & ts.SymbolFlags.Optional),
              type: canonicalizeTsType(checker, checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration || p.declarations?.[0])),
            })),
            returns: canonicalizeTsType(checker, sig.getReturnType()),
          }
        } else {
          out[key] = {
            optional: Boolean(prop.flags & ts.SymbolFlags.Optional),
            type: canonicalizeTsType(checker, propType),
          }
        }
      }
    }
  }
  return out
}

function extractNamedTypes(checker, sourceFiles, typeNames) {
  const out = {}
  for (const sf of sourceFiles) {
    for (const stmt of sf.statements) {
      if ((ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) && typeNames.includes(stmt.name.text)) {
        const t = checker.getTypeAtLocation(stmt)
        out[stmt.name.text] = canonicalizeTsType(checker, t)
      }
    }
  }
  return out
}

export function extractTypeScriptContractSchemas({
  repoRoot = process.cwd(),
  contractFiles = DEFAULT_CONTRACT_FILES,
  virtualFiles = null,
} = {}) {
  const resolvedPaths = contractFiles.map(f => path.resolve(repoRoot, f))
  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    strictNullChecks: true,
    noEmit: true,
    skipLibCheck: true,
  }

  const defaultHost = ts.createCompilerHost(compilerOptions)
  const vMap = new Map()
  if (virtualFiles) {
    for (const [relOrAbs, content] of Object.entries(virtualFiles)) {
      vMap.set(path.resolve(repoRoot, relOrAbs), content)
    }
  }

  const customHost = {
    ...defaultHost,
    fileExists(fileName) {
      if (vMap.has(path.resolve(fileName))) return true
      return defaultHost.fileExists(fileName)
    },
    readFile(fileName) {
      const resolved = path.resolve(fileName)
      if (vMap.has(resolved)) return vMap.get(resolved)
      return defaultHost.readFile(fileName)
    },
    getSourceFile(fileName, languageVersion, onError, shouldCreateNew) {
      const resolved = path.resolve(fileName)
      if (vMap.has(resolved)) {
        return ts.createSourceFile(resolved, vMap.get(resolved), languageVersion, true)
      }
      return defaultHost.getSourceFile(fileName, languageVersion, onError, shouldCreateNew)
    },
  }

  const existingFiles = resolvedPaths.filter(p => vMap.has(p) || fs.existsSync(p))
  if (existingFiles.length === 0) {
    return { extractedAt: new Date().toISOString(), methods: {}, sharedEnvelopes: {}, methodHashes: {} }
  }

  const program = ts.createProgram(existingFiles, compilerOptions, customHost)
  const checker = program.getTypeChecker()
  const sourceFiles = existingFiles.map(p => program.getSourceFile(p)).filter(Boolean)

  const methods = {}
  for (const sf of sourceFiles) {
    Object.assign(methods, extractInterfaceMethods(checker, sf, 'V40DataSource'))
    Object.assign(methods, extractInterfaceMethods(checker, sf, 'V40StorageDataSource', 'storage'))
    Object.assign(methods, extractInterfaceMethods(checker, sf, 'V40DemoControls', 'demoControls'))
  }

  const sharedEnvelopes = extractNamedTypes(checker, sourceFiles, [
    'V40AsyncResult',
    'V40Error',
    'V40ErrorCode',
    'V40PageResult',
    'V40BulkMutationResult',
    'V40BulkItemResult',
    'V40Capabilities',
  ])

  const methodHashes = {}
  for (const [mName, mSchema] of Object.entries(methods)) {
    methodHashes[mName] = createHash('sha256').update(stableCanonicalJson(mSchema)).digest('hex')
  }

  return {
    extractedAt: new Date().toISOString(),
    methods,
    sharedEnvelopes,
    methodHashes,
  }
}
