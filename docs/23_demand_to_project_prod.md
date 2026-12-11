# One Adaptive demand -> project (PROD): REL26002-00000-Epic Seasonal Release v. Aug 26

Tested in DEV 12-08/12-09 (DEV project PRJ0013414). Scripts: `servicenow/demand_project_split.js` (PART A / PART B, FORCE_PROJECT).
Order matters: resource assignments exist (with effort) and are linked to the time cards BEFORE the time cards are
processed, so "Process time card" prices them with the assignment's rate instead of the $50 default.

## 0. Before you start
- Team answer: REL26002 is a **Project Pool** in Adaptive (~435k assigned hours, everyone ~full-time). Load those hours
  as-is (blocks capacity) or 0? Default here: as Adaptive.
- Note the demand: **number** (DMND...), **Correlation ID** (`ADAPTIVE:/Project/...`), exact **name**.
- Note the current values of `x_mig.adaptive.pilot`, `x_mig.adaptive.batch`, `x_mig.adaptive.scope` (to put back in step 9).

## 1. Remove the demand and what hangs off it (avoid duplicates)
Check counts first:
- `time_card_list.do?sysparm_query=task.number=DMNDxxxxxxx`
- `fm_expense_line_list.do?sysparm_query=task.number=DMNDxxxxxxx`
- `sn_plng_att_core_resource_assignment_list.do?sysparm_query=task.number=DMNDxxxxxxx`
- `cost_plan_list.do?sysparm_query=task.number=DMNDxxxxxxx`

Delete with Data Management **Delete Jobs** (Global cannot delete resource assignments by script):
1. Resource assignments: table `sn_plng_att_core_resource_assignment`, condition Task.Number = DMND... -> Preview -> Execute.
2. Time cards, then expense lines, then cost plans (if any): same, condition Task.Number = DMND...
3. The demand: table `dmn_demand`, Number = DMND..., Run business rules on -> **Preview Cascade** -> Execute.
Check all four lists show 0.

## 2. Transform scripts (both maps)
- **Import Adaptive Projects Transform Map** -> onBefore = PART A of `demand_project_split.js`
- **Import Adaptive Demands Transform Map** -> onBefore = PART B
- In BOTH: `var FORCE_PROJECT = ['REL26002-00000-Epic Seasonal Release v. Aug 26'];` (exact Adaptive name)

## 3. Properties
| Property | Value |
|---|---|
| `x_mig.adaptive.pilot` | `REL26002-00000-Epic Seasonal Release v. Aug 26` |
| `x_mig.adaptive.batch` | blank |
| `x_mig.adaptive.scope` | `latest` |

## 4. Project
**Adaptive Projects - API** -> Load All Records -> expect **1 row** -> Transform with BOTH maps.
Expect: Projects map Inserted, Demands map Ignored. Note the new **PRJ number**. Check dates, portfolio, rate model.
0 rows -> import log: "PILOT 1 names" with 0 rows = name mismatch; "skipped (state/type ...)" = property values.
Do NOT run another Projects load until step 8 is done (`latest` = this project).

## 5. Project data (each: Load All Records -> Transform, wait for Complete)
1. **Project Tasks** -> check `pm_project_task_list.do?sysparm_query=top_task.number=PRJ...` count = Adaptive task count
2. **Status History**
3. **Budget Lines** (expect 0 rows: this project is Labor only)
4. **Risks / Issues / Lessons Learned** only if the project has any

## 6. Resource assignments
1. **Resources** -> Load All Records -> Transform (project level: PART J active). Note the import set number.
2. `resource_assignments_effort_restore.js`: `ISET` = that import set, `PROJECT` = new PRJ, `DRY_RUN = true` -> then `false`
   (gives the RM schedule record to people who lack it and restores effort 0 -> Adaptive hours). stillZero = send to Zach/Claude.
3. `resource_assignments_approve_direct.js` (PROJECTS_ONLY = true): DRY_RUN -> false.
Check: `sn_plng_att_core_resource_assignment_list.do?sysparm_query=task.number=PRJ...` - Effort column sum ~ Adaptive
Assigned Resource Effort, all Approved.

## 7. Time
1. **Time Entries** -> Load All Records -> Transform. Cards arrive Pending.
2. `timecards_link_resource_assignment.js`: `PROJECT` = new PRJ, `LIMIT = 1000`, DRY_RUN -> false.
   noAssignment = people with time but no project assignment in Adaptive (list them for the BA).
3. `timecards_processed_sharded.js`: `SHARD = ''`, DRY_RUN -> false, until no Pending migrated cards left.
Check: project Actual cost ~ Adaptive Labor Actual (DEV Adaptive: 38,146.5); resource assignments show Actual hours.

## 8. Attachments
`attachments_fix_script.js`: `ONLY = ['ADAPTIVE:/Project/...']` (the correlation id), `SOURCE = 'adaptive'`.

## 9. Reset
- Properties back to the values noted in step 0 (pilot `all`, scope `all` unless they were different).
- FORCE_PROJECT can stay (harmless) or go back to `[]` in both scripts.
- Add a line to `docs/21_prod_run_log.md`: PRJ number, import sets, counts.
