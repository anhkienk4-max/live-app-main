# RC19 W4 — KAO ISSUE #184 HISTORICAL REPAIR READINESS PACKAGE

**Document ID:** `docs/workforce/RC19_W4_KAO_HISTORICAL_REPAIR_PLAN.md`  
**Classification:** Operational Repair Specification (Pre-Execution Review)  
**Status:** READY FOR OWNER AUTHORIZATION (Production HOLD Active)  
**Related Tickets:** Master Issue #80 (Phase 07), Issue #184, Issue #173  
**Target Shift ID:** `6eee2fd7-83cf-4541-b1dc-3b575edd573e`  
**Target Batch ID:** `f66388d8-6473-434f-ac4b-da7bf2594b29`  
**Target External Shift ID:** `KAO-20261101-1000-1800`  
**Authoritative Correlation ID:** `rc19-w4-repair-issue184-kao`  

---

## 1. Executive Summary & Root Cause Analysis

On 2026-11-12, schedule import batch `f66388d8-6473-434f-ac4b-da7bf2594b29` confirmed historical schedule row `KAO-20261101-1000-1800` into `public.shifts` with shift ID `6eee2fd7-83cf-4541-b1dc-3b575edd573e`.

### Root Cause
1. **Date Parsing Ambiguity:** A legacy date parser misinterpreted the date string `11/1/2026` (Sunday, 01 November 2026) as month-first `2026-01-11` (11 January 2026), shifting parent `start_at` and `end_at` by approximately 10 months.
2. **Dropped Child Staffing Segments:** During the historical import confirmation, child staffing segments were dropped, leaving parent shift `6eee2fd7-83cf-4541-b1dc-3b575edd573e` with 0 child segments in `public.shift_staffing_segments`.
3. **Staffing Capacity Distortion:** The parent shift was stored with default capacities (`required_host_count: 1`, `required_support_count: 1`, `required_technical_count: 1`) instead of the peak concurrent demand required by the staffing slots (`Host: 2`, `Support: 1`, `Technical: 0`).

### Production Safety & Non-Negotiable Boundaries
- **Strict Production HOLD:** This repair plan is an operational review specification. It MUST NOT be executed against Production or Staging without explicit, documented Owner sign-off.
- **No Blind Re-Import:** The original Excel or Google Sheets workbook must NOT be blindly re-imported into live environments.
- **Provenance Preservation:** Original raw import source rows (`public.schedule_import_batch_rows.source_row`) MUST NOT be overwritten or mutated. Historical provenance remains immutable.
- **No Invented Planned Staff Names:** Staff names in historical workbooks were display notes, not verified registered user identities. Child segments must not synthesize artificial business user names.
- **Atomicity & Idempotency:** The repair must run in a single atomic database transaction, lock the exact target identity, verify preconditions, assert post-repair invariants before commit, and remain safe for repeated runs.
- **Surgical Rollback:** Rollback must restore authoritative before-state values (captured dynamically in `before_data`), affect ONLY the records introduced by the repair, and enforce strict concurrency guards.

---

## 2. Authoritative Target Shift & Segment Architecture

### 2.1 Target Shift Identity
- **Shift ID:** `6eee2fd7-83cf-4541-b1dc-3b575edd573e`
- **Import Batch ID:** `f66388d8-6473-434f-ac4b-da7bf2594b29`
- **External Shift ID:** `KAO-20261101-1000-1800`
- **Brand:** KAO
- **Platform:** Shopee Live
- **Timezone:** `Asia/Ho_Chi_Minh` (+07:00)

### 2.2 Corrected Parent Shift Boundaries & Capacities
- **Business Date:** `2026-11-01` (Sunday, corrected from `2026-01-11`)
- **Start Time (Wall Clock):** `10:00:00`
- **End Time (Wall Clock):** `18:00:00`
- **Start At (UTC timestamptz):** `2026-11-01 03:00:00+00`
- **End At (UTC timestamptz):** `2026-11-01 11:00:00+00`
- **End Date:** `2026-11-01`
- **Crosses Midnight:** `false`
- **Duration Minutes:** `480`
- **Required Host Count:** `2` (Peak concurrent requirement from K02 slot)
- **Required Support Count:** `1` (Peak concurrent requirement across all slots)
- **Required Technical Count:** `0` (Source `KT0` across all slots; 0 technical staff required)

