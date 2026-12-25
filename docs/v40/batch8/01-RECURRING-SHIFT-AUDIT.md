# Batch 8.1 — P0-02 Recurring Shifts Audit & Parity Fix

## 1. Root Cause Identified vs Reference HTML (`ADA_OPS_Enterprise_V40.html:5827, 5913-5962`)
1. **Artificial 60-shift limit & 400-day loop guard**: React previously clamped `maxOccurrences` to `60` and stopped at `guard < 400` days (`v40DemoDataSource.ts`), silently truncating weekly/monthly schedules and blocking `61..365` occurrences. Reference HTML supports `1..365` (`endType: 'date' | 'count' | 'never'`, date span up to `3660` days).
2. **Monthly day clamping (`Math.min(d, 28)`)**: React previously forced days 29–31 to day 28 instead of HTML's `dt.getUTCDate() === start.getUTCDate()` rule.
3. **Missing intervals, weekdays, streamAccount & studio checks**: Added `interval (1..365)`, multi-weekday `weekdays`, `streamAccountName`, `assistCoverage`, and Studio room availability/overlap verification.
4. **Missing Preview & `sameShift` duplicate classification**: Added `previewRecurringShifts()` (strictly read-only, zero Demo Store mutations) and two-step Preview UI in `V40RecurringShiftModal.tsx` (shared across `/calendar` and `/shifts`), invalidating stale preview whenever inputs change.
5. **Transaction & false success risk**: Distinguishes `committed`, `partial_committed`, `noop_all_skipped`, and `rolled_back` (`rolledBack: true`). Atomic rollback restores `snapshot.shifts`, writes zero audit logs, keeps the modal open with `#repeat-error`, and never shows a success toast.

## 2. Verification Matrix (REC-001 to REC-030)
> Automated Node contract/unit results executed via `node --import ./tests/typescript-alias-loader.mjs --test tests/v40-frontend/recurring-shifts.test.ts`; Browser UI screenshots scheduled on final Stage 8.5 consolidated Next.js build under `docs/v40/evidence/batch8/recurring-shifts/`.

| Case | Scenario | Layer Verified | Status |
| --- | --- | --- | --- |
| REC-001 | Create 1 recurring shift | DemoAdapter + Contract | PASS (Node) |
| REC-002 | Create 59 recurring shifts | DemoAdapter | PASS (Node) |
| REC-003 | Create 60 recurring shifts | DemoAdapter | PASS (Node) |
| REC-004 | Create 61 recurring shifts (exceeds legacy cap 60) | DemoAdapter + UI Spec ready | PASS (Node) |
| REC-005 | Create 364 recurring shifts | DemoAdapter | PASS (Node) |
| REC-006 | Create 365 recurring shifts (HTML max) | DemoAdapter + UI Spec ready | PASS (Node) |
| REC-007 | Reject 366 occurrences without silent truncation | DemoAdapter (`VALIDATION_ERROR`) | PASS (Node) |
| REC-008 | Reject `repeatUntilDate < template.date` | DemoAdapter (`VALIDATION_ERROR`) | PASS (Node) |
| REC-009 | Weekly recurrence with `interval = 2` | DemoAdapter | PASS (Node) |
| REC-010 | Weekly recurrence with multiple weekdays `[1,3,5]` | DemoAdapter | PASS (Node) |
| REC-011 | Monthly recurrence (`interval = 1`) | DemoAdapter | PASS (Node) |
| REC-012 | Leap day `2024-02-29` (`interval = 1` & `interval = 12`) | DemoAdapter | PASS (Node) |
| REC-013 | Day 31 across shorter months (skips Feb/Apr/Jun) | DemoAdapter | PASS (Node) |
| REC-014 | Overnight shift `23:00 -> 01:00` (`endMinute = 1500`) | DemoAdapter | PASS (Node) |
| REC-015 | Single duplicate skipped in partial mode | DemoAdapter + UI Spec ready | PASS (Node) |
| REC-016 | Multiple duplicates skipped | DemoAdapter | PASS (Node) |
| REC-017 | All duplicates -> `noop_all_skipped` (`0` created) | DemoAdapter | PASS (Node) |
| REC-018 | Mixed valid, duplicate (`sameShift`), invalid (Studio conflict) | DemoAdapter | PASS (Node) |
| REC-019 | `previewRecurringShifts` is strictly read-only | DemoAdapter | PASS (Node) |
| REC-020 | Cancel preview leaves store unchanged | UI Spec (`v40-recurring-ui.spec.ts`) | PENDING_UI_RUN |
| REC-021 | Edit form after preview invalidates preview | UI Spec (`v40-recurring-ui.spec.ts`) | PENDING_UI_RUN |
| REC-022 | Double submit / `idempotencyKey` rejects duplicate commit | DemoAdapter (`DUPLICATE_SUBMISSION`) | PASS (Node) |
| REC-023 | Live conflict created between preview & confirm is skipped on commit | DemoAdapter | PASS (Node) |
| REC-024 | Atomic rollback restores shifts & writes zero audit logs | DemoAdapter | PASS (Node) |
| REC-025 | Rollback does NOT show success toast or close modal | UI Spec (`v40-recurring-ui.spec.ts`) | PENDING_UI_RUN |
| REC-026 | Member denied (`PERMISSION_DENIED`) & Leader out-of-scope brand denied | DemoAdapter | PASS (Node) |
| REC-027 | Persistence across browser reload | UI Spec (`v40-recurring-ui.spec.ts`) | PENDING_UI_RUN |
| REC-028 | Cross-module sync (Dashboard summary + Open Shifts + Calendar) | DemoAdapter | PASS (Node) |
| REC-029 | `resetDemo()` clears newly generated recurring shifts | DemoAdapter | PASS (Node) |
| REC-030 | `Asia/Ho_Chi_Minh` demo clock & date boundary preserved | DemoAdapter | PASS (Node) |
