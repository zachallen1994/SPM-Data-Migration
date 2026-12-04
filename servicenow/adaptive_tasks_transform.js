// "Import Adaptive Project Tasks Transform Map": u_import_adaptive_project_tasks -> pm_project_task
// PART A also works unchanged for the Asana tasks map (u_import_asana_project_tasks -> pm_project_task).
//   Field map: correlation_id <- u_correlation_id, Coalesce = true
//   Transform Scripts: onBefore, Order 100 -> PART A (project + parent)   - TWO separate onBefore scripts:
//   Field map: Status, Use source script, Choice action = ignore -> PART B
//   Field map: state, Use source script                           -> PART C
//   Field map: assigned_to -> REMOVE (Adaptive Owner = the project manager; PART D kept below for reference only)
//   Transform Scripts: onBefore, Order 400 -> PART I (Adaptive task Resources -> Additional assignee list)
//   Transform Scripts: onBefore, Order 300 -> PART G (Planned effort from "Planned Effort" column, hours)
//   Transform Scripts: onComplete          -> PART F (only with FAST_LOAD; no fix script needed)
//   Transform Scripts: onBefore, Order 200 -> PART E (time constraint + constraint date from Adaptive; ASAP kept as
//                                             "Start on specific date" so the dates stay - see ASAP_AS_ASAP)
//   Direct field maps (add the staging columns if missing):
//     u_description -> description,   percent_complete: script field map -> PART H,
//     u_start_date (Start Date) -> start_date, u_due_date (Due Date) -> end_date (Date format yyyy-MM-dd),
//     u_actual_end_date -> work_end (Date format yyyy-MM-dd); work_start: script field map -> PART K (Date format yyyy-MM-dd)
// The data source writes parents before children, so ONE transform run links every task to its parent.
// (A second run is harmless - updates only, thanks to the coalesce - and fixes any task whose parent came later.)

// ---------- PART A: onBefore - project and parent ----------
(function runTransformScript(source, map, log, target) {
    var project = new GlideRecord('pm_project');
    if (!project.get('correlation_id', source.u_project_correlation_id + '')) {
        log.warn('Project not migrated: ' + source.u_project_correlation_id + ' - task skipped: ' + source.u_name);
        ignore = true;
        return;
    }
    target.top_task = project.getUniqueValue();
    if (target.isValidField('sub_tree_root')) target.sub_tree_root = project.getUniqueValue();   // time sheet portal shows the project from it (no sub-projects in use)
    var parent = new GlideRecord('pm_project_task');
    if (parent.get('correlation_id', source.u_parent_correlation_id + '') && parent.getUniqueValue() != target.getUniqueValue())
        target.parent = parent.getUniqueValue();                 // under another task
    else
        target.parent = project.getUniqueValue();                // top level (or parent not loaded yet - 2nd run fixes it)
})(source, map, log, target);

// ---------- PART B: field map -> Status ----------
answer = (function transformEntry(source) {
    // letters only, so "On Track", "OnTrack" and "on-track" all match
    var s = (source.u_status + '').toLowerCase().replace(/[^a-z]/g, '');
    // Seen in Dev: On Track, Off Track, blank. Choices on the field: green, yellow, red, no_status.
    var colorMap = { 'ontrack': 'green', 'atrisk': 'yellow', 'offtrack': 'red' };
    if (!s) return 'no_status';                                   // blank in Adaptive (otherwise the field default shows Red)
    if (!colorMap[s]) { log.warn('Unmapped Adaptive task status: ' + source.u_status); return 'no_status'; }
    return colorMap[s];
})(source);

// ---------- PART C: field map -> state ----------
// Adaptive task State: Draft | Active | On Hold | Completed | Cancelled. -5 Pending is inactive here, so Draft -> Open.
answer = (function transformEntry(source) {
    var map = { 'draft': '1', 'active': '2', 'on hold': '1', 'completed': '3', 'cancelled': '4' };
    var s = (source.u_task_state + '').toLowerCase().trim();
    if (s == 'undefined' || s == 'null') s = '';                  // no State column in staging: add it (label "State")
    if (s && !map[s]) log.warn('Unmapped Adaptive task state: ' + source.u_task_state);
    return map[s] || '1';
})(source);

