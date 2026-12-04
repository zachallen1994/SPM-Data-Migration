# TEST verification checklist (list views only - no background scripts needed)

Work top to bottom. Tick each box. Anything that fails: screenshot it and stop at that section.
Paste each address after `https://bsmhealthtest.service-now.com/`.

---

## A. The update set batch arrived

- [ ] **A1** `sys_remote_update_set_list.do?sysparm_query=nameLIKEData_Migration_Final` → State = **Committed**, and every set in the batch Committed.
- [ ] **A2** No unresolved preview problems: `sys_update_preview_problem_list.do?sysparm_query=status=` → empty (or only ones you chose to skip).

## B. Key scripts are the current version (open the record, Ctrl+F the text)

| # | Record | Search for | Expect |
|---|---|---|---|
| B1 | Data source **Asana** (projects and tasks) | `2026-11-24i` | found (or a later version) |
| B2 | Data source **Adaptive Projects - API** | `PROGRAMS_AS_PROJECTS` | `['Construction Program']` |
| B3 | Data source **Adaptive Programs - API** | `EXCLUDE` | includes `'Construction Program'` |
| B4 | Projects transform → onBefore (demand/project split) | `ALWAYS_PROJECT` | `['construction', 'program']` |
| B5 | Projects transform → onBefore (portfolio) | `PORTFOLIOS` | `'construction': 'Construction', 'program': 'IT'` |
| B6 | Projects transform → field map **rate_model** | `BY_PROJECT_TYPE` | `{ 'construction': 'Construction' }` |
| B7 | Projects transform → field map **time card preference** | `project_project_task` | found |
| B8 | Budget Lines transform → field maps **start_fiscal_period** and **end_fiscal_period** | `-15` | found in both |
| B9 | Budget Lines transform → onComplete | `fiscal years with no budget lines` | found |
| B10 | Resources transform → field map **start_date** | `var FIELD = 'start'`, `u_added_on`, `12:00:00` | all found; Date format `yyyy-MM-dd HH:mm:ss` |
| B11 | Resources transform → field map **end_date** | `var FIELD = 'end'` | found; Date format `yyyy-MM-dd HH:mm:ss` |
| B12 | Data source **Adaptive Resource - API** | `var ONLY` | `[]` (no test project numbers) |
| B13 | Data source **Adaptive Project Tasks - API** | `PARENT_TABLES` | `['pm_project']` |
| B14 | Tasks transform → field map **work_start** | `planned start` / `work_start` (PART K) | present |
| B15 | Time Cards transform → onBefore | `dmn_demand` | found |
| B16 | Asana Projects transform → field map **project_manager** | `FALLBACK_EMAIL` | found |
| B17 | Asana Tasks transform → field map **assigned_to** | another-domain fallback (`split('@')[0]`) | found |
| B18 | Fix scripts exist: Resource Management Schedule Allocation, Resource Assignments to Allocated, Data Migration - Extract Attachments, Time Card Migration - Processed | open each | Schedule script `DRY_RUN = true`; Allocated script `STEPS = ['Approved']`; Attachments script has `SOURCE` |
| B19 | Old maps **inactive**: Adaptive Capex Budget, Opex Budget, Capex Actuals, Opex Actuals | `sys_transform_map_list.do?sysparm_query=nameLIKECapex^ORnameLIKEOpex` | Active = false |

## C. Settings that are NOT in update sets

- [ ] **C1** Properties: `sys_properties_list.do?sysparm_query=nameSTARTSWITHx_mig.`
  pilot = `all` · states = `Active;On Hold` · project_types = `Project;Construction;Operational Projects` · scope = `latest` · batch = (as needed) · asana.project_gid = `1208928603143252` · token / key filled.
