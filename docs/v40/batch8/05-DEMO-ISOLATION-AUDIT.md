# Batch 8.6 — P0-06 Demo Isolation & Boundary Audit

## 1. Hardened Isolation Boundaries
1. **Strict Environment Guard (`lib/auth/authMode.ts`)**:
   - `resolveV40DemoPreviewMode()` evaluates `NEXT_PUBLIC_V40_DEMO_PREVIEW`, `VERCEL_ENV`, `NODE_ENV`, `V40_LOCAL_DEMO_PREVIEW`, and `serverVerifiedAttr`.
   - Fails closed (`false`) whenever `VERCEL_ENV === 'production'`, unknown `VERCEL_ENV` (`staging`), missing env variables, conflicting flags, or `NODE_ENV === 'production'` without `VERCEL_ENV === 'preview'` or `V40_LOCAL_DEMO_PREVIEW === 'true'`.
   - Server evaluates `demoPreviewEnabled` in `app/layout.tsx` (`<html data-v40-demo={demoPreviewEnabled ? "1" : undefined}>`) and passes `<V40DataSourceProvider enabled={demoPreviewEnabled}>`, eliminating server/client hydration drift and preventing client query/header spoofing.
2. **Global Provider Pass-Through (`lib/v40-frontend/data-sources/V40DataSourceProvider.tsx`)**:
   - When `enabled === false` (non-demo / Production mode), renders `{children}` directly without calling `getDefaultV40DataSource()`, reading/writing `localStorage`, or firing `syncFromStore()`.
3. **Middleware Guard (`proxy.ts`)**:
   - Demo bypass ONLY executes when server `isV40DemoPreviewMode()` is true; non-demo mode strips spoofed `x-visual-qa-*` headers and enforces `authProxy(request)`.

## 2. Verified Isolation Matrix (`ISO-001` to `ISO-018`) + Live Server Probe
- **Node Unit & Security Tests (`01bfbd7c4309004048d01b6e45b77b87facdf91c`)**:
  - `tests/v40-frontend/demo-isolation.test.ts` (`ISO-001..008`, `ISO-015`, `ISO-016`) + `tests/security-qa-header-trust.test.ts` + `tests/rc19-c4.4-rbac-behavior.test.ts` + `tests/rc19-my-payslip.test.ts`: **PASS (0 fail)**.
- **Playwright Network & Hydration Isolation (`7b4a548941c15b7c45f206559f217aea8f2d7ea2`)**:
  - Suite: `tests/v40-frontend/v40-network-isolation.spec.ts` (`ISO-009..014`, `ISO-017`, `ISO-018`) -> **PASS**.
  - Evidence (`docs/v40/evidence/batch8/network-summary.json`):
    - Routes tested: `11` (`/`, `/calendar`, `/shifts`, `/staffing`, `/resources`, `/swaps`, `/live`, `/reports`, `/storage`, `/payroll`, `/settings`) + role switch (`Member`) + `resetDemo`.
    - `localNextAsset`: `722`, `sameOriginApi`: `0`, `supabaseOrProd`: `0`, `cloudStorage`: `0`, `otherExternal`: `0`.
    - `wsAttempts`: `0`, `esAttempts`: `0`, `beaconAttempts`: `0`.
    - `hydrationWarnings`: `0`, `consoleErrors`: `0`, `pageErrors`: `0`.
- **Non-Demo Fail-Closed Local Runtime Probe (`7b4a548941c15b7c45f206559f217aea8f2d7ea2`)**:
  - Started compiled server on port `3141` with `NEXT_PUBLIC_V40_DEMO_PREVIEW=false` and `V40_LOCAL_DEMO_PREVIEW` unset:
    - `GET /dashboard` -> `HTTP 307` redirecting to `/login?reason=auth_unavailable&next=%2Fdashboard`
    - `GET /shifts` -> `HTTP 307` redirecting to `/login?reason=auth_unavailable&next=%2Fshifts`
    - `GET /login` -> `HTTP 200` (no demo bypass on protected routes; note: `NEXT_PUBLIC_V40_DEMO_PREVIEW` inlined into static build HTML only affects client bundle attribute unless built with `NEXT_PUBLIC_V40_DEMO_PREVIEW=false`, which Vercel Production enforces).
- Consolidated summary artifact: `docs/v40/evidence/batch8/isolation-results.json`.
