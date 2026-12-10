# PROD migration run log

| Batch | Step | Import set | Rows | Inserts | Ignored | Errors | Run time | Notes |
|---|---|---|---|---|---|---|---|---|
| 1 | Adaptive Project Tasks | ISET24029853 | 6,241 | 4,807 | 1,434 | 0 | 3 h 18 min (12-05 19:12 -> 22:30) | Ignored = demand tasks ("Project not migrated"); PARENT_TABLES set to ['pm_project'] afterwards |
| 1 | Adaptive Time Entries | ISET24030026 | 4,301 | | | ~170 then 0 | load 10 s | First transform: ~170 blocked by BR 'Restrict time card to unassigned user' (was still active); BR deactivated, import set reprocessed. Log: 4 entries (6 h) booked on tasks not in SN -> on project |
| 1 | Adaptive Resources | ISET24030022 | 6,073 | 5,976 | 97 | 0 | 3 h 32 min (12-05 22:39 -> 12-06 02:12) | Loaded as Effort type FTE (PROD default). Later an Update All job switched FTE -> Hours and zeroed effort (~5,090 at 0). **TO DO: reprocess this import set after the Update All job finishes** (Hours field map now in place) |
| 2 | Adaptive Project Tasks | ISET24030621 | 4,278 | 4,278 | 0 | 0 | 3 h 22 min (12-06 03:13 -> 06:36) | No demand rows after PARENT_TABLES fix; import log 108 entries (warnings) |
| 2 | Adaptive Status History | ISET24030741 | 1,128 | 1,128 | 0 | 0 | 11 min | |
| 2 | Adaptive Budget Lines / Actuals | ISET24030742 | 288 (144 x 2 maps) | 144 / 0 | 0 / 144 | 0 | 4 / 5 min | Actuals all ignored = no actuals in those months (expected) |

| 2 | Adaptive Time Entries | ISET24031238 | 6,429 | | | | load 21 s | Warnings: no SN user asaiyed@bsmhealth.org (send to BSMH); 1 "more than one target time_card" (no-user row, should be Ignored); 5 entries (5.2 h) on tasks not in SN -> project |
| 2 | Adaptive Resources | ISET24031237 | 5,929 | 5,793 (+19 upd) | 117 | 0 | 3 h 25 min (12-06 08:07 -> 11:32) | Effort type Hours confirmed, efforts > 0. Log: no SN user Not Assigned (expected), Madison Giroux (mvogelsong@mercy.com), Michael Davis (mdavis15@mercy.com); "more than one target" = no-user rows, skipped |
| 3 | Adaptive Project Tasks | ISET24031251 | 3,698 | 3,698 | 0 | 0 | 2 h 41 min (12-06 08:19 -> 11:01) | Import log 104 (warnings) |
| 3 | Adaptive Status History | ISET24031266 | 943 | 943 | 0 | 0 | 9 min | |
| 3 | Adaptive Budget Lines / Actuals | ISET24031265 | 212 (106 x 2 maps) | 106 / 0 | 0 / 106 | 0 | 3 / 3 min | Actuals all ignored = no actuals (expected) |

