# PROD tonight - fixes, then order of operations

Decisions made today:
- Resource assignments = **project level only**, effort = Adaptive "Total Project Assignment". Task-level ones are removed.
- Time cards = Processed for all migrated cards (43k still Pending; only batch 1 was processed).

---

## A. Fixes BEFORE anything runs (~15 min)

| # | Where | Change | Repo source |
|---|---|---|---|
| A1 | System Properties | `x_mig.adaptive.batch` = **7/7**, `x_mig.adaptive.scope` = **latest**, `x_mig.adaptive.pilot` = **all**, `x_mig.migration_running` = **true** | - |
| A2 | Data source **Adaptive Resource - API** | `var PARENT_TABLES = ['pm_project'];` (project level only - fewer rows, faster) | - |
| A3 | **Import Adaptive Resources Transform Map** -> Transform Scripts -> New: onBefore, **Order 50** | paste **PART J** (skips task rows - so reprocess / later loads never recreate them) | `servicenow/resource_assignment_transform.js` PART J |
| A4 | Fix script **Data Migration - Extract Attachments** | paste the **latest** script (has `SOURCE`; covers demand / issue / risk). Make a 2nd copy: one `SOURCE = 'asana'`, one `SOURCE = 'adaptive'`; both `ONLY = []`, `DRY_RUN = false` | `servicenow/fix_scripts/attachments_fix_script.js` |
| A5 | 8 new fix scripts **Time Cards Processed 0-1 ... e-f** | paste the sharded script; `DRY_RUN = false`, `LIMIT = 2000`, `SHARD` = `'0-1'`, `'2-3'`, `'4-5'`, `'6-7'`, `'8-9'`, `'a-b'`, `'c-d'`, `'e-f'` (one per script) | `servicenow/background_scripts/timecards_processed_sharded.js` |
| A6 | Fix script **Resource Assignments to Allocated** | paste the latest (has `SHARD`); make 4 copies `SHARD` = `'0-3'`, `'4-7'`, `'8-b'`, `'c-f'`; `STEPS = ['Approved']`, `PROJECTS = []`, `MAX = 2000`, `DRY_RUN = false` | `servicenow/background_scripts/resource_assignments_allocate.js` |
| A7 | **System Data Management -> Delete Jobs -> New** (do not execute yet) | Table `sn_plng_att_core_resource_assignment`; Task **contains** `task` AND Task.Correlation ID **contains** `adaptive`; **Run business rules and engines** ticked | - |

Every fix script: **Run Fix Script -> Proceed in Background** (runs as its own job; tab can be closed).

## B. Order of operations

| Step | Do | Runs alongside | Done when |
|---|---|---|---|
| 1 | **Resources 7**: Adaptive Resource - API -> Load All Records -> Transform | 2, 3, 4 | import set Complete, 0 errors |
| 2 | **Time 7**: Adaptive Time Entries - API -> Load All Records -> Transform | 1, 3, 4 | Complete, 0 errors |
| 3 | **Attachments** Asana + Adaptive (A4, 2 jobs) | everything | System Logs, source `x_mig.attachments`: last line copied + skipped = found, failed 0 |
| 4 | **Time cards** 8 shards (A5) - longest job (~4 s/card in DEV, ~7 h with 8 shards) | everything | each shard prints `left 0` (re-run each; ~3 runs) |
| 5 | **Impl: Update sub_tree_root on project tasks** | everything | its "Fix Script Complete" log line |
| 6 | **Impl: bsmh phase update** - only AFTER step 5 finishes (same task records) | 1-4 | its log line |
| 7 | After step 1 (Resources 7) is Complete: **Delete job** (A7) -> Preview (expect ~35-40k) -> **Preview Cascade** (allocation tables only - STOP if time_card / pm_project_task / pm_project appear) -> **Execute Now** | 2-6 | deletion counts: actual = preview |
| 8 | After step 7: **Reprocess batch 1 resources ISET24030022** (fixes their 0 effort; PART J keeps task rows out) | 3-6 | Complete, 0 errors |
| 9 | After step 8: **Resource Assignments to Allocated** 4 shards (A6) | 3-6 | each shard `left: 0` |
| 10 | After step 2 (Time 7) is Complete: **re-run the 8 time card shards** once more (picks up batch 7 cards) | - | `left 0` |

## C. Close (after B)
- `x_mig.migration_running` = **false**; notifications back on; business rule **Restrict time card to unassigned user** active again.
- Batch = blank, scope = all (no more loads planned).

## D. Not tonight (open items)
- Approved start / end dates on projects (`approved_dates_fix.js`) - waiting on BA decision.
- 3 batch 6 tasks refused by "Validate Dates for Project Task" - fix by hand.
- "Only on tasks" people (no project-level assignment) - the delete job removes them; tell the team (DEV had 59 rows).
- BSMH: missing users (Madison Giroux, Michael Davis mdavis15, asaiyed); past employment end dates; PROD default effort type FTE -> Hours.
- Projects catch-up load - skipped (optional; only for projects created in Adaptive during the window).

## Load warning
Steps 1-6 together = ~14 background jobs. If users report slowness, pause by starting only 4 time card shards first and adding the other 4 once Resources 7 is done.
