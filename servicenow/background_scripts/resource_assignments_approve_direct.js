// Background / Fix Script (CHANGES DATA - DRY_RUN first): set migrated resource assignments to Approved.
// Works directly on the assignment table (not project by project), so it also covers assignments on DEMANDS and any
// project the per-project script missed. Picks every assignment created by the migration user that is not Approved.
// Business rules ON. Global scope. MAX per run; run again until "left: 0".
var DRY_RUN = true;                 // ✏️ false = update
var CREATOR_ID = 'ALLE0539';        // ✏️ migration user (Created by)
var MAX = 6000;                     // ✏️ per run
var TABLE = 'sn_plng_att_core_resource_assignment';
var FIELD = 'resource_status', TARGET = 'approved';
var PROJECTS_ONLY = true;           // ✏️ true = only assignments on PROJECTS (pm_project); demands stay Pending

var a = new GlideRecord(TABLE);
a.addQuery('sys_created_by', CREATOR_ID);
a.addQuery(FIELD, '!=', TARGET);
if (PROJECTS_ONLY) a.addQuery('task.sys_class_name', 'pm_project');
a.query();
var total = a.getRowCount(), n = 0, ok = 0, failed = 0, byClass = {}, start = new Date().getTime();
while (a.next() && n < MAX) {
    n++;
    var cls = a.task.sys_class_name + ''; byClass[cls] = (byClass[cls] || 0) + 1;
    if (DRY_RUN) continue;
    a.setValue(FIELD, TARGET);
    if (a.update()) ok++; else failed++;
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify({ notApproved: total, processed: n, updated: ok, failed: failed,
    left: total - n, byParentType: byClass, seconds: Math.round((new Date().getTime() - start) / 1000) }));