| 3 | Adaptive Time Entries | ISET24031443 | 6,930 | 6,799 | 131 | 0 | 18 min | Import log 207 (no-user / project-level warnings) |
| 3 | Adaptive Resources | ISET24031440 | 4,869 | 4,615 (+77 upd) | 177 | 0 | 3 h 8 min (12-06 11:33 -> 14:41) | Import log 157 |
| 4 | Adaptive Project Tasks | ISET24031473 | 3,887 | 3,887 | 0 | 0 | 2 h 51 min (12-06 11:43 -> 14:35) | Import log 29 |
| 4 | Adaptive Status History | ISET24031477 | 1,145 | 1,145 | 0 | 0 | 11 min | |
| 4 | Adaptive Budget Lines / Actuals | ISET24031476 | 276 (138 x 2 maps) | 138 / 0 | 0 / 138 | 0 | 4 / 4 min | Actuals all ignored = no actuals (expected) |
| 4 | Adaptive Time Entries | ISET24031669 | 6,893 | 6,872 | 21 | 0 | 17 min | |
| 4 | Adaptive Resources | ISET24031665 | 7,623 | 7,566 | 57 | 0 | 3 h 50 min (12-06 14:43 -> 18:33) | Import log 68 |
| 5 | Adaptive Project Tasks | ISET24031680 | 4,824 | 4,824 | 0 | 0 | 3 h 51 min (12-06 14:58 -> 18:50) | ISET24031679 = accidental "Load 20 records" - do NOT transform |
| 5 | Adaptive Status History | ISET24031695 | 1,344 | 1,344 | 0 | 0 | 12 min | |
| 5 | Adaptive Budget Lines / Actuals | ISET24031692 | 302 (151 x 2 maps) | 151 / 0 | 0 / 151 | 0 | 4 / 4 min | Actuals all ignored = no actuals (expected) |
| 5 | Adaptive Time Entries | ISET24031951 | 18,427 | 17,238 | 1,189 | 0 | 43 min (12-06 19:05 -> 19:49) | Much larger than other batches; import log 536 - check ignore reasons |
| Asana | Asana Projects | ISET24032007 | 119 | 119 | 0 | 0 | 1 min | TEST had 118 - scope matches |
| 5 | Adaptive Resources | ISET24031945 | 9,443 | 9,132 | 311 | 0 | 4 h 56 min (12-06 19:03 -> 23:59) | Largest batch |
| 6 | Adaptive Project Tasks | ISET24031977 | 4,652 | 4,649 | 0 | **3** | 3 h 15 min (12-06 19:28 -> 22:43) | Complete with errors - 3 rows to check (import log 817) |
| 6 | Adaptive Status History | ISET24032015 | 1,124 | 1,124 | 0 | 0 | 9 min | |
| 6 | Adaptive Budget Lines / Actuals | ISET24032008 | 330 (165 x 2 maps) | 165 / 0 | 0 / 165 | 0 | 5 / 5 min | Actuals all ignored (expected) |
| 6 | Adaptive Time Entries | ISET24032187 | 6,002 | 5,945 | 57 | 0 | 15 min | |
| 6 | Adaptive Resources | ISET24032186 | 4,974 | 4,759 (+53 upd) | 162 | 0 | 2 h 42 min (12-06 22:56 -> 12-07 01:39) | Ran in parallel with Resources 5 |
| 7 | Adaptive Projects + Demands | ISET24032205 | 50 | 36 projects / 14 demands | 14 / 36 (other map) | 0 | 31 s | Last batch |
| 7 | Adaptive Project Tasks | ISET24032210 | 9,159 | 9,159 | 0 | 0 | 13 h 10 min (12-06 23:09 -> 12-07 12:19) | Largest batch; slowed from ~18 to ~8 rows/min on very large plans |
| 7 | Adaptive Time Entries | ISET24034193 | 27,256 | 26,314 | 942 | 0 | 1 h 14 min (12-07 17:04 -> 18:18) | Largest time batch; import log 920 (no-user / project-level warnings) |
| 7 | Adaptive Resources (project level only) | ISET24034180 | 949 | 748 (+83 upd) | 118 | 0 | 1 h (12-07 17:04 -> 18:04) | PARENT_TABLES = [pm_project] + PART J |
| 7 | Adaptive Status History | ISET24032218 | 1,701 | 1,701 | 0 | 0 | 15 min | |
| 7 | Adaptive Budget Lines / Actuals | ISET24032217 | 334 (167 x 2 maps) | 167 / 0 | 0 / 167 | 0 | 4 / 4 min | Actuals all ignored (expected) |
| all | Adaptive Risks | ISET24032428 | 73 | 72 (+1 upd) | 0 | 0 | 10 s | scope = all |
| all | Adaptive Issues | ISET24032433 | 21 | 21 | 0 | 2 (closed_at date format) | 4 s | Fixed: closed_at Date format -> yyyy-MM-dd; reprocess 7 updated, 14 ignored, 0 errors |
| all | Adaptive Lessons Learned | ISET24032436 | 57 | 57 | 0 | 0 | 1 s | |
| Asana | Asana Project Tasks | ISET24032022 | 7,484 | 7,484 | 0 | 0 | 6 h 43 min (12-06 20:10 -> 12-07 02:54) | Ran alongside Adaptive Tasks 6/7 + Resources; TEST had ~7,528 rows |
| Asana | Attachments (fix script) | - | found 1,870 | copied 1,702 | skipped 168 | 1 failed | 42 min | 39 linked files -> work notes; 499 sections (no files) |
| Adaptive | Attachments (fix script) | - | found 10,762 | copied 10,365 | skipped 388 | 2 failed | 4 h 7 min | 7 linked files -> work notes; risk table skipped (no correlation_id field) |
| all | Delete job: task-level resource assignments (business decision: project level only) | - | - | - | - | 0 | overnight | Actual = preview; 0 task-level left; cascade = allocations only |
| all | Resources reload, project level (scope = all) | ISET24034731 | - | - | - | 0 | ~3-4 h | Fixed batch 1 effort (0 -> Adaptive Total Project Assignment) |
| all | Resource assignments -> Approved (projects only; demands stay Pending) | - | - | ~5.6k approved | - | 0 | - | resource_assignments_approve_direct.js |