// ---------- PART D: field map -> assigned_to (Adaptive "Owner", matched by email) ----------
answer = (function transformEntry(source) {
    var email = (source.u_owner_email + '').toLowerCase().trim();
    if (!email || email == 'undefined' || email == 'null') return '';
    var u = new GlideRecord('sys_user');
    if ((u.addQuery('email', email), u.orderByDesc('active'), u.setLimit(1), u.query(), u.next())) return u.getUniqueValue();
    log.warn('No ServiceNow user for task owner ' + email + ' on ' + source.u_correlation_id);
    return '';
})(source);

// ---------- PART E: onBefore - keep the Adaptive Schedule Start / Finish ----------
// With "Start ASAP" (the default) ServiceNow moves every task to the project start, because the Adaptive
// predecessors are not migrated. "Start on specific date" keeps the task's own Schedule Start (start_date field map).
(function runTransformScript(source, map, log, target) {
    var OVERRIDE_STATUS = true;   // ✏️ implementation team decides: true = keep Adaptive's Status; false = ServiceNow calculates it
    // Constraint from Adaptive: C_ConstraintType (custom) when filled, else SchedulingType ("Constraint Type").
    // Choices on time_constraint: asap | start_on | snet (start no earlier than) | snlt (start no later than).
    // As Soon As Possible -> start_on by default: Adaptive predecessors are not migrated, so "Start ASAP" would move
    // the task to the project start (wrong dates). Set ASAP_AS_ASAP = true only if the team accepts that.
    var ASAP_AS_ASAP = false;
    var raw = ((source.getValue('u_custom_constraint_type') || '') || (source.getValue('u_constraint_type') || '')).toLowerCase();
    var cdate = (source.getValue('u_constraint_date') || '').substring(0, 10);
    var tc = 'start_on';
    if (/no earlier/.test(raw) && /start/.test(raw)) tc = 'snet';
    else if (/no later/.test(raw) && /start/.test(raw)) tc = 'snlt';
    else if (/must start|start on/.test(raw)) tc = 'start_on';
    else if (/as soon/.test(raw) || raw == 'asap') tc = ASAP_AS_ASAP ? 'asap' : 'start_on';
    else if (raw && raw != 'undefined') log.warn('Adaptive constraint "' + raw + '" has no ServiceNow match - Start on specific date used: ' + source.u_name);
    target.time_constraint = tc;
    // Constraint date: Adaptive's own, else the task's Schedule Start (keeps the date for start_on / snet / snlt)
    var cd = cdate || (source.getValue('u_start_date') || '').substring(0, 10);
    if (tc != 'asap' && /^\d{4}-\d{2}-\d{2}$/.test(cd) && target.isValidField('constraint_date')) {
        var g = new GlideDateTime(); g.setDisplayValue(cd + ' 00:00:00', 'yyyy-MM-dd HH:mm:ss');
        target.constraint_date = g;
    }
    // Keep Adaptive's Status (PART B): without "Override status" ServiceNow recalculates it (e.g. Red on a past date)
    if (OVERRIDE_STATUS && (source.u_status + '').trim() && target.isValidField('override_status')) target.override_status = true;
    // FAST LOAD (implementation team decides): skip the planning rules while loading - about 6 s per task with them.
    // The rules check run_calc_brs; it is stored on the task, so fix_scripts/tasks_fast_load_finish.js MUST run after
    // the load (sets it back to true and recalculates each project once).
    var FAST_LOAD = false;        // ✏️ true = fast load
    if (FAST_LOAD && target.isValidField('run_calc_brs')) target.run_calc_brs = false;
})(source, map, log, target);

