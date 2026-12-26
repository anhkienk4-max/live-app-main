# Batch 8.10 — Vercel Preview Deployment & Smoke Verification (`livestream-ops-demo`)

- **Target Project**: `livestream2/livestream-ops-demo` (`--environment preview` ONLY; `ops5729.top` Production untouched)
- **Deployed Source SHA**: `b4d9c25a12ee20647d5892b6f0c3935ac225de55` (App/UI code `7b4a548941c15b7c45f206559f217aea8f2d7ea2`, Contract AST fix `01bfbd7c4309004048d01b6e45b77b87facdf91c`)
- **Deployment ID**: `dpl_DQBwCNM67GpPTSFFpvUZfssNeLSQ`
- **Preview URL**: `https://livestream-ops-demo-l3wq74oj5-livestream2.vercel.app`
- **Created At**: `2026-12-26T06:04:39Z` (`Sat Dec 26 2026 06:04:39 GMT+0000`)
- **Build Result**: **Ready** (`3m 55s`, `[ENV GUARD] preview: target identity verified`, 56/56 Next.js pages built cleanly; `.vercel/` removed after deploy)

## 1. Reachability & Protection Behavior
- **Unauthenticated Public Request (`curl -sSI https://livestream-ops-demo-l3wq74oj5-livestream2.vercel.app`)**:
  - Status: `HTTP/2 302` redirecting to `https://vercel.com/sso-api?...`
  - Reason: **Vercel Deployment Protection (Vercel Authentication)** is active on `livestream-ops-demo`, so anonymous HTTP requests and unauthenticated browser checks cannot bypass Vercel SSO (`PREVIEW_RUNTIME_BLOCKED_BY_AUTH` for unauthenticated callers; Owner signs into Vercel to review in browser).

## 2. Authenticated `vercel curl` SSR Smoke Check (`--scope livestream2`)
Executed authenticated `vercel curl <route> --deployment https://livestream-ops-demo-l3wq74oj5-livestream2.vercel.app --scope livestream2`:

| Route | Response Bytes | `data-v40-demo="1"` | `data-v40-shell="exact"` | `LIST_READ_FAILED` | `<title>` | Status |
| --- | ---: | --- | --- | --- | --- | --- |
| `/` | 57,811 | Present | Present | `0` occurrences | `ADA OPS Livestream` | **PASS (SSR HTML)** |
| `/calendar` | 58,018 | Present | Present | `0` occurrences | `ADA OPS Livestream` | **PASS (SSR HTML)** |
| `/shifts` | 48,135 | Present | Present | `0` occurrences | `ADA OPS Livestream` | **PASS (SSR HTML)** |
| `/staffing` | 47,286 | Present | Present | `0` occurrences | `ADA OPS Livestream` | **PASS (SSR HTML)** |
| `/payroll` | 41,671 | Present | Present | `0` occurrences | `ADA OPS Livestream` | **PASS (SSR HTML)** |

> **Scope Honesty**: Full interactive browser verification on `7b4a5489` ran locally against the compiled Demo Preview server (Playwright `4/4` specs, Visual Parity `31` modules / `54` scenarios, Interaction Coverage `4,822` occurrences), while live Vercel Preview runtime was verified at SSR HTML level via `vercel curl` and awaits authenticated Owner interactive sign-off (`ownerAcceptance: PENDING`).
