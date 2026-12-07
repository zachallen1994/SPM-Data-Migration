// Background Script (CHANGES DATA - DRY_RUN first): delete migrated resource assignments that sit on PROJECT TASKS,
// keeping the project-level ones (one per person per project = Adaptive "Total Project Assignment").
// Why: Adaptive links people at project level (total hours) AND per task (task hours). Loading both makes Resource
// Management count the hours twice. Business rules ON, so the allocations of the deleted rows are removed too.
// Step 1 DRY_RUN = true -> counts. Step 2 DRY_RUN = false -> deletes MAX per run; run again until "left: 0".
// Run several copies at once with SHARD ('0-3', '4-7', '8-b', 'c-f').
var DRY_RUN = true;          // ✏️ false = delete
var MAX = 2000;              // ✏️ per run
var SHARD = '';              // ✏️ '' = all
var KEEP_ORPHANS = true;     // ✏️ true = keep a task-level row when that person has NO project-level row on the project (review the 'ONLY ON TASKS' lines; false = delete those too)
var TABLE = 'sn_plng_att_core_resource_assignment';
// RUN IN THE TABLE'S SCOPE: the table refuses deletes from Global ("cross-scope access policy").
// Scripts - Background: set "in scope" = SPM Planning Attributes Core (sn_plng_att_core). Fix script: create it with the
// application picker on that application. gs.print does not exist in a scoped script, so out() falls back to gs.info.
function out(m) { try { gs.print(m); } catch (e) { gs.info(m); } }

var a = new GlideRecord(TABLE);
a.addQuery('task.sys_class_name', 'pm_project_task');
a.addQuery('task.correlation_id', 'STARTSWITH', 'ADAPTIVE:');
if (SHARD) {
    var lo = SHARD.charAt(0), hi = { '3': '4', '7': '8', 'b': 'c', 'f': '' }[SHARD.charAt(2)];
    a.addQuery('sys_id', '>=', lo);
    if (hi) a.addQuery('sys_id', '<', hi);
}
a.query();
var total = a.getRowCount(), n = 0, failed = 0, orphans = 0, cache = {};
function hasProjectRow(user, project) {          // same person already on the PROJECT itself?
    var k = user + project;
    if (!cache.hasOwnProperty(k)) {
        var p = new GlideRecord(TABLE); p.addQuery('task', project); p.addQuery('user_resource', user); p.setLimit(1); p.query();
        cache[k] = p.hasNext();
    }
    return cache[k];
}
while (a.next() && n < MAX) {
    var proj = a.task.top_task + '';
    if (!hasProjectRow(a.getValue('user_resource'), proj)) {
        orphans++;
        if (orphans <= 10) out('ONLY ON TASKS (no project-level row): ' + a.getDisplayValue('user_resource') + ' | ' + a.task.top_task.getDisplayValue() + ' | ' + a.getDisplayValue('task'));
        if (KEEP_ORPHANS) continue;
    }
    n++;
    if (n <= 10) out((DRY_RUN ? 'would delete ' : 'delete ') + a.getValue('number') + ' | ' + a.getDisplayValue('user_resource') + ' | ' + a.getDisplayValue('task'));
    if (!DRY_RUN && !a.deleteRecord()) failed++;
}
out((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify({ taskLevelFound: total, processed: n, onlyOnTasksKept: KEEP_ORPHANS ? orphans : 0, onlyOnTasksDeleted: KEEP_ORPHANS ? 0 : orphans, failed: failed, left: total - n - (KEEP_ORPHANS ? orphans : 0) }) + (total - n - (KEEP_ORPHANS ? orphans : 0) > 0 && !DRY_RUN ? ' -> run again' : ''));