### 2.3 Required Child Staffing Segments (`public.shift_staffing_segments`)
Exactly three child staffing segments must be linked to shift `6eee2fd7-83cf-4541-b1dc-3b575edd573e`:

| Slot | Segment Index | Time Window (ICT) | Time Window (UTC) | H | S | T | Staff-Hours Coverage |
|---|---|---|---|---|---|---|---|
| K01 | 1 | 10:00–11:00 | `2026-11-01 03:00:00+00` – `2026-11-01 04:00:00+00` | 1 | 1 | 0 | 1h Host / 1h Support |
| K02 | 2 | 11:00–16:00 | `2026-11-01 04:00:00+00` – `2026-11-01 09:00:00+00` | 2 | 1 | 0 | 10h Host / 5h Support |
| K03 | 3 | 16:00–18:00 | `2026-11-01 09:00:00+00` – `2026-11-01 11:00:00+00` | 1 | 1 | 0 | 2h Host / 2h Support |

**Authoritative Staffing Requirements (Coverage Metric):**
- Total Host Coverage: **13 staff-hours** (`1h*1 + 5h*2 + 2h*1`)
- Total Support Coverage: **8 staff-hours** (`1h*1 + 5h*1 + 2h*1`)
- Total Technical Coverage: **0 staff-hours**
*(Note: These metrics represent required operational staffing coverage, not automatically approved payable payroll hours).*

---

## 3. Read-Only Pre-Flight Audit Queries

Prior to executing any mutation or transaction, run the following read-only audit:

```sql
-- 1. Inspect existing parent shift and lock state
SELECT id, brand_id, platform_id, date, start_time, end_time, start_at, end_at,
       end_date, crosses_midnight, duration_minutes,
       version, required_host_count, required_support_count, required_technical_count,
       import_batch_id, status, deleted_at, archived_at, created_at, updated_at
FROM public.shifts
WHERE id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 2. Inspect existing child staffing segments (expected: 0 prior to repair)
SELECT id, shift_id, segment_index, start_at, end_at,
       required_host_count, required_support_count, required_technical_count,
       created_by, created_at, updated_at
FROM public.shift_staffing_segments
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e'
ORDER BY segment_index;

-- 3. Collision check: verify no conflicting active shift on 2026-11-01 10:00 ICT for KAO
SELECT s.id, s.title, s.date, s.start_time, s.end_time, s.brand_id, s.platform_id, s.status
FROM public.shifts s
JOIN public.brands b ON b.id = s.brand_id
WHERE (b.code = 'KAO' OR b.name = 'KAO')
  AND s.date = '2026-11-01'
  AND s.deleted_at IS NULL
  AND s.id <> '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 4. Inspect existing shift registrations (verify no incompatible active technical registrations)
SELECT id, shift_id, user_id, operational_role, status, staffing_segment_id, created_at
FROM public.shift_registrations
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 5. Inspect attendance, photo evidence, and payroll dependencies
SELECT count(*) AS actual_segments_count
FROM public.workforce_actual_segments
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

SELECT count(*) AS photo_evidence_count
FROM public.self_attendance_photo_evidence
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

SELECT count(*) AS payroll_lines_count
FROM public.workforce_payroll_lines wpl
JOIN public.workforce_actual_segments was ON was.id = wpl.segment_id
WHERE was.shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';

-- 6. Inspect original import batch row provenance (MUST NOT be altered)
SELECT id, batch_id, row_number, outcome, shift_id, source_row, failure_code, created_at
FROM public.schedule_import_batch_rows
WHERE shift_id = '6eee2fd7-83cf-4541-b1dc-3b575edd573e';
```