- [ ] **C2** Reference data: portfolios **IT, HR, Construction** active (`pm_portfolio_list.do`); rate model **Construction** exists; cost types incl. Other Opex / Other Capex; fiscal years cover the project dates.
- [ ] **C3** Resource Management schedule records: `user_has_schedule_list.do?sysparm_query=context=resource_management` → count ≈ number of resources with a personal schedule (after the admin ran the schedule script).

## D. Gold projects - Adaptive (compare with Adaptive side by side)

Pick: **Powdersville MOB (PRJ0011059)**, **Natus Server Upgrades**, one **Construction** project, **Construction Program**.

| # | Check | Where | Expect |
|---|---|---|---|
| D1 | Project fields | project form | Portfolio (Construction / IT for Construction Program), Rate model (Construction for construction), State, PM, planned dates = Adaptive, Time card preference = Project and project tasks |
| D2 | Construction Program is a **project**, not a program | `pm_program_list.do?sysparm_query=nameLIKEConstruction Program` | no record; project exists under IT |
| D3 | Tasks | Project Tasks tab | count and dates = Adaptive; closed tasks Closed Complete |
| D4 | Cost plans | Cost Plans tab | month in the name = fiscal period (e.g. "2025-12" in M12); total = Adaptive budget |
| D5 | Total Budget | project form | = sum of cost plans (no gap like the 6,419.85 before) |
| D6 | Resource assignments | resource tab | one per person; start = Adaptive Added On; end = project end; Effort = Adaptive total (not 0); Group filled |
| D7 | Time cards | Time Cards tab | count = Adaptive entries for the project; state Pending |
| D8 | Status reports / risks / issues | tabs | present as in Adaptive |

## E. Gold projects - Asana

Pick: **Project Warren**, **AMR**, **Annual Enrollment**, one completed HR Project Portfolio 2026 row.

| # | Check | Expect |
|---|---|---|
| E1 | Project fields | Portfolio = HR; Functional Area = section; PM / Assigned to found; Sites; IT Required |
| E2 | Structure (Warren) | sections = level-1 tasks → tasks → subtasks |
| E3 | Task assignees | filled where the person exists (other-domain email matched) |
| E4 | Attachments | files on the project / tasks open (e.g. .msg opens in Outlook) |
| E5 | Register rows | every HR Project Portfolio 2026 row present, completed ones included |

## F. Whole-instance checks (should all be 0 or explained)

| # | List | Expect |
|---|---|---|
| F1 | Import set errors: `sys_import_set_run_list.do?sysparm_query=ORDERBYDESCsys_created_on` → Errors column | 0 on the latest runs |
| F2 | Assignments on inactive users: `sn_plng_att_core_resource_assignment_list.do?sysparm_query=user_resource.active=false^task.correlation_idSTARTSWITHADAPTIVE:` | 0 (delete old duplicates) |
| F3 | Assignments with 0 hours: `sn_plng_att_core_resource_assignment_list.do?sysparm_query=effort=0^task.correlation_idSTARTSWITHADAPTIVE:` | only people with a past employment end date (BSMH decision) |
| F4 | Assignments ending on their start day: same list + `^start_dateSAMEASend_date` | 0 (old end-date bug) |
| F5 | Projects without a portfolio: `pm_project_list.do?sysparm_query=correlation_idSTARTSWITHADAPTIVE:^primary_portfolioISEMPTY` | 0 or explained |
| F6 | Fields saved as text "undefined": `pm_project_list.do?sysparm_query=correlation_idSTARTSWITHASANA:^descriptionLIKEundefined` | 0 |

## G. Fix-script dry runs (admin, Scripts - Background) - only if allowed in TEST

- [ ] **G1** Resource Management Schedule Allocation - DRY_RUN = true → counts look right.
- [ ] **G2** Resource Assignments to Allocated - DRY_RUN = true → count = Pending migrated assignments.
- [ ] **G3** Attachments - `SOURCE = 'both'`, `ONLY` = 2 gold projects, DRY_RUN = true → found > 0, failed = 0.
