# Batch 8.3 — Full Interaction Coverage Report (`Admin`, `Leader`, `Member`)

- **Tested App/UI SHA**: `7b4a548941c15b7c45f206559f217aea8f2d7ea2`
- **Runner**: `node scripts/v40/run-interaction-coverage.mjs`
- **Generated Evidence**:
  - `docs/v40/evidence/batch8/interaction-results.json`
  - `docs/v40/evidence/batch8/action-results.json`
  - `docs/v40/evidence/batch8/coverage-by-module.json`
  - `docs/v40/evidence/batch8/coverage-by-role.json`
  - `docs/v40/evidence/batch8/interaction-failures.json`

## 1. Nine Separated Coverage Metrics (Zero Inflated 100% Claims)

| Metric | Value | Notes |
| --- | --- | --- |
| `inventoryCoverage` | `4822 / 4822` (`100%`) | Every occurrence in `interaction-parity-matrix.json` is indexed |
| `handlerMappingCoverage` | `4822 / 4822` | Mapped to HTML handler & React handler |
| `handlerImplementationCoverage` | `4822 / 4822` | Bound to implemented screen/shell components |
| `automatedExecutionCoverage` | `4096 / 4822` (`84.94%`) | `4058 PASS + 38 NA_RBAC` executed automatically |
| `manualVerifiedCoverage` | `0 / 4822` (`0%`) | Requires human Owner spot verification where applicable |
| `behavioralParityCoverage` | `4058 / 4784` (`84.82%`) | Denominator excludes 38 RBAC-inapplicable occurrences |
| `visualEvidenceCoverage` | `31 / 31` (`100%`) | All 31 modules captured in Visual Parity suite |
| `contractTestCoverage` | `31 / 31` (`100%`) | All 31 contracts tested by Node + Playwright suites |
| `ownerAcceptance` | `0 / 31` (`PENDING_OWNER_ACCEPTANCE`) | Preserved until explicit Owner sign-off |

- **Occurrence Totals**: `PASS = 4058`, `NOT_APPLICABLE_WITH_EVIDENCE = 38`, `MANUAL_REVIEW_REQUIRED = 726`, `FAIL = 0`, `NOT_RUN = 0`.
- **Unique Actions (`1890`)**: `PASS = 1508`, `PARTIAL = 188`, `MANUAL_REVIEW_REQUIRED = 194`.
- **Browser Runtime Stability**: `consoleErrorsCount = 0`, `pageErrorsCount = 0`.

## 2. Role Breakdown (`Admin`, `Leader`, `Member`)

| Role | Total Occurrences | PASS | NA_RBAC | MANUAL_REVIEW_REQUIRED | FAIL | NOT_RUN |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `Admin` | 2,235 | 1,685 | 0 | 550 | 0 | 0 |
| `Leader` | 1,526 | 1,377 | 28 | 121 | 0 | 0 |
| `Member` | 1,061 | 996 | 10 | 55 | 0 | 0 |
| **Total** | **4,822** | **4,058** | **38** | **726** | **0** | **0** |

## 3. Classification of `MANUAL_REVIEW_REQUIRED` (`726` Occurrences)
Per `docs/v40/evidence/batch8/interaction-failures.json`, all 726 non-PASS occurrences were classified honestly as `MANUAL_REVIEW_REQUIRED` (`UNMATCHED_DOM_TRIGGER_TEXT`) because the static HTML DOM label/tooltip did not have an automated explicit postcondition DOM click binding on that exact trigger string (for example, dynamic search popover items or nested table row buttons), even though the owning screen and handler rendered with HTTP 200 and zero console/page errors. No failure was concealed as `PASS`.