---

## 4. Idempotent & Transactional Repair Script

This script:
1. Revalidates and locks the target shift row (`FOR UPDATE`).
2. Checks for prior execution (clean idempotent return if already repaired).
3. Evaluates safety preconditions: halts if unexpected date, collisions, active attendance/payroll records, or incompatible registrations exist.
4. Dynamically captures authoritative before-state into `v_before_data`.
5. Updates parent shift parameters without destroying non-corrupted fields.
6. Creates exactly 3 child segments with explicit index, time boundaries, and capacities (without synthetic planned names).
7. Preserves original import batch row provenance intact.
8. Writes a structured, schema-compliant audit log entry to `public.audit_logs`.
9. Asserts all post-repair invariants inside the transaction before commit.

```sql
DO $repair$
DECLARE
  v_target_shift_id CONSTANT text := '6eee2fd7-83cf-4541-b1dc-3b575edd573e';
  v_target_batch_id CONSTANT text := 'f66388d8-6473-434f-ac4b-da7bf2594b29';
  v_correlation_id  CONSTANT text := 'rc19-w4-repair-issue184-kao';
  
  v_shift           public.shifts%ROWTYPE;
  v_after_shift     public.shifts%ROWTYPE;
  v_before_data     jsonb;
  v_previous_version integer;
  
  v_collision_count integer;
  v_existing_segments integer;
  v_seg1_id         text;
  v_seg2_id         text;
  v_seg3_id         text;
  v_created_by      text;
  
  -- Invariant assertion variables
  v_assert_segment_count integer;
  v_host_hours          numeric;
  v_support_hours       numeric;
  v_technical_hours     numeric;
BEGIN
  -- 1. Lock and revalidate exact target identity
  SELECT * INTO v_shift
  FROM public.shifts
  WHERE id = v_target_shift_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Target shift % does not exist', v_target_shift_id;
  END IF;

  IF v_shift.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Target shift % is soft-deleted (deleted_at=%)', v_target_shift_id, v_shift.deleted_at;
  END IF;

  IF v_shift.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Target shift % is archived (archived_at=%)', v_target_shift_id, v_shift.archived_at;
  END IF;

  -- 2. Idempotency Check: if shift is already repaired, exit safely
  SELECT count(*) INTO v_existing_segments
  FROM public.shift_staffing_segments
  WHERE shift_id = v_target_shift_id;

  IF v_shift.date = '2026-11-01'::date
     AND v_shift.start_at = '2026-11-01 03:00:00+00'::timestamptz
     AND v_shift.end_at = '2026-11-01 11:00:00+00'::timestamptz
     AND v_shift.required_host_count = 2
     AND v_shift.required_support_count = 1
     AND v_shift.required_technical_count = 0
     AND v_existing_segments = 3 THEN
    RAISE NOTICE 'REPAIR_ALREADY_APPLIED: Shift % is already repaired to 2026-11-01 with 3 segments.', v_target_shift_id;
    RETURN;
  END IF;

  -- 3. Safety Preconditions: must match un-repaired state
  IF v_shift.date <> '2026-01-11'::date THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Shift date is % (expected un-repaired 2026-01-11)', v_shift.date;
  END IF;

  IF v_existing_segments > 0 THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Shift % has % unexpected existing segments', v_target_shift_id, v_existing_segments;
  END IF;

  -- Verify no collision on target date 2026-11-01 for KAO
  SELECT count(*) INTO v_collision_count
  FROM public.shifts
  WHERE brand_id = v_shift.brand_id
    AND date = '2026-11-01'
    AND start_time = '10:00:00'
    AND id <> v_target_shift_id
    AND deleted_at IS NULL;

  IF v_collision_count > 0 THEN
    RAISE EXCEPTION 'COLLISION_DETECTED: Active shift already exists for brand on 2026-11-01 10:00 (count=%)', v_collision_count;
  END IF;

  -- Verify no active attendance, photo evidence, or payroll records
  IF EXISTS (SELECT 1 FROM public.workforce_actual_segments WHERE shift_id = v_target_shift_id) THEN
    RAISE EXCEPTION 'DEPENDENCY_BLOCKED: Shift % has actual attendance records. Cannot mutate safely.', v_target_shift_id;
  END IF;

  IF EXISTS (SELECT 1 FROM public.self_attendance_photo_evidence WHERE shift_id = v_target_shift_id) THEN
    RAISE EXCEPTION 'DEPENDENCY_BLOCKED: Shift % has photo evidence records. Cannot mutate safely.', v_target_shift_id;
  END IF;

  -- Verify no active technical registrations that would violate capacity 0
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations
    WHERE shift_id = v_target_shift_id
      AND operational_role = 'technical'
      AND status IN ('pending', 'approved', 'manually_assigned')
  ) THEN
    RAISE EXCEPTION 'DEPENDENCY_BLOCKED: Shift % has active technical registrations conflicting with technical capacity 0', v_target_shift_id;
  END IF;

  -- 4. Capture authoritative before-state
  v_before_data := to_jsonb(v_shift);
  v_previous_version := v_shift.version;

  -- Resolve valid creator business user for audit and FK constraints
  SELECT coalesce(
    (SELECT created_by FROM public.schedule_import_batches WHERE id = v_shift.import_batch_id),
    (SELECT id FROM public.business_users WHERE role = 'admin' LIMIT 1)
  ) INTO v_created_by;

  IF v_created_by IS NULL THEN
    RAISE EXCEPTION 'REPAIR_PRECONDITION_FAILED: Unable to resolve business_user for segment created_by';
  END IF;

  -- 5. Mutate parent shift boundaries and capacities
  UPDATE public.shifts
  SET
    date = '2026-11-01',
    start_at = '2026-11-01 03:00:00+00'::timestamptz,
    end_at = '2026-11-01 11:00:00+00'::timestamptz,
    end_date = '2026-11-01'::date,
    crosses_midnight = false,
    duration_minutes = 480,
    required_host_count = 2,
    required_support_count = 1,
    required_technical_count = 0,
    version = version + 1,
    updated_at = statement_timestamp()
  WHERE id = v_target_shift_id
  RETURNING * INTO v_after_shift;

  -- 6. Insert exactly 3 child segments (DO NOT invent planned staff names)
  v_seg1_id := gen_random_uuid()::text;
  v_seg2_id := gen_random_uuid()::text;
  v_seg3_id := gen_random_uuid()::text;

  INSERT INTO public.shift_staffing_segments (
    id, shift_id, segment_index, start_at, end_at,
    required_host_count, required_support_count, required_technical_count,
    planned_host_names, planned_support_names, planned_technical_names,
    created_by, created_at, updated_at
  ) VALUES
    (
      v_seg1_id, v_target_shift_id, 1,
      '2026-11-01 03:00:00+00'::timestamptz, '2026-11-01 04:00:00+00'::timestamptz,
      1, 1, 0,
      '{}', '{}', '{}',
      v_created_by, statement_timestamp(), statement_timestamp()
    ),
    (
      v_seg2_id, v_target_shift_id, 2,
      '2026-11-01 04:00:00+00'::timestamptz, '2026-11-01 09:00:00+00'::timestamptz,
      2, 1, 0,
      '{}', '{}', '{}',
      v_created_by, statement_timestamp(), statement_timestamp()
    ),
    (
      v_seg3_id, v_target_shift_id, 3,
      '2026-11-01 09:00:00+00'::timestamptz, '2026-11-01 11:00:00+00'::timestamptz,
      1, 1, 0,
      '{}', '{}', '{}',
      v_created_by, statement_timestamp(), statement_timestamp()
    );

  -- 7. Record structured audit trail in public.audit_logs
  -- (Preserve original schedule_import_batch_rows.source_row untouched!)
  INSERT INTO public.audit_logs (
    id, created_at, actor_business_user_id, module, action,
    entity_type, entity_id, entity_name, before_data, after_data,
    changed_fields, reason, source, status, correlation_id, metadata
  ) VALUES (
    gen_random_uuid()::text,
    statement_timestamp(),
    v_created_by,
    'shifts',
    'repair_issue_184',
    'shift',
    v_target_shift_id,
    coalesce(v_shift.title, 'KAO-20261101-1000-1800'),
    v_before_data,
    to_jsonb(v_after_shift),
    ARRAY['date', 'start_at', 'end_at', 'end_date', 'required_host_count', 'required_technical_count', 'version', 'updated_at'],
    'RC19 W4 Phase 07: Authorized repair for historical KAO date corruption (Issue #184)',
    'system',
    'success',
    v_correlation_id,
    jsonb_build_object(
      'repair_code', 'RC19_W4_KAO_ISSUE_184',
      'batch_id', v_target_batch_id,
      'source_provenance_preserved', true,
      'created_segment_ids', jsonb_build_array(v_seg1_id, v_seg2_id, v_seg3_id),
      'previous_version', v_previous_version,
      'target_version', v_after_shift.version
    )
  );

  -- 8. Assert Post-Repair Invariants Inside Transaction
  IF v_after_shift.date <> '2026-11-01'::date
     OR v_after_shift.start_at <> '2026-11-01 03:00:00+00'::timestamptz
     OR v_after_shift.end_at <> '2026-11-01 11:00:00+00'::timestamptz
     OR v_after_shift.end_date <> '2026-11-01'::date
     OR v_after_shift.required_host_count <> 2
     OR v_after_shift.required_support_count <> 1
     OR v_after_shift.required_technical_count <> 0 THEN
    RAISE EXCEPTION 'POST_REPAIR_INVARIANT_FAILED: Parent shift columns not matching expected values';
  END IF;

  SELECT count(*) INTO v_assert_segment_count
  FROM public.shift_staffing_segments
  WHERE shift_id = v_target_shift_id;

  IF v_assert_segment_count <> 3 THEN
    RAISE EXCEPTION 'POST_REPAIR_INVARIANT_FAILED: Expected 3 child segments, found %', v_assert_segment_count;
  END IF;

  SELECT
    sum(extract(epoch from (end_at - start_at))/3600.0 * required_host_count),
    sum(extract(epoch from (end_at - start_at))/3600.0 * required_support_count),
    sum(extract(epoch from (end_at - start_at))/3600.0 * required_technical_count)
  INTO v_host_hours, v_support_hours, v_technical_hours
  FROM public.shift_staffing_segments
  WHERE shift_id = v_target_shift_id;

  IF v_host_hours <> 13 OR v_support_hours <> 8 OR v_technical_hours <> 0 THEN
    RAISE EXCEPTION 'POST_REPAIR_INVARIANT_FAILED: Staff-hours mismatch (H=%, S=%, T=%)',
      v_host_hours, v_support_hours, v_technical_hours;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.shift_staffing_segments
    WHERE shift_id = v_target_shift_id
      AND (start_at < v_after_shift.start_at OR end_at > v_after_shift.end_at)
  ) THEN
    RAISE EXCEPTION 'POST_REPAIR_INVARIANT_FAILED: Child segments extend outside parent shift boundary';
  END IF;

  RAISE NOTICE 'REPAIR_SUCCESS: Shift % successfully repaired to 2026-11-01 with 3 segments (H=13h, S=8h, T=0h).', v_target_shift_id;
END;
$repair$;
```

