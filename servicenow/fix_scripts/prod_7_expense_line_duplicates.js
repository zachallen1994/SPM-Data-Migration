// PROD FIX SCRIPT 7 - duplicate time card expense lines (proven in DEV 12-17 on Sawmill PRJ0010215: 282 duplicates,
// Actual cost 494,195.93 -> 466,170.93, verify MATCH, 168/168 tasks). Run with "Proceed in Background".
// 1st: DRY_RUN true, PROJECTS = ['PRJ0010360'] (bioMerieux)  2nd: DRY_RUN false, same project - check its Actual cost
// 3rd: PROJECTS = [], one record per SHARD ('0-3', '4-7', '8-b', 'c-f') run in parallel, MAX_PROJECTS 2000.
// Fix / Background Script (CHANGES DATA - DRY_RUN first): FAST removal of duplicate time card expense lines.
// Why fast: the normal cleanup took ~50 s per duplicate (DEV 12-17: 33,186 business rules, 1 h 52 min of rule time),
// because every delete re-runs the actual-cost roll-ups over the whole project. Here:
//   Phase 1  delete each duplicate original + its project copy with business rules OFF (no roll-up per delete)
//   Phase 2  re-trigger the roll-up ONCE per affected cost plan and once per affected task: one remaining Processed
//            line on it is flipped Processed -> Pending -> Processed with rules ON (the same flip that recalculated
//            PO VM-1 in DEV). That recalculates the cost plan, the task (and its parents) and the project.
// Duplicate = same time card + same date + same amount (amount != 0), Base expense empty; the OLDEST is kept.
// Run per project first; check the project's Actual cost and run expense_line_verify.js (projectDiff 0, taskDiff 0).
// Several copies can run at the same time on different projects (PROJECT list or SHARD on the project sys_id).
var DRY_RUN = true;                   // ✏️ false = change data
var PROJECTS = ['PRJ0010360'];        // ✏️ project numbers; [] = every Adaptive project (use SHARD / MAX_PROJECTS)
var SHARD = '';                       // ✏️ with PROJECTS = []: '0-3', '4-7', '8-b', 'c-f' (project sys_id) for parallel runs
var TASK_ROLLUPS = true;              // ✏️ false = recalc only the PROJECT Actual cost (1 roll-up per project, much faster);
                                      //    task-level actuals stay as they are until a later run with true
var CREATOR_ID = 'ALLE0539';        // ✏️ only lines created by this user (the migration) are compared and deleted; '' = any creator
var MAX_PROJECTS = 2000;                // ✏️ projects per run when PROJECTS = []; run again (done projects find 0 duplicates)

function choice(label) {
    var c = new GlideRecord('sys_choice'); c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query();
    return c.next() ? c.getValue('value') : '';
}
var PROCESSED = choice('Processed'), PENDING = choice('Pending');
var projects = [];
var p = new GlideRecord('pm_project');
if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(','));
else {
    p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
    if (SHARD) { var hex = '0123456789abcdef', hi = hex.indexOf(SHARD.charAt(2)) + 1; p.addQuery('sys_id', '>=', SHARD.charAt(0)); if (hi < 16) p.addQuery('sys_id', '<', hex.charAt(hi)); }
}
p.query();
while (p.next()) projects.push({ id: p.getUniqueValue(), num: p.getValue('number') });
var evidence = [];
var total = { projects: 0, projectsWithDuplicates: 0, duplicates: 0, copies: 0, amount: 0, recalcPlans: 0, recalcTasks: 0, seconds: 0 };
var start = new Date().getTime();
if (!PROCESSED || !PENDING) { gs.print('STOP: state choices not found'); projects = []; }

