# Simple checklist: what has to be in TEST / PROD, and how to check it without scripts

Rule of thumb: everything is checked by opening a list or a form. Only two steps need a script, and those scripts
move ONCE (update set) and are then steered by system properties - no edit, no new move.

## A. Build pieces (open each, compare with what is listed here)

| # | Open (navigator) | Check |
|---|---|---|
| A1 | Transform Maps -> **Import Adaptive Resources** (or your resources map) -> Transform Scripts | an **onBefore, Order 50, Active** script with `ADAPTIVE:/Task/` in it (PART J = project level only) |
| A2 | Data Sources -> **Adaptive Resources - API** -> script | `PARENT_TABLES = ['pm_project']` |
| A3 | Transform Maps -> **Import Adaptive Projects Transform Map** -> onBefore | contains `FORCE_PROJECT` (PART A) |
| A4 | Transform Maps -> **Import Adaptive Demands Transform Map** -> onBefore | contains `FORCE_PROJECT` (PART B), same name as A3 |
| A5 | Transform Maps -> **Import Adaptive Time Cards** -> onBefore | table list includes `'dmn_demand'` |
| A6 | `sys_properties_list.do?sysparm_query=nameSTARTSWITHx_mig.` | pilot / batch / scope as the step needs (see C) |
| A7 | (invoices, when moved) `sys_dictionary_list.do?sysparm_query=name=u_adaptive_invoices` | Correlation ID / Project Correlation ID / Invoice Number / PO / Vendor / Cost Type = 100, Description = 1000 |
| A8 | (invoices) Transform Maps -> **Import Adaptive Invoices** | 8 field maps; date map format `yyyy-MM-dd`; onStart has `u_adaptive_invoices`; onBefore starts `var ok = false` |

## B. The two scripts that move once (Fix Scripts, Global)
Put both in ONE update set, move it to TEST and PROD once:
- `servicenow/background_scripts/resource_assignments_effort_restore.js`
- `servicenow/background_scripts/timecards_link_resource_assignment.js`

Then create these properties once per instance (System Properties -> New, type string). Change only the VALUES to steer
the scripts; run the fix script again - nothing to edit or move.

| Property | Value |
|---|---|
| `x_mig.fix.dry_run` | `true` (look) / `false` (change) |
| `x_mig.fix.project` | PRJ number (one project) / blank (all) |
| `x_mig.fix.limit` | `1000` |
| `x_mig.fix.iset` | the Resources import set number (effort restore only) |

Everything else is done with lists ("Update All") or Delete Jobs - no script.

## C. REL26002 demand -> project (any instance)
| Step | Do | Check (list / form) |
|---|---|---|
| 1 | Delete Jobs on the demand: resource assignments, time cards, expense lines, cost plans, then the demand (Task.Number / Number = DMND...) | each list filtered on the DMND shows 0 |
| 2 | Check A1-A5 | as in A |
| 3 | Properties: pilot = `REL26002-00000-Epic Seasonal Release v. Aug 26`, batch blank, scope `latest` | A6 |
| 4 | Adaptive Projects - API -> Load All Records -> Transform (both maps) | 1 row; project Inserted, demand Ignored; note PRJ |
| 5 | Tasks, Status History, Budget Lines, Resources, Time Entries: each Load All Records -> Transform | `pm_project_task_list.do?sysparm_query=top_task.number=PRJ...` count = Adaptive; Budget 0 rows is right (labor only) |
| 6 | Resource assignment list filtered on the project | ONLY PRJ in the Task column (no PRJTASK). If PRJTASK: Delete Job, condition Planning item = project AND Task.Number starts with PRJTASK |
| 7 | Fix script **effort restore**: properties project = PRJ, iset = Resources import set, dry_run true -> false | assignments with Effort 0 = none (or the printed stillZero list) |
| 8 | Approve: list `sn_plng_att_core_resource_assignment` filtered Task = PRJ, Resource status = Pending -> **Update All** -> Resource status Approved | none Pending |
| 9 | Fix script **link time cards**: property project = PRJ, dry_run true -> false | `time_card_list.do?sysparm_query=top_task.number=PRJ...^resource_assignmentISEMPTY` = 0 (or the printed noAssignment people) |
| 10 | Time cards: list filtered on the project, State = Pending -> **Update All** State = Submitted; then Submitted -> Approved | none Pending/Submitted; project Actual cost ~ Adaptive labor actual |
| 11 | Reset properties (pilot `all`, scope `all`); attachments: run the existing attachments fix script with ONLY = the correlation id | - |

If an "Update All" is refused (field read-only for you), use the existing fix scripts `resource_assignments_approve_direct.js` /
`timecards_processed_sharded.js` instead (already in PROD).