---

## 5. Surgical Rollback Script with Concurrency Safeguards

### Principles of This Rollback:
- **Never delete all segments:** Deletes ONLY the specific segment IDs introduced by the repair (`v_created_segment_ids`).
- **Never restore guessed values:** Restores the exact, authoritative before-values recorded dynamically in `audit_logs.before_data`.
- **Concurrency Guards:** 
  1. Verifies no registrations have been attached to the repaired segments since execution.
  2. Verifies no attendance or payroll records have been linked to the shift.
  3. Verifies shift version matches the post-repair version (rejects stale rollbacks if concurrent edits occurred).
- **Audit Logging:** Appends a `rollback_repair_issue_184` audit event.

```sql
DO $rollback$
DECLARE
  v_target_shift_id CONSTANT text := '6eee2fd7-83cf-4541-b1dc-3b575edd573e';
  v_correlation_id  CONSTANT text := 'rc19-w4-repair-issue184-kao';
  
  v_shift           public.shifts%ROWTYPE;
  v_audit           public.audit_logs%ROWTYPE;
  v_created_segment_ids text[];
  v_restored_shift  public.shifts%ROWTYPE;
BEGIN
  -- 1. Lock shift for update
  SELECT * INTO v_shift
  FROM public.shifts
  WHERE id = v_target_shift_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROLLBACK_FAILED: Target shift % not found', v_target_shift_id;
  END IF;

  -- 2. Find authoritative repair audit log
  SELECT * INTO v_audit
  FROM public.audit_logs
  WHERE correlation_id = v_correlation_id
    AND entity_id = v_target_shift_id
    AND action = 'repair_issue_184'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROLLBACK_FAILED: No repair audit log found with correlation_id %', v_correlation_id;
  END IF;

  -- Extract exact segment IDs created by the repair
  SELECT array_agg(value#>>'{}') INTO v_created_segment_ids
  FROM jsonb_array_elements(v_audit.metadata->'created_segment_ids');

  -- 3. Concurrency Guard 1: verify no registrations linked to repaired segments
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations
    WHERE staffing_segment_id = ANY(v_created_segment_ids)
  ) THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: Registrations have been attached to repaired segments. Manual review required.';
  END IF;

  -- 4. Concurrency Guard 2: verify no attendance records linked to shift
  IF EXISTS (SELECT 1 FROM public.workforce_actual_segments WHERE shift_id = v_target_shift_id) THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: Attendance records exist for shift. Rollback aborted.';
  END IF;

  -- 5. Concurrency Guard 3: verify shift version matches post-repair target version
  IF v_shift.version <> (v_audit.metadata->>'target_version')::integer THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: Shift version % has changed since repair target version %',
      v_shift.version, (v_audit.metadata->>'target_version');
  END IF;

  -- 6. Delete ONLY the segments introduced by this repair
  DELETE FROM public.shift_staffing_segments
  WHERE id = ANY(v_created_segment_ids)
    AND shift_id = v_target_shift_id;

  -- 7. Restore exact authoritative before-state from audit log
  UPDATE public.shifts
  SET
    date = (v_audit.before_data->>'date')::date,
    start_at = (v_audit.before_data->>'start_at')::timestamptz,
    end_at = (v_audit.before_data->>'end_at')::timestamptz,
    end_date = (v_audit.before_data->>'end_date')::date,
    crosses_midnight = (v_audit.before_data->>'crosses_midnight')::boolean,
    duration_minutes = (v_audit.before_data->>'duration_minutes')::smallint,
    required_host_count = (v_audit.before_data->>'required_host_count')::smallint,
    required_support_count = (v_audit.before_data->>'required_support_count')::smallint,
    required_technical_count = (v_audit.before_data->>'required_technical_count')::smallint,
    version = version + 1,
    updated_at = statement_timestamp()
  WHERE id = v_target_shift_id
  RETURNING * INTO v_restored_shift;

  -- 8. Record rollback audit entry
  INSERT INTO public.audit_logs (
    id, created_at, actor_business_user_id, module, action,
    entity_type, entity_id, entity_name, before_data, after_data,
    changed_fields, reason, source, status, correlation_id, metadata
  ) VALUES (
    gen_random_uuid()::text,
    statement_timestamp(),
    v_audit.actor_business_user_id,
    'shifts',
    'rollback_repair_issue_184',
    'shift',
    v_target_shift_id,
    v_audit.entity_name,
    to_jsonb(v_shift),
    v_audit.before_data,
    v_audit.changed_fields,
    'RC19 W4 Phase 07: Surgical rollback of repair_issue_184 to authoritative previous state',
    'system',
    'success',
    v_correlation_id || '-rollback',
    jsonb_build_object(
      'original_correlation_id', v_correlation_id,
      'deleted_segment_ids', v_audit.metadata->'created_segment_ids',
      'restored_version', v_restored_shift.version,
      'restored_to_date', v_restored_shift.date
    )
  );

  RAISE NOTICE 'ROLLBACK_SUCCESS: Shift % restored to % (version=%). Segments removed: %',
    v_target_shift_id, v_restored_shift.date, v_restored_shift.version, v_created_segment_ids;
END;
$rollback$;
```