// ---------- PART F: onComplete - roll up once per project (replaces fix_scripts/tasks_fast_load_finish.js) ----------
// Needed when PART E has FAST_LOAD = true, or the map runs with "Run business rules" OFF (RECALC_PROJECTS). Runs ONCE when the transform ends: for every project in this
// import set, turns the planning rules back on for its migrated tasks and recalculates the project once.
// Works for the Adaptive and the Asana tasks maps (both staging tables have "Project Correlation ID").
(function runTransformScript(source, map, log, target) {
    var FAST_LOAD = false;                      // ✏️ same value as in PART E
    var RECALC_PROJECTS = true;                 // ✏️ true = recalculate each project once at the end (needed when the
                                                //    map's "Run business rules" is OFF: % complete, dates, effort roll up)
    if (!FAST_LOAD && !RECALC_PROJECTS) return;
    var projects = {};
    var r = new GlideRecord(map.source_table + '');
    r.addQuery('sys_import_set', import_set.sys_id + '');
    r.query();
    while (r.next()) {
        var p = new GlideRecord('pm_project');
        var id = r.getValue('u_project_correlation_id');
        if (id && !projects[id] && p.get('correlation_id', id)) projects[id] = p.getUniqueValue();
    }
    var done = 0;
    for (var k in projects) {
        var pid = projects[k];
        var t = new GlideRecord('pm_project_task');
        t.addQuery('top_task', pid);
        t.addQuery('run_calc_brs', false);
        t.query();
        while (t.next()) { t.setWorkflow(false); t.setValue('run_calc_brs', true); t.update(); }
        try { new SNC.PlannedTaskAPI().recalculateTask(pid); }
        catch (e) { var pr = new GlideRecord('pm_project'); if (pr.get(pid)) { pr.setForceUpdate(true); pr.update(); } }
        done++;
    }
    log.info('FAST_LOAD finished: planning rules back on and recalculated for ' + done + ' projects');
})(source, map, log, target);

// ---------- PART G: onBefore (Order 300) -> effort (Planned effort) from Adaptive "Assigned Resource Effort" ----------
// Adaptive Work comes in as hours (staging column "Planned Effort"). Set directly as a duration (milliseconds) - a
// field map with a duration string can silently give 0. Parent tasks: ServiceNow rolls effort up from the children.
// (Replaces the earlier PART G field map - delete that field map if it exists.)
(function runTransformScript(source, map, log, target) {
    var raw = source.getValue('u_planned_effort');
    var h = parseFloat(raw);
    if (isNaN(h) || h <= 0) return;
    if (!target.isValidField('effort')) { log.warn('No effort field on project task'); return; }
    target.effort.setDateNumericValue(Math.round(h * 3600000));
})(source, map, log, target);

// ---------- PART H: field map -> percent_complete (Adaptive "Schedule % Complete") ----------
// Whole number, 0-100 ("Validate Percent Complete" only rejects values outside 0-100). Blank = leave as is.
// SEND_TO_PARENTS = true: every task gets Adaptive's value (parents too), so the project % does not depend on
// ServiceNow re-calculating parents. false = bottom-level tasks only.
answer = (function transformEntry(source) {
    var SEND_TO_PARENTS = true;   // ✏️ true = parents get Adaptive's value too (the project then rolls up from them)
    var v = parseFloat(source.getValue('u_schedule___complete'));
    if (isNaN(v)) return '';
    if (SEND_TO_PARENTS) return String(Math.max(0, Math.min(100, Math.round(v))));
    var kids = new GlideRecord(source.getTableName());                   // children of this task in the same load
    kids.addQuery('sys_import_set', source.getValue('sys_import_set'));
    kids.addQuery('u_parent_correlation_id', source.getValue('u_correlation_id'));
    kids.setLimit(1);
    kids.query();
    if (kids.hasNext()) return '';                                        // parent task: ServiceNow calculates it
    return String(Math.max(0, Math.min(100, Math.round(v))));
})(source);

