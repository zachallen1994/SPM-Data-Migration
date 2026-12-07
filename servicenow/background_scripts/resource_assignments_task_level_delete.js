// Background Script (CHANGES DATA - DRY_RUN first): delete migrated resource assignments that sit on PROJECT TASKS,
// keeping the project-level ones (one per person per project = Adaptive "Total Project Assignment").
// Why: Adaptive links people at project level (total hours) AND per task (task hours). Loading both makes Resource
// Management count the hours twice. Business rules ON, so the allocations of the deleted rows are removed too.
// Step 1 DRY_RUN = true -> counts. Step 2 DRY_RUN = false -> deletes MAX per run; run again until "left: 0".
// Run several copies at once with SHARD ('0-3', '4-7', '8-b', 'c-f').
var DRY_RUN = true;          // ✏️ false = delete
var MAX = 2000;              // ✏️ per run
var SHARD = '';              // ✏️ '' = all
var TABLE = 'sn_plng_att_core_resource_assignment';

var a = new GlideRecord(TABLE);
a.addQuery('task.sys_class_name', 'pm_project_task');
a.addQuery('task.correlation_id', 'STARTSWITH', 'ADAPTIVE:');
if (SHARD) {
    var lo = SHARD.charAt(0), hi = { '3': '4', '7': '8', 'b': 'c', 'f': '' }[SHARD.charAt(2)];
    a.addQuery('sys_id', '>=', lo);
    if (hi) a.addQuery('sys_id', '<', hi);
}
a.query();
var total = a.getRowCount(), n = 0, failed = 0;
while (a.next() && n < MAX) {
    n++;
    if (n <= 10) gs.print((DRY_RUN ? 'would delete ' : 'delete ') + a.getValue('number') + ' | ' + a.getDisplayValue('user_resource') + ' | ' + a.getDisplayValue('task'));
    if (!DRY_RUN && !a.deleteRecord()) failed++;
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify({ taskLevelFound: total, processed: n, failed: failed, left: total - n }) + (total - n > 0 && !DRY_RUN ? ' -> run again' : ''));