---

## 6. Post-Repair Verification Checklist

1. **Database Readback:**
   - Query `public.shifts` by ID: `date = '2026-11-01'`, `start_at = '2026-11-01 03:00:00+00'`, `end_at = '2026-11-01 11:00:00+00'`, `required_host_count = 2`, `required_support_count = 1`, `required_technical_count = 0`.
   - Query `public.shift_staffing_segments`: exactly 3 rows returned with indices 1, 2, 3.
2. **Calendar Visibility:**
   - Navigating to `/calendar?tab=calendar&calendar_date=2026-11-01` renders the KAO shift on 1 November 2026 as exactly one parent shift.
   - Navigating to `/calendar?tab=calendar&calendar_date=2026-01-11` shows no corrupt orphan shift.
3. **Shift Detail Modal:**
   - Opening shift `6eee2fd7-83cf-4541-b1dc-3b575edd573e` in `ShiftDetailModal` renders `data-testid="shift-detail-segments-section"` with 3 segment rows:
     - `detail-segment-row-1`: K01 10:00–11:00 (H: 1, S: 1, T: 0)
     - `detail-segment-row-2`: K02 11:00–16:00 (H: 2, S: 1, T: 0)
     - `detail-segment-row-3`: K03 16:00–18:00 (H: 1, S: 1, T: 0)
