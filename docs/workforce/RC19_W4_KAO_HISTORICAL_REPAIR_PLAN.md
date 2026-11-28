# RC19 W4 — KAO ISSUE #184 HISTORICAL REPAIR READINESS PACKAGE

**Document ID:** `docs/workforce/RC19_W4_KAO_HISTORICAL_REPAIR_PLAN.md`  
**Classification:** Operational Repair Specification (Pre-Execution Review)  
**Status:** READY FOR OWNER AUTHORIZATION (Production HOLD Active)  
**Related Tickets:** Master Issue #80 (Phase 07), Issue #184, Issue #173  

---

## 1. Executive Summary

This package provides the reviewed, non-destructive repair specification for the historical schedule import corruption identified in **Issue #184**.

On 2026-11-12, schedule import batch `f66388d8-6473-434f-ac4b-da7bf2594b29` confirmed row `KAO-20261101-1000-1800` into `public.shifts` with shift ID `6eee2fd7-83cf-4541-b1dc-3b575edd573e`. Due to a legacy date parser defect, the date `11/1/2026` (Sunday, 1 November 2026) was incorrectly parsed as `2026-01-11` (11 January 2026), and child staffing segments were dropped (`shift_staffing_segments` count = 0).

**Strict Policy Compliance:**
- **No Production execution:** This plan is a review specification. It must NOT be executed against Production without explicit Owner sign-off.
- **No blind re-import:** The original Google Sheets file must NOT be blindly re-imported into live environments.
- **Transactional safety:** Any execution must be performed inside a single atomic database transaction with explicit pre-flight assertions and rollback scripts.

---

## 2. Exact Expected Parent & Segment Structure

### 2.1 Target Shift Identity
- **Shift ID:** `6eee2fd7-83cf-4541-b1dc-3b575edd573e`
- **Import Batch ID:** `f66388d8-6473-434f-ac4b-da7bf2594b29`
- **External Shift ID:** `KAO-20261101-1000-1800`
- **Brand:** KAO
- **Platform:** Shopee Live
- **Timezone:** `Asia/Ho_Chi_Minh` (+07:00)

### 2.2 Parent Shift Boundary & Capacities
- **Business Date:** `2026-11-01` (Corrected from `2026-01-11`)
- **Start Time:** `10:00:00`
- **End Time:** `18:00:00`
- **Start At (UTC):** `2026-11-01 03:00:00+00`
- **End At (UTC):** `2026-11-01 11:00:00+00`
- **Required Host Count:** `2` (Peak concurrent requirement from K02)
- **Required Support Count:** `1` (Peak concurrent requirement)
- **Required Technical Count:** `0` (Source `KT0` across all slots)

### 2.3 Required Child Staffing Segments (`public.shift_staffing_segments`)
Exactly three child segments must be linked to shift `6eee2fd7-83cf-4541-b1dc-3b575edd573e`:

| Slot | Segment Index | Time Window (ICT) | Time Window (UTC) | H | S | T | Planned Hosts | Planned Supports | Required Staff-Hours |
|---|---|---|---|---|---|---|---|---|---|
| K01 | 1 | 10:00–11:00 | `2026-11-01 03:00:00+00` – `2026-11-01 04:00:00+00` | 1 | 1 | 0 | `["Thảo"]` | `["Trợ A"]` | 1h H / 1h S |
| K02 | 2 | 11:00–16:00 | `2026-11-01 04:00:00+00` – `2026-11-01 09:00:00+00` | 2 | 1 | 0 | `["Thảo", "Khánh Ly"]` | `["Trợ B"]` | 10h H / 5h S |
| K03 | 3 | 16:00–18:00 | `2026-11-01 09:00:00+00` – `2026-11-01 11:00:00+00` | 1 | 1 | 0 | `["Thảo"]` | `["Trợ A"]` | 2h H / 2h S |

