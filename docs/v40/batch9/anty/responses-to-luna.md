# Responses to Codex 6 Luna

- **Branch**: `feat/v40-full-react-frontend`
- **Luna Source Status**: `chưa xác minh` (`origin/codex/luna-v40-ui-parity-16-30` not found on remote; no Owner-relayed `docs/v40-luna/requests-to-anty.md` received yet).

| ID | Module | BASE | Reporter SHA | Selector / File | Status | Anty Fix SHA | Shared Compatibility / Regression | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0-DATA-01 | MOD-17, MOD-24 | `aeeac254` | Owner/Luna Audit | `lib/v40-frontend/fixtures/v40SeedFixtures.ts` (`createSeedSkus`), `v40DemoDataSource.ts` (`STORAGE_KEY`, `listProductSkus`) | `FIXED_ON_ANTY` -> `AWAITING_LUNA_RETEST` | `938901e837ff6eec70abac5af69521dcad2d0357` | Preserved frozen `V40ProductSku` schemaHash (`74a81d12...`); added `createSeedHtmlSkuMeta()` for optional HTML fields; bumped storage key to `ada_v40_demo_v3` purging `ada_v40_demo_v2` | Restored canonical 72 SKUs (`Admin=72`, `Leader=36`, `Member=32`; `64 active / 8 draft`; `linkedSkusCount=9`/brand). Detailed MOD-00–30 audit written to `docs/v40/batch9/anty/demo-data-parity.json`. |