## Open items
- Adaptive attachments: 2 files failed - System Logs source x_mig.attachments level Error; attach by hand.
- Adaptive RISK attachments not copied: risk table in PROD has no correlation_id field (same as TEST). Check whether Adaptive risks have files; if yes, copy by hand.
- Asana attachments: 1 file failed - find it in System Logs (source x_mig.attachments, level Error) and attach by hand.
- Batch 6 tasks: 3 rows refused by BR "Validate Dates for Project Task" (rows 1979, 1981, 2515 of ISET24031977) - fix by hand after go-live.
- Batch 1 resource hours: fixed by a project-level reload (scope = all) instead of reprocessing ISET24030022 (transform page lists only the 30 newest import sets).
- BSMH: no active SN user for Madison Giroux (mvogelsong@mercy.com), Michael Davis (mdavis15@mercy.com), asaiyed@bsmhealth.org - create/reactivate or confirm skip; reprocess affected import sets if created.
- Reprocess ISET24030022 (batch 1 resources) after the FTE -> Hours Update All job completes; then re-check effort = 0 count.
- Approved start/end dates: approved_dates_fix.js after the last projects load (BA decision: = planned or blank).
- Portfolio plans created for 3 programs (Cybersecurity TPRM, LCP, Urgent Care) - source unknown, not deleted.
- Implementation: PROD default Effort type is FTE, should be Hours.

## Defect: Adaptive invoices -> expense lines (Option B)
DEV verified 12-10 on 25032-30789-RSFH Sawmill MOB Build (PRJ0012872): 9 invoice lines, Processed, Capex, sum 437,478.93 = Actual cost.

PROD steps:
1. DEV update set must hold: table u_adaptive_invoices (all columns), data source "Adaptive Invoices - API", transform map "Import Adaptive Invoices" (8 field maps, 2 scripts). Commit it in TEST, then PROD.
2. PROD sys_dictionary, table u_adaptive_invoices: max length 100 on Correlation ID, Project Correlation ID, Invoice Number, PO Number, Vendor, Cost Type; 1000 on Description (else IDs are cut to 40 and every row is ignored).
3. Field map u_invoice_date -> date: Date format yyyy-MM-dd.
4. Scripts: onStart = PART G (table u_adaptive_invoices), onBefore = PART F (servicenow/invoice_expense_line_transform.js).
5. Test one project: x_mig.adaptive.scope = 25032-30789-RSFH Sawmill MOB Build (or its PRJ number) -> Load All Records -> Transform -> expect 9 lines, 437,478.93.
6. All projects: x_mig.adaptive.scope = all -> Load All Records -> Transform. Record the import set below.
7. Set x_mig.adaptive.scope back to what it was.

| Env | Import set | Rows | Inserted | Ignored | Errors | Notes |
|---|---|---|---|---|---|---|
| DEV | ISET23911199 | 9 | 9 | 0 | 0 after date format fix | Sawmill only |

## Defect: resource hours / actuals (Kristen Hicks and others)
Finding 12-10: planned effort 0 on some migrated assignments (Epic Cheers 17 h was typed in by hand after go-live);
actual hours 0 because migrated time cards have no resource assignment. Likely cause of effort 0: RM schedule records
were added only for role pps_resource (Kristen Hicks has no pps_resource), so "Validate Resource availability" zeroed it.
Fix order (PROD):
1. resource_assignments_effort_restore.js  DRY_RUN, PROJECT = one project -> real -> all (LIMIT 2000, until left: 0)
2. noAssignment projects -> x_mig.adaptive.scope = printed list -> Resources Load All Records -> transform
3. timecards_link_resource_assignment.js   DRY_RUN, PROJECT = PRJ0010289 (ENT) -> real -> check RA0017448 actual hours -> all
