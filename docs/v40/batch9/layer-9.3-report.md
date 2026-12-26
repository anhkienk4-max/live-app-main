# Batch 9 Stage 9.2–9.3 Report — `html` → `body`, Font Cascade, Preflight Guard & Densities

- **Checkpoint SHA (pre-rebuild verified)**: `01bfbd7c`/`430778dd` → Stage 9.3 build `zHjK0vqDxjOVCCqHQg9dA`
- **Modified Scope**:
  - `app/styles/v40/v40-batch9-reset-guard.css` (new, strictly scoped to `:where(html[data-v40-demo="1"])`)
  - `app/layout.tsx` (conditional demo-only omit of `h-full` / `ada-v40-body min-h-full bg-background font-sans antialiased` / `AdaNavigationTransition` wrapper & fixed toast viewport)
  - `components/ui/toast.tsx` (optional `hideViewport?: boolean`, default `false` for non-demo/Production)

## 1. Before / After Computed Style & Font Comparison (`01-dashboard`)

| Property / Metric | HTML V40 | React Baseline (`ebd1e91b`) | React Layer 9.3 (`zHjK0vqDxjOVCCqHQg9dA`) |
| --- | --- | --- | --- |
| `html.lineHeight` | `normal` | `21px` (Tailwind `@layer base`) | **`normal`** (Match) |
| `body.fontFamily` | `Inter, "Segoe UI", Arial, sans-serif` | `Inter, ui-sans-serif, system-ui, sans-serif` | **`Inter, "Segoe UI", Arial, sans-serif`** (Match) |
| `body.lineHeight` | `normal` | `21px` | **`normal`** (Match) |
| `body.color` | `rgb(15, 23, 42)` | `lab(1.95972 -0.491969 -3.43974)` | **`rgb(15, 23, 42)`** (Match) |
| `body.backgroundColor` | `rgba(0, 0, 0, 0)` | `rgb(246, 248, 251)` | **`rgba(0, 0, 0, 0)`** (Match) |
| CDP `h1` Rendered Platform Font (Linux Chromium) | `Liberation Sans` (`LiberationSans-Bold`, 18 glyphs) | `DejaVu Sans` (`DejaVuSans-Bold`, 18 glyphs) | **`Liberation Sans` (`LiberationSans-Bold`, 18 glyphs)** (Match) |
| Total `styleDiffs` (`1440px`) | `0` | `47` | **`10`** (`-37` diffs resolved) |
| `domDiffCount` (`body`) | `0` | `6` | **`5`** (`body` wrapper count reduced after removing `AdaNavigationTransition` & `ToastProvider` fixed div) |

## 2. Pixel Diff Snapshot (`layer-9.3` vs `baseline`)
- `01-dashboard-1440`: baseline `39.1754%` (`507,713 px`) → Layer 9.3 `39.3625%` (`510,138 px`), `0px` overflow. (Expected to stay ~39% until Stage 9.4 removes the inner `div.contents` / `V40AppShell` wrappers & aligns Topbar/Sidebar, and Stage 9.6 aligns `01-dashboard` content from `week` 66 shifts → `day` 13 shifts.)
- `01-dashboard-768`: baseline `43.6642%` (`343,389 px`) → Layer 9.3 `43.7119%` (`343,764 px`), `0px` overflow.
- `01-dashboard-390`: baseline `51.279%` (`168,790 px`) → Layer 9.3 `52.5583%` (`173,001 px`), `0px` overflow.

## 3. Verification Gates Passed
- `eslint --max-warnings=0`: **PASS** (`0` warnings)
- `tsc --noEmit`: **PASS**
- Non-demo & parity engine tests (`demo-isolation.test.ts`, `production-shell-convergence.test.ts`, `rc19-production-qa-hotfix.test.ts`, `batch9-parity-engine.test.ts`): **22/22 PASS, 0 FAIL**
- Local `next build` (`CI=true NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true`): **56/56 pages PASS**