// ---------- PART I: onBefore (Order 400) - Adaptive task "Resources" -> Additional assignee list ----------
// Staging column "Resource Emails" (comma separated, filled by the tasks data source, TASK_RESOURCES = true);
// when it is empty this script asks Adaptive itself for the task's resources (one small call per task).
// Each email -> a ServiceNow user (email; same mailbox on another domain; unique active name is not available here).
// Assigned to is cleared (Adaptive "Owner" is the project manager, not the task's person) - CLEAR_ASSIGNED_TO.
(function runTransformScript(source, map, log, target) {
    var CLEAR_ASSIGNED_TO = true;
    if (CLEAR_ASSIGNED_TO) target.assigned_to = '';
    var raw = (source.getValue('u_resource_emails') || '').toLowerCase();
    if (raw == 'undefined') raw = '';
    if (!raw) {                                    // staging column empty: ask Adaptive for this task's resources
        try {
            var r = new sn_ws.RESTMessageV2();
            r.setHttpMethod('POST');
            r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + '/data/query');
            r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
            r.setRequestHeader('Content-Type', 'application/json');
            var tid = (source.getValue('u_correlation_id') || '').replace('ADAPTIVE:', '');
            r.setRequestBody(JSON.stringify({ q: "SELECT Resource.Email FROM RegularResourceLink WHERE WorkItem = '" + tid + "'", paging: { from: 0, limit: 100 } }));
            var res = r.execute();
            if (res.getStatusCode() == 200) {
                var list = [];
                (JSON.parse(res.getBody()).entities || []).forEach(function (l) {
                    var em = l.Resource && l.Resource.Email ? String(l.Resource.Email).toLowerCase() : '';
                    if (em && list.indexOf(em) < 0) list.push(em);
                });
                raw = list.join(',');
            } else log.warn('Adaptive ' + res.getStatusCode() + ' reading resources of ' + source.u_name);
        } catch (err) { log.warn('Task resources not read for ' + source.u_name + ': ' + err); }
    }
    if (!raw) { target.additional_assignee_list = ''; return; }
    var ids = [], missing = [];
    raw.split(',').forEach(function (em) {
        em = em.trim();
        if (!em) return;
        var u = new GlideRecord('sys_user');
        if ((u.addQuery('email', em), u.orderByDesc('active'), u.setLimit(1), u.query(), u.next())) { ids.push(u.getUniqueValue()); return; }
        u = new GlideRecord('sys_user');
        u.addQuery('email', 'STARTSWITH', em.split('@')[0] + '@');
        u.addQuery('active', true);
        u.query();
        if (u.getRowCount() == 1 && u.next()) ids.push(u.getUniqueValue());
        else missing.push(em);
    });
    target.additional_assignee_list = ids.join(',');
    if (missing.length) log.warn('No ServiceNow user for task resource(s) ' + missing.join(', ') + ' on ' + source.u_name);
})(source, map, log, target);

// ---------- PART J: field map -> expense_type (Expense type) from Adaptive task "Funding Type" ----------
// Staging column "Funding Type" (Capex / Opex). Matched to the Expense type choices by label or value (any case).
// Use source script = true, Choice action = ignore. Blank / no match -> left as is (logged).
answer = (function transformEntry(source) {
    var v = (source.getValue('u_funding_type') || '').trim();
    if (!v || v == 'undefined') v = (source.getValue('u_task_funding_type') || '').trim();   // custom Task Funding Type
    if (!v || v == 'undefined') return '';
    var c = new GlideRecord('sys_choice');
    c.addQuery('name', 'IN', 'pm_project_task,planned_task,task');
    c.addQuery('element', 'expense_type');
    c.addQuery('inactive', false);
    c.query();
    while (c.next())
        if ((c.getValue('label') || '').toLowerCase() == v.toLowerCase() || (c.getValue('value') || '').toLowerCase() == v.toLowerCase())
            return c.getValue('value');
    log.warn('Expense type: no choice matches Adaptive Funding Type "' + v + '" on ' + source.u_name);
    return '';
})(source);

// ---------- PART K: field map -> work_start (Actual start), Use source script, Date format yyyy-MM-dd ----------
// Replaces the direct map u_actual_start_date -> work_start. Adaptive often has NO actual start on a Completed /
// Cancelled task (only an actual end). ServiceNow then calculates one backwards over the project schedule and refuses
// the task ("Set Close Data On Inactive": schedule_has_more_than_three_consecutive_weeks_as_holidays). So for a closed
// task without an actual start, send the planned start (never after the actual end). Open tasks: unchanged.
answer = (function transformEntry(source) {
    var a = (source.getValue('u_actual_start_date') || '').substring(0, 10);
    if (a) return a;
    var st = (source.u_task_state + '').toLowerCase().trim();
    if (st != 'completed' && st != 'cancelled') return '';
    var end = (source.getValue('u_actual_end_date') || '').substring(0, 10);
    var plan = (source.getValue('u_start_date') || '').substring(0, 10);
    if (plan && end && plan > end) return end;
    return plan || end;
})(source);