for (var i = 0; i < projects.length; i++) {
    var pj = projects[i];
    if (!PROJECTS.length && total.projectsWithDuplicates >= MAX_PROJECTS) break;
    total.projects++;
    // ---- find duplicates ----
    var q = new GlideRecord('fm_expense_line');
    q.addQuery('time_card.top_task', pj.id); q.addNotNullQuery('time_card'); q.addNullQuery('base_expense'); q.addQuery('state', PROCESSED);
    if (CREATOR_ID) q.addQuery('sys_created_by', CREATOR_ID);
    q.orderBy('time_card'); q.orderBy('sys_created_on'); q.query();
    var seen = {}, dups = [];
    while (q.next()) {
        var amt = parseFloat(q.getValue('amount')) || 0; if (!amt) continue;
        // duplicate = SAME time card + SAME task + SAME date + SAME amount (one card processed twice); the OLDEST stays
        var key = q.getValue('time_card') + '|' + q.getValue('task') + '|' + q.getValue('date') + '|' + amt.toFixed(2);
        var me = { id: q.getUniqueValue(), num: q.getValue('number'), created: q.getValue('sys_created_on') };
        if (seen[key]) {
            dups.push({ id: me.id, task: q.getValue('task'), plan: q.getValue('cost_plan'), amt: amt });
            if (evidence.length < 30) evidence.push(pj.num + ' | card ' + q.time_card.getDisplayValue() + ' ' + q.time_card.user.getDisplayValue() +
                ' week ' + q.time_card.week_starts_on + ' ' + q.time_card.total + ' h | ' + q.getValue('date') + ' ' + amt.toFixed(2) +
                ' | KEEP ' + seen[key].num + ' (' + seen[key].created + ') | DELETE ' + me.num + ' (' + me.created + ')');
        } else seen[key] = me;
    }
    if (!dups.length) continue;
    total.projectsWithDuplicates++;
    var plans = {}, tasks = {}, amount = 0, copies = 0;
    // ---- phase 1: delete with rules off ----
    dups.forEach(function (d) {
        amount += d.amt; if (d.plan) plans[d.plan] = true; if (d.task) tasks[d.task] = true;
        var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', d.id); cp.query();
        while (cp.next()) {
            copies++; if (cp.getValue('cost_plan')) plans[cp.getValue('cost_plan')] = true; if (cp.getValue('task')) tasks[cp.getValue('task')] = true;
            if (!DRY_RUN) { cp.setWorkflow(false); cp.deleteRecord(); }
        }
        if (!DRY_RUN) { var del = new GlideRecord('fm_expense_line'); if (del.get(d.id)) { del.setWorkflow(false); del.deleteRecord(); } }
    });
    // ---- phase 2: one roll-up per cost plan, then per task not yet covered ----
    var done = {}, rp = 0, rt = 0;
    function flipOne(field, id) {
        var l = new GlideRecord('fm_expense_line'); l.addQuery(field, id); l.addQuery('state', PROCESSED); l.setLimit(1); l.query();
        if (!l.next()) return false;
        if (!DRY_RUN) { l.setValue('state', PENDING); l.update(); l.setValue('state', PROCESSED); l.update(); }
        done[l.getValue('task')] = true;
        return true;
    }
    if (TASK_ROLLUPS) {
        Object.keys(plans).forEach(function (id) { if (flipOne('cost_plan', id)) rp++; });
        Object.keys(tasks).forEach(function (id) { if (!done[id] && flipOne('task', id)) rt++; });
    } else if (flipOne('task', pj.id)) rt++;          // one line on the project itself -> project Actual cost only
    total.duplicates += dups.length; total.copies += copies; total.amount += amount; total.recalcPlans += rp; total.recalcTasks += rt;
    gs.print(pj.num + ': duplicates ' + dups.length + ' | copies ' + copies + ' | amount ' + Math.round(amount * 100) / 100 +
        ' | roll-ups: plans ' + rp + ', tasks ' + rt + ' | ' + Math.round((new Date().getTime() - start) / 1000) + ' s so far');
}
total.amount = Math.round(total.amount * 100) / 100; total.seconds = Math.round((new Date().getTime() - start) / 1000);
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(total));
gs.print('Evidence - first 30 duplicates (check a few in the UI before the real run): ');
evidence.forEach(function (e) { gs.print('  ' + e); });
gs.print('amount = labor overstatement removed from each project actual cost (and again at task level).');
