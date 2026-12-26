# Batch 9 Stage 9.4 Report — `MOD-00` App Shell (`#rail`, `.shell`, `#top`, `#main`, `#mobileNav`, `#dialog`, `#toast`)

- **Next Build ID**: `FwEFMl_2fHX2Z9Zr4Ed54`
- **Modified Scope**:
  - `app/(dashboard)/layout.tsx`: omits `<div data-operational-storage-routing-mode className="contents">` wrapper strictly when `v40DemoPreview === true` (Production / non-demo layout unchanged).
  - `components/v40/shell/V40AppShell.tsx`: replaces outer `<div data-testid="production-app-shell">` wrapper with React Fragment (`<>...</>`), attaches shell test/readiness/screen/density attributes directly onto `<div className="shell">`, and renders `<dialog id="dialog" />` and `<div className="toast" id="toast">` directly inside `<body>`.
  - `components/v40/shell/V40Sidebar.tsx`: renders group headers as `<div role="button" tabIndex={0} className="rail-caption">` matching HTML `<div class="rail-caption">` tag.
  - `app/styles/v40-p01-foundation.css`: fixes responsive rule `@media (max-width: 768px)` -> `@media (max-width: 760px)` to match HTML mobile breakpoint and preserve desktop horizontal layout on 768px tablet.

## 1. Before (`layer-9.3`) vs After (`layer-9.4`) on `01-dashboard`
| Viewport | Layer 9.3 Diff | Layer 9.4 Diff | `styleDiffs` | `overflowPx` | Key Verified Outcome |
| --- | --- | --- | ---: | ---: | --- |
| `1440x900` | `510,138 px` (`39.3625%`) | `510,143 px` (`39.3629%`) | `9` (from `10`) | `0` | `#rail`, `.shell`, `#dialog`, `#toast` are now direct siblings under `body`; `html.borderTopColor` matched (`rgb(15, 23, 42)`) |
| `768x1024` | `343,764 px` (`43.7119%`) | **`339,576 px` (`43.1793%`)** | `9` | `0` | **`-4,188 px` reduction** on tablet after restoring `760px` breakpoint |
| `390x844` | `173,001 px` (`52.5583%`) | `173,001 px` (`52.5583%`) | `12` | `0` | Mobile shell & `mobileNav` aligned with `0px` horizontal overflow |

## 2. Gates Executed
- `eslint --max-warnings=0`, `tsc --noEmit`: **PASS**
- `22/22` non-demo & parity engine Node tests: **PASS**
- `playwright test --config=playwright.v40.config.ts tests/v40-frontend/v40-network-isolation.spec.ts`: **PASS**
