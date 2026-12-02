# Go-live week: steps in order

Status reflects what was last reported in our working sessions. Mark each item as you finish it.
Row numbers (16.x–19.x) refer to `docs/15_runbook_data_migration_rows.csv`.

---

## A. Close the open items (before PROD is touched)

| # | Item | Where / how | Owner | Status |
|---|---|---|---|---|
| A1 | **Schedule decision** for Adaptive resources: (a) clear personal schedules, starting with the empty ones; (b) add working hours; or (c) turn off "Validate Resource availability" for the load window only | Before deciding: SLA check (`contract_sla_list.do`, Schedule source), ask the On-Call owner, ask the platform team about AWA. Export `sys_user_list.do?sysparm_query=scheduleISNOTEMPTY` (User ID + Schedule) as a backup | BSMH Implementation + On-Call owner | Open. **Proven in TEST (Powdersville):** ~20 of 41 resources saved with effort 0 ("…is not available"); clearing Blaine Beaulieu's schedule let 8.1 h save. TEST also shows cross-scope errors (rule cannot abort), so records save with 0 h instead of being refused |
| A1b | **Option for A1 that leaves user records alone:** a Resource Management schedule per person (`user_has_schedule`, context = resource_management, schedule = Resource Management Schedule). RM reads it BEFORE `sys_user.schedule` (RMUsersCapacityAPISNC.getUserScheduleId); On-Call keeps the personal schedule. **TEST (Bryan Holden, PRJ0011059): RM schedule record + assignment re-created (Planned schedule = Resource Management Schedule) + past employment end date cleared -> 9.86 h saved. Christian Talley (schedule fix only, no end date): RM schedule record + assignment re-created -> 7 h loaded.** Note: only assignments CREATED after the record get the RM Planned schedule - create the records before the resource load. Then `rm_schedule_override.js` (admin, DRY_RUN; UNDO mode) and re-run the resources transform | GF + Implementation sign-off | Open |
| A2 | **One resource group per person** on the employee profile (runbook 16.6) | TEST and PROD | BSMH Implementation | Open |
| A2b | **Employee profiles: no past Employment end date on ACTIVE resources** | List: `sn_employee_profile_list.do?sysparm_query=employment_end_date<javascript:gs.beginningOfToday()^user.active=true`. Proven in TEST: Dustin Schlesselman (end date 01-06-2023) loaded with 0 h ("…is not available"); clearing the end date let 33 h save. Ask: why are they set, can they be cleared in TEST and PROD, will the HR feed overwrite them? | BSMH (Implementation / HR data) | Open |
| A3 | **Construction Program as a project** under the IT portfolio | DEV: paste the updated `adaptive_projects_data_source.js`, `adaptive_programs_data_source.js`, `demand_project_split.js`, `construction_portfolio_transform.js`. Confirm the portfolio is named exactly **IT**. Delete the existing Construction Program `pm_program` record. Rerun batch 1 projects (it only loads with batch 1 or no batch) | GF | Open |
| A4 | **Construction rate model** | Confirm a rate model named exactly **Construction** exists in TEST and PROD. Rate model field map has `BY_PROJECT_TYPE = { 'construction': 'Construction' }` | GF / BSMH | Open |
| A5 | **Budget Lines fix in the update set** | Add the 3 Budget Lines records (start fiscal period field map, end fiscal period field map, onComplete script) to the update set. In TEST: delete the migrated cost plans, rerun Budget Lines then Actuals, then check Total Budget against DEV | GF | Open |
| A6 | **Asana scope sign-off** | Richard confirms `docs/18_asana_scope_review.csv` (the 6 "for Richard" items, D3 merges, D7 exclusions) | Richard Becker | Open |
| A7 | **Asana BSMH Sites value** | Decide which Sites choice "BSMH" maps to; add the alias in `asana_sites_field_map.js` | BSMH / GF | Open |
| A8 | **Asana assigned_to / PM fallback in TEST** | Re-paste `asana_paste/tasks_map/assigned_to` and the PM field map (other-domain fallback). Rerun the TEST Asana tasks transform | GF | Open |
| A9 | **Asana attachments in TEST** | Background script `fix_scripts/attachments_fix_script.js` with `ONLY` = the example projects | GF | Open |
| A10 | **Time card approval method** (runbook 19.6) | Decide: pre-load before the window, or load as Processed with one roll-up | GF + BSMH | Open |
| A11 | **Email match check** | Run `user_email_match_check.js` in TEST and PROD. Fix any TWO+ ACTIVE before the resource load | GF | Open |

