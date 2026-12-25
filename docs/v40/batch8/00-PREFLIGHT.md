# Batch 8.0 — Preflight & Source Preservation Report

## 1. Git & Worktree Verification
- **Repository**: `anhkienk4-max/live-app-main`
- **Frontend Working Branch**: `feat/v40-full-react-frontend`
- **Local HEAD SHA**: `90d9093c1210e1f3e25feb688c1cf313621695c3` (`feat(v40-frontend): batch 7 - visual/interaction parity, evidence, and Codex handoff`)
- **Remote `origin/feat/v40-full-react-frontend` SHA**: `90d9093c1210e1f3e25feb688c1cf313621695c3` (0 divergence)
- **Integration `origin/integration/ui-v40-preview` SHA**: `300c4870c159e6f6647a13341bce02532db73735`
- **Production `origin/main` SHA**: `ee930c915c99306738b559f4e18c6fb6dfb64940`
- **Legacy Demo `origin/codex/v40-demo-integrated` SHA**: `2aae5d505090f84f7014566f1d197fecd9be115a`
- **Codex Backend `origin/codex/v40-backend-preparation`**: `NOT_PUBLISHED_YET` (verified via `git ls-remote --heads origin codex/v40-backend-preparation`)
- **Pull Request #214**: Open (`feat/v40-full-react-frontend` -> `integration/ui-v40-preview`, URL: `https://github.com/anhkienk4-max/live-app-main/pull/214`)

## 2. Worktree & WIP Preservation
- `git worktree list` confirmed 6 isolated worktrees preserved untouched:
  - `feat/v40-full-react-frontend` (`90d9093c`)
  - `codex/ui-v40-lane04-shift-swaps` (`300c4870`)
  - `codex/ui-v40-strict-replacement` (`05d4f360`)
  - `feat/v40-p02-profile` (`64418634`)
  - `feat/v40-p04-calendar` (`7cc91761`)
  - detached Go-Live reference (`83bbf6dc`)
- Working tree WIP prior to Batch 8: `M next-env.d.ts` (auto-touched by local Next build; preserved untouched and excluded from selective staging).

## 3. HTML Source & Toolchain Integrity
- **Sole Reference HTML**: `<local-reference>/ADA_OPS_Enterprise_V40.html` (14,443,613 bytes / 28,866 lines)
- **Verified SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **Runtime Toolchain**: Node `v24.23.0`, pnpm `10.26.0`, Playwright `1.61.1` (Chromium headless `149.0.7827.55`).
- **Authorized Preview Target**: Vercel `livestream2/livestream-ops-demo` (`prj_YSrsxfYK7skM17D3KtiXUGeim2kr`, Batch 7 Preview: `https://livestream-ops-demo-82gdxprwi-livestream2.vercel.app`).

## 4. Baseline Risks & Planned Scope
1. **P0-02 Recurring Shifts**: React currently enforces a 60-shift cap and atomic rollback without HTML preview step or `sameShift` duplicate classification (`ADA_OPS_Enterprise_V40.html:5827, 5913-5962`).
2. **P0-03 Contract Engine**: `computeSchemaHash()` hashes metadata arrays rather than full TypeScript contract AST types, and stale PASS values require strict version/hash/SHA invalidation before any `ALIGNED` check.
3. **P0-06 Demo Isolation**: `V40DataSourceProvider` mounts globally in `app/layout.tsx`; requires explicit env/runtime gating so non-demo routes never instantiate demo store or bypass auth.
4. **P0-07 & Data Parity**: Batch 7 visual report showed 10/21 heading differences and 21/21 `mainTextLength` differences across 13 routes; expand to all 31 modules with pixel diff (`sharp`), viewports (`1440/768/390`), `VI/EN`, densities, and `Admin/Leader/Member`.
5. **P0-01 Interaction Coverage**: Baseline `action-registry.json` (`1,890` actions / `4,822` occurrences) is `NOT RUN`; build sharded Playwright + state verification matrix across all roles and negative scenarios without faking PASS.
6. **P1-01/P1-02/P1-03**: Cross-branch conflict audit (PRs #211/#212/#213 & demo), isolated frontend CI workflow, `V40Timeline24h.tsx` ESLint cleanup, Preview deploy & honest Auth Protection check.