**Authoritative Staffing Requirements:**
- Total Host Requirement: **13 staff-hours** (1h + 10h + 2h)
- Total Support Requirement: **8 staff-hours** (1h + 5h + 2h)
- Total Technical Requirement: **0 staff-hours**
*(Note: These represent required staffing coverage, not automatically approved payable payroll hours).*

---

## 3. Existing Data Inspection Requirements

Prior to executing any repair, a read-only audit must run the following checks:

```sql
-- 1. Inspect existing parent shift
SELECT id, brand_id, platform_id, date, start_time, end_time, start_at, end_at,
       version, required_host_count, required_support_count, required_technical_count,
       status, deleted_at, archived_at
FROM public.shifts
WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 2. Inspect existing child segments (expected: 0)
SELECT count(*) AS existing_segments
FROM public.shift_staffing_segments
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 3. Check for any collision on target date 2026-11-01
SELECT id, title, date, start_time, end_time, brand_id, platform_id
FROM public.shifts
WHERE brand_id = (SELECT brand_id FROM public.shifts WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e')
  AND date = '2026-11-01';

-- 4. Inspect any existing registrations or assignments linked to shift
SELECT id, user_id, operational_role, status, staffing_segment_id
FROM public.shift_registrations
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 5. Inspect attendance or photo journals
SELECT count(*) AS actual_segments_count
FROM public.workforce_actual_segments
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

SELECT count(*) AS photo_evidence_count
FROM public.self_attendance_photo_evidence
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';
```

---

## 4. Duplicate & Historical Safeguards

1. **Anti-Collision Guard:** Verify no duplicate shift exists on `2026-11-01` for the same Brand/Platform/Window before updating date.
2. **Registration Stability:** Any existing registrations linked to `6eee2fd7-83cf-4541-b1dc-3b575edd573e` must be preserved. Their IDs and roles must not be altered.
3. **Attendance & Evidence Immutability:** Existing actual segments, check-in photos, and audit logs must remain bit-for-bit unchanged.
4. **Planned Names Isolation:** Planned host/support names (`Thảo`, `Khánh Ly`) in segments remain display-only metadata; they MUST NOT be converted to automatic registrations or payroll claims.

---

## 5. Proposed Correction Script (Idempotent & Transactional)

```sql
BEGIN;

-- Safety Pre-Flight: Assert shift exists with January date
DO $$
DECLARE
  v_count INTEGER;
  v_conflict INTEGER;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.shifts
  WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e'
    AND date = '2026-01-11';

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT_FAILED: Shift 6eee2fd7-83cf-4541-b1dc-3b575edd573e does not have expected date 2026-01-11';
  END IF;

  SELECT count(*) INTO v_conflict
  FROM public.shifts
  WHERE brand_id = (SELECT brand_id FROM public.shifts WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e')
    AND date = '2026-11-01'
    AND start_time = '10:00:00'
    AND id <> '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

  IF v_conflict > 0 THEN
    RAISE EXCEPTION 'COLLISION_DETECTED: Another shift already exists on 2026-11-01 10:00';
  END IF;
END $$;

-- 1. Update parent shift date, timestamps, and capacities
UPDATE public.shifts
SET
  date = '2026-11-01',
  start_at = '2026-11-01 03:00:00+00',
  end_at = '2026-11-01 11:00:00+00',
  required_host_count = 2,
  required_support_count = 1,
  required_technical_count = 0,
  version = version + 1,
  updated_at = NOW()
WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 2. Insert missing child segments (if not already present)
INSERT INTO public.shift_staffing_segments (
  id, shift_id, segment_index, start_at, end_at,
  required_host_count, required_support_count, required_technical_count,
  planned_host_names, planned_support_names, planned_technical_names,
  created_at, updated_at
)
VALUES
  (
    gen_random_uuid(), '6eee2fd7-83cf-4541-b1dc-3b575edd573e', 1,
    '2026-11-01 03:00:00+00', '2026-11-01 04:00:00+00',
    1, 1, 0,
    ARRAY['Thảo'], ARRAY['Trợ A'], ARRAY[]::text[],
    NOW(), NOW()
  ),
  (
    gen_random_uuid(), '6eee2fd7-83cf-4541-b1dc-3b575edd573e', 2,
    '2026-11-01 04:00:00+00', '2026-11-01 09:00:00+00',
    2, 1, 0,
    ARRAY['Thảo', 'Khánh Ly'], ARRAY['Trợ B'], ARRAY[]::text[],
    NOW(), NOW()
  ),
  (
    gen_random_uuid(), '6eee2fd7-83cf-4541-b1dc-3b575edd573e', 3,
    '2026-11-01 09:00:00+00', '2026-11-01 11:00:00+00',
    1, 1, 0,
    ARRAY['Thảo'], ARRAY['Trợ A'], ARRAY[]::text[],
    NOW(), NOW()
  )
ON CONFLICT (shift_id, segment_index) DO NOTHING;

-- 3. Update schedule import batch row source_row metadata
UPDATE public.schedule_import_batch_rows
SET
  source_row = jsonb_set(source_row, '{date}', '"2026-11-01"'),
  updated_at = NOW()
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 4. Record audit entry
INSERT INTO public.audit_logs (
  id, entity_name, entity_id, action, old_data, new_data, performed_by, created_at
)
VALUES (
  gen_random_uuid(),
  'shifts',
  '6eee2fd7-83cf-4541-b1dc-3b575edd573e',
  'REPAIR_ISSUE_184',
  jsonb_build_object('date', '2026-01-11', 'segments', 0, 'required_technical_count', 1),
  jsonb_build_object('date', '2026-11-01', 'segments', 3, 'required_technical_count', 0),
  'OWNER_AUTHORIZED_REPAIR',
  NOW()
);

COMMIT;
```

