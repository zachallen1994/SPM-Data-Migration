// Background / Fix Script (CHANGES DATA - DRY_RUN first): ONE pass over project tasks that sets
//   1. sub_tree_root = the project (top_task)                 - time sheet portal shows the project from it
//   2. u_bsmh_phase   = name of the ancestor DIRECTLY UNDER THE PROJECT (the phase), the task's own name if it is that
// Replaces the two implementation scripts "Update sub_tree_root on project tasks" + "bsmh phase update" (same result,
// one update per task instead of two). The phase is found by walking up the parents to the task whose parent is the
// project - so it does not depend on level numbers (DEV: phases at level 2; TEST / PROD: level 1).
// Business rules ON. Only tasks where either field is empty or different are updated; safe to re-run.
// Run several copies at once with SHARD ('0-3', '4-7', '8-b', 'c-f'), MAX per run; run again until "left: 0".
var DRY_RUN = true;          // ✏️ false = update
var PROJECTS = [];           // ✏️ test first, e.g. ['PRJ0010293']; [] = all
var MAX = 2000;              // ✏️ per run
var SHARD = '';              // ✏️ '' = all
var PHASE_FIELD = 'u_bsmh_phase';

var probe = new GlideRecord('pm_project_task');
if (!probe.isValidField(PHASE_FIELD) || !probe.isValidField('sub_tree_root')) {
    gs.print('STOP: field ' + PHASE_FIELD + ' or sub_tree_root not on pm_project_task');
} else {
    var phaseOf = {};                                  // task sys_id -> phase name (cache)
    function phase(t) {                                // t = GlideRecord of a task
        var id = t.getUniqueValue(), project = t.getValue('top_task'), chain = [], cur = t, guard = 0;
        while (cur && guard++ < 50) {
            var cid = cur.getUniqueValue();
            if (phaseOf.hasOwnProperty(cid)) { var p0 = phaseOf[cid]; chain.forEach(function (c) { phaseOf[c] = p0; }); return p0; }
            chain.push(cid);
            var parent = cur.getValue('parent');
            if (!parent || parent == project) {        // cur sits directly under the project = the phase
                var name = cur.getValue('short_description') || '';
                chain.forEach(function (c) { phaseOf[c] = name; });
                return name;
            }
            var next = new GlideRecord('pm_project_task');
            if (!next.get(parent)) break;              // parent is not a task (e.g. the project itself under another id)
            cur = next;
        }
        return '';
    }
    var gr = new GlideRecord('pm_project_task');
    gr.addNotNullQuery('top_task');
    if (PROJECTS.length) gr.addQuery('top_task.number', 'IN', PROJECTS.join(','));
    if (SHARD) {
        var lo = SHARD.charAt(0), hi = { '3': '4', '7': '8', 'b': 'c', 'f': '' }[SHARD.charAt(2)];
        gr.addQuery('sys_id', '>=', lo);
        if (hi) gr.addQuery('sys_id', '<', hi);
    }
    gr.orderBy('top_task');
    gr.query();
    var c = { checked: 0, alreadyRight: 0, updated: 0, wouldUpdate: 0, failed: 0, left: 0 }, start = new Date().getTime();
    while (gr.next()) {
        c.checked++;
        var root = gr.getValue('top_task'), ph = phase(gr);
        if (gr.getValue('sub_tree_root') == root && (gr.getValue(PHASE_FIELD) || '') == ph) { c.alreadyRight++; continue; }
        if (c.updated + c.wouldUpdate >= MAX) { c.left++; continue; }
        if (DRY_RUN) {
            c.wouldUpdate++;
            if (c.wouldUpdate <= 15) gs.print('would set ' + gr.getValue('number') + ' "' + gr.getValue('short_description') + '" | level ' +
                gr.getValue('level') + ' | phase "' + ph + '" | root ' + gr.getDisplayValue('top_task'));
            continue;
        }
        gr.setValue('sub_tree_root', root);
        gr.setValue(PHASE_FIELD, ph);
        if (gr.update()) c.updated++; else c.failed++;
    }
    c.seconds = Math.round((new Date().getTime() - start) / 1000);
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
}