## B. Promote to PROD

| # | Step | Notes |
|---|---|---|
| B1 | Update sets committed to PROD, **including** A3, A5, A8 changes and the time card preference field map (`answer = 'project_project_task';`) | Re-check the 3 Budget Lines records and the Asana field maps arrived; these are the items that differed between DEV and TEST before |
| B2 | Check the script versions in PROD match DEV | Open the Asana data source: version line must read `2026-11-24i` (or the latest). Open each changed transform script and compare one line with the repo |
| B3 | **System properties set by hand** (they do not travel in update sets): `x_mig.adaptive.url`, `key` (PROD key), `pilot`, `states = Active;On Hold`, `project_types = Project;Construction;Operational Projects`, `batch = 1/7`, `scope = latest`; `x_mig.asana.token`, `project_gid = 1208928603143252`, `include`, `exclude`, `plan_links` | Runbook 16.2. Copy values from DEV. Check for typos (semicolons, not apostrophes) |
| B4 | Reference data in PROD: portfolios **Construction**, **IT**, **HR**; rate models (incl. **Construction**); cost types (incl. Other Opex / Other Capex); fiscal years; Groups choice "Business Partners" | Runbook 16.5. Not in the update sets |
| B5 | Old maps inactive: Adaptive Capex/Opex Budget, Adaptive Capex/Opex Actuals | Runbook 16.4 |

## C. Load window (runbook rows, in order)

1. **16.1** Schedules handled per A1 (or Resources run later).
2. **16.6** One resource group per person confirmed.
3. **16.3** `x_mig.migration_running = true`; notifications suppressed; "Restrict time card to unassigned user" inactive.
4. **17.1** Adaptive Programs (once).
5. **18.x per batch, 1/7 to 7/7** (change the batch property only when every step of the batch is Complete):
   1. 18.1 Projects + Demands
   2. 18.2 Project Tasks (critical path), with 18.3 Status History and 18.4 Budget Lines (Order 100) then Actuals (Order 200) running alongside
   3. 18.5 Resources and 18.6 Time Entries, after 18.2 is Complete
   4. 18.7 Validate: `batch_validation.js` and `import_errors_summary.js`
6. **19.1** `batch` = blank, `scope = all`.
7. **19.2** Risks / Issues / Lessons Learned.
8. **19.3** Projects + Demands catch-up.
9. **19.4** Asana Projects.
10. **19.5** Asana Project Tasks.
11. **19.6** Time cards to Approved / Processed (method from A10).
12. **19.65** `resource_assignment_group_fill.js` (DRY_RUN first).
13. **19.7** `resource_assignments_allocate.js` (STEPS = ['Approved'], about 0.15 s per assignment).
14. **19.8** Attachments as a background script, in chunks.
15. **19.9** `x_mig.migration_running = false`; notifications and rules back on (including the availability rule if A1 option (c) was used).

Elapsed estimate for steps 17–19.5: about 40 h; tasks are about 80% of it.

## D. After go-live

- Spot-check a gold sample per source: one Adaptive project, one Construction project, Construction Program (IT portfolio), Project Warren, one HR Project Portfolio 2026 row with subtasks and attachments.
- Keep the user→schedule export from A1 until the On-Call owner confirms nothing broke.