---

## 6. Rollback Script

```sql
BEGIN;

-- 1. Remove inserted segments
DELETE FROM public.shift_staffing_segments
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 2. Restore previous January date and counts
UPDATE public.shifts
SET
  date = '2026-01-11',
  start_at = '2026-01-11 03:00:00+00',
  end_at = '2026-01-11 11:00:00+00',
  required_host_count = 1,
  required_support_count = 1,
  required_technical_count = 1,
  version = version + 1,
  updated_at = NOW()
WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 3. Revert import batch row source_row metadata
UPDATE public.schedule_import_batch_rows
SET
  source_row = jsonb_set(source_row, '{date}', '"2026-01-11"'),
  updated_at = NOW()
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

COMMIT;
```

---

## 7. Post-Repair Verification Checklist

1. **Database Readback:**
   - Query `public.shifts` by ID: `date` = `'2026-11-01'`, `start_at` = `'2026-11-01 03:00:00+00'`, `end_at` = `'2026-11-01 11:00:00+00'`, `required_host_count` = 2, `required_technical_count` = 0.
   - Query `public.shift_staffing_segments`: exactly 3 rows returned with indices 1, 2, 3.
2. **Calendar Visibility:**
   - Navigating to `/calendar?tab=calendar&calendar_date=2026-11-01` displays the KAO shift on 1 November 2026 as exactly one parent shift.
   - Navigating to `/calendar?tab=calendar&calendar_date=2026-01-11` shows no corrupt orphan shift.
3. **Shift Detail Modal:**
   - Clicking the shift opens `ShiftDetailModal`.
   - Section `data-testid="shift-detail-segments-section"` is visible with all 3 segment rows:
     - `detail-segment-row-1`: K01 10:00–11:00 (H: 1, S: 1, T: 0)
     - `detail-segment-row-2`: K02 11:00–16:00 (H: 2, S: 1, T: 0)
     - `detail-segment-row-3`: K03 16:00–18:00 (H: 1, S: 1, T: 0)
4. **Attendance & Registration Integrity:**
   - Registrations, payroll records, and photo links remain intact.

---

## 8. Owner Authorization Request

This repair specification is complete, reviewed, and staged. It will NOT be executed until formal Owner authorization is granted.
