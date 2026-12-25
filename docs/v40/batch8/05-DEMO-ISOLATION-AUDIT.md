# Batch 8.6 — P0-06 Demo Isolation & Boundary Audit

## 1. Hardened Isolation Boundaries
1. **Strict Environment Guard (`lib/auth/authMode.ts`)**:
   - Implemented `resolveV40DemoPreviewMode()` evaluating `NEXT_PUBLIC_V40_DEMO_PREVIEW`, `VERCEL_ENV`, `NODE_ENV`, `V40_LOCAL_DEMO_PREVIEW`, and `serverVerifiedAttr`.
   - Fails closed (`false`) whenever `VERCEL_ENV === 'production'`, unknown `VERCEL_ENV` (e.g. `staging`), missing env variables, conflicting flags, or `NODE_ENV === 'production'` without `VERCEL_ENV === 'preview'` or `V40_LOCAL_DEMO_PREVIEW === 'true'`.
   - Server evaluates `demoPreviewEnabled` in `app/layout.tsx` (`<html data-v40-demo={demoPreviewEnabled ? "1" : undefined}>`) and passes `<V40DataSourceProvider enabled={demoPreviewEnabled}>`, eliminating server/client hydration drift and preventing client query/header spoofing from activating demo mode.
2. **Global Provider Pass-Through (`lib/v40-frontend/data-sources/V40DataSourceProvider.tsx`)**:
   - When `enabled === false` (non-demo / Production mode), renders `{children}` directly without calling `getDefaultV40DataSource()`, reading/writing `localStorage`, registering listeners, or firing `syncFromStore()`.
3. **Middleware Guard (`proxy.ts`)**:
   - Demo bypass ONLY executes when server `isV40DemoPreviewMode()` is true; Production mode strips spoofed `x-visual-qa-*` headers and enforces `authProxy(request)`.
   - `ProductionAppShell` remains untouched for non-demo / Production routes; V40-only shell cleanup is deferred until Phase 2 Owner sign-off.

## 2. Isolation Test Matrix (ISO-001 to ISO-018)
Executed Node tests via `node --import ./tests/typescript-alias-loader.mjs --test tests/v40-frontend/demo-isolation.test.ts tests/security-qa-header-trust.test.ts tests/rc19-c4.4-rbac-behavior.test.ts tests/rc19-my-payslip.test.ts` (28/28 PASS); Playwright runtime network checks queued in `tests/v40-frontend/v40-network-isolation.spec.ts` for Step 5.
- **ISO-001..ISO-008**: Verified in `demo-isolation.test.ts` (PASS).
- **ISO-009..ISO-014, ISO-017, ISO-018**: Covered by `v40-network-isolation.spec.ts` (intercepting `fetch`/XHR/same-origin `/api/*`, `WebSocket`, `EventSource`, `navigator.sendBeacon`, hydration warnings) — pending Step 5 execution on consolidated Next.js build.
- **ISO-015, ISO-016**: Verified in `demo-isolation.test.ts` & `security-qa-header-trust.test.ts` (PASS).
