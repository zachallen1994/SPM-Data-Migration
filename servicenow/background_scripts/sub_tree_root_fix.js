// Background / Fix Script (CHANGES DATA - DRY_RUN first): fill sub_tree_root on project tasks where it is empty.
// The time sheet portal shows a task's project from sub_tree_root. Migrated tasks got top_task but not sub_tree_root.
// No sub-projects in use (confirmed), so sub_tree_root = top_task (the project).
// The transforms now set it on load (PART A), so in PROD this is only a safety net.
var DRY_RUN = true;          // ✏️ false = update
var PROJECTS = [];           // ✏️ test first: project numbers, e.g. ['PRJ0010231']; [] = all
var MAX = 2000;              // per run - run again until left: 0
var gr = new GlideRecord('pm_project_task');
gr.addNullQuery('sub_tree_root');
gr.addNotNullQuery('top_task');
if (PROJECTS.length) gr.addQuery('top_task.number', 'IN', PROJECTS.join(','));
gr.query();
var c = { found: gr.getRowCount(), updated: 0, failed: 0 };
var n = 0;
while (gr.next() && n < MAX) {
    n++;
    if (n <= 10) gs.print((DRY_RUN ? 'would set ' : 'set ') + gr.getValue('number') + ' -> ' + gr.getDisplayValue('top_task'));
    if (DRY_RUN) continue;
    gr.setValue('sub_tree_root', gr.getValue('top_task'));
    if (gr.update()) c.updated++; else c.failed++;
}
c.left = c.found - n;
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left > 0 ? ' -> run again' : ''));
