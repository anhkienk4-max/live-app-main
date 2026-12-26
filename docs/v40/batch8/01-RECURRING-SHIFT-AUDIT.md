# Batch 8.1 — P0-02 Recurring Shifts Audit & Parity Fix

## 1. Root Cause Identified vs Reference HTML (`ADA_OPS_Enterprise_V40.html:5827, 5913-5962`)
1. **Artificial 60-shift limit & 400-day loop guard**: React previously clamped `maxOccurrences` to `60` and stopped at `guard < 400` days (`v40DemoDataSource.ts`), silently truncating weekly/monthly schedules and blocking `61..365` occurrences. Reference HTML supports `1..365` (`endType: 'date' | 'count' | 'never'`, date span up to `3660` days).
2. **Monthly day clamping (`Math.min(d, 28)`)**: React previously forced days 29–31 to day 28 instead of HTML's `dt.getUTCDate() === start.getUTCDate()` rule.
3. **Missing intervals, weekdays, streamAccount & studio checks**: Added `interval (1..365)`, multi-weekday `weekdays`, `streamAccountName`, `assistCoverage`, and Studio room availability/overlap verification.
4. **Missing Preview & `sameShift` duplicate classification**: Added `previewRecurringShifts()` (strictly read-only, zero Demo Store mutations) and two-step Preview UI in `V40RecurringShiftModal.tsx` (shared across `/calendar` and `/shifts`), invalidating stale preview whenever inputs change.
5. **Transaction & false success risk**: Distinguishes `committed`, `partial_committed`, `noop_all_skipped`, and `rolled_back` (`rolledBack: true`). Atomic rollback restores `snapshot.shifts`, writes zero audit logs, keeps the modal open with `#repeat-error`, and never shows a success toast.

## 2. Verification Matrix (REC-001 to REC-030)
- Node contract/unit tests verified via `node --import ./tests/typescript-alias-loader.mjs --test tests/v40-frontend/recurring-shifts.test.ts` on SHA `01bfbd7c4309004048d01b6e45b77b87facdf91c`.
- Browser UI + persistence + atomic rollback verified via `playwright test --config=playwright.v40.config.ts tests/v40-frontend/v40-recurring-ui.spec.ts` on SHA `7b4a548941c15b7c45f206559f217aea8f2d7ea2` (with 4 screenshots archived under `docs/v40/evidence/batch8/recurring-shifts/`: `01-recurring-form.png`, `02-recurring-preview-61.png`, `03-recurring-preview-duplicates.png`, `04-recurring-atomic-rollback.png`).

| Case | Scenario | Layer Verified | Status |
| --- | --- | --- | --- |
| REC-001 | Create 1 recurring shift | DemoAdapter + Contract | PASS |
| REC-002 | Create 59 recurring shifts | DemoAdapter | PASS |
| REC-003 | Create 60 recurring shifts | DemoAdapter | PASS |
| REC-004 | Create 61 recurring shifts (exceeds legacy cap 60) | DemoAdapter + `02-recurring-preview-61.png` | PASS |
| REC-005 | Create 364 recurring shifts | DemoAdapter | PASS |
| REC-006 | Create 365 recurring shifts (HTML max) | DemoAdapter + `v40-recurring-ui.spec.ts` | PASS |
| REC-007 | Reject 366 occurrences without silent truncation | DemoAdapter (`VALIDATION_ERROR`) | PASS |
| REC-008 | Reject `repeatUntilDate < template.date` | DemoAdapter (`VALIDATION_ERROR`) | PASS |
| REC-009 | Weekly recurrence with `interval = 2` | DemoAdapter | PASS |
| REC-010 | Weekly recurrence with multiple weekdays `[1,3,5]` | DemoAdapter | PASS |
| REC-011 | Monthly recurrence (`interval = 1`) | DemoAdapter | PASS |
| REC-012 | Leap day `2024-02-29` (`interval = 1` & `interval = 12`) | DemoAdapter | PASS |
| REC-013 | Day 31 across shorter months (skips Feb/Apr/Jun) | DemoAdapter | PASS |
| REC-014 | Overnight shift `23:00 -> 01:00` (`endMinute = 1500`) | DemoAdapter | PASS |
| REC-015 | Single duplicate skipped in partial mode | DemoAdapter + `03-recurring-preview-duplicates.png` | PASS |
| REC-016 | Multiple duplicates skipped | DemoAdapter + `v40-recurring-ui.spec.ts` | PASS |
| REC-017 | All duplicates -> `noop_all_skipped` (`0` created) | DemoAdapter | PASS |
| REC-018 | Mixed valid, duplicate (`sameShift`), invalid (Studio conflict) | DemoAdapter | PASS |
| REC-019 | `previewRecurringShifts` is strictly read-only | DemoAdapter | PASS |
| REC-020 | Cancel preview leaves store unchanged | UI Spec (`v40-recurring-ui.spec.ts`) | PASS |
| REC-021 | Edit form after preview invalidates preview | UI Spec (`v40-recurring-ui.spec.ts`) | PASS |
| REC-022 | Double submit / `idempotencyKey` rejects duplicate commit | DemoAdapter (`DUPLICATE_SUBMISSION`) | PASS |
| REC-023 | Live conflict created between preview & confirm is skipped on commit | DemoAdapter | PASS |
| REC-024 | Atomic rollback restores shifts & writes zero audit logs | DemoAdapter | PASS |
| REC-025 | Rollback does NOT show success toast or close modal | UI Spec (`04-recurring-atomic-rollback.png`) | PASS |
| REC-026 | Member denied (`PERMISSION_DENIED`) & Leader out-of-scope brand denied | DemoAdapter | PASS |
| REC-027 | Persistence across browser reload (`04/07/2027` & `01/07/2027` on `/shifts`) | UI Spec (`v40-recurring-ui.spec.ts`) | PASS |
| REC-028 | Cross-module sync (Dashboard summary + Open Shifts + Calendar) | DemoAdapter | PASS |
| REC-029 | `resetDemo()` clears newly generated recurring shifts | DemoAdapter | PASS |
| REC-030 | `Asia/Ho_Chi_Minh` demo clock & date boundary preserved | DemoAdapter | PASS |