4. **Attendance & Registration Safeguards:**
   - Registrations, payroll records, and photo links remain intact.

---

## 7. C511 Persisted Acceptance Requirements for Codex 02

To run actual authenticated PostgreSQL persistence and RBAC verification against the authorized disposable runtime, Codex 02 executes `tests/rc19-c511-persisted-e2e.test.ts`.

### Required Disposable Environment Variables
```bash
C511_BASE_URL="http://127.0.0.1:<PORT>"
C511_ANON_KEY="<HS256_ANON_JWT>"
C511_SERVICE_ROLE_KEY="<HS256_SERVICE_ROLE_JWT>"
C511_TEST_PASSWORD="<TEST_PASSWORD>"
C511_DATABASE="postgres"
C511_EVIDENCE_DIR="./evidence"
C511_RUNTIME_KIND="local-docker" # or "native-wsl"
C511_AUTH_USERS_BEFORE=0
C511_STORAGE_OBJECTS_BEFORE=0
C511_AUTH_PORT="<AUTH_PORT>"
C511_REST_PORT="<REST_PORT>"
C511_LOCAL_JWT_SECRET="<JWT_SECRET>"
```

### Verified Scope Under `tests/rc19-c511-persisted-e2e.test.ts`:
- **`confirmKaoIssue184Shift` (Lines 357–580)**:
  - Admin authentication via GoTrue.
  - Actual parse & preview of KAO Issue 184 workbook.
  - Persisted confirmation into PostgreSQL `public.shifts` and `public.shift_staffing_segments`.
  - Authenticated readback: 1 parent shift, 3 segments, 13 Host-hours, 8 Support-hours.
  - Role denials: Anonymous execution denied, Member execution denied, Foreign Leader denied, In-scope leader change-review guard.
  - Operational snapshot invariance and historical attendance preservation.
