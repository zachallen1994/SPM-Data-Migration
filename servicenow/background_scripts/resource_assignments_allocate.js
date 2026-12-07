// Background Script (CHANGES DATA - DRY_RUN first): move migrated resource assignments to "Allocated".
// Business rules stay ON: in ServiceNow resource planning, reaching Allocated is what creates / updates the
// allocation records (weekly hours, capacity). Without the rules the state would change but no allocations exist.
// Steps through STEPS in order (as a person would: confirm, then allocate). Prints the state choices first, and per
// assignment the allocation rows before / after so you can see it worked. Test ONE project first.
var DRY_RUN = true;                       // ✏️
var PROJECTS = [];                        // ✏️ project numbers to test, e.g. ['PRJ0012237']; [] = every migrated Adaptive project
var STEPS = ['Approved'];                 // ✏️ PROD: this table's status choices are Pending / Approved / Unapproved / Unassigned
var MAX = 2000;                           // ✏️ per run (~0.15 s each = ~5 min); run again until "left: 0"
var SHARD = '';                           // ✏️ run several copies at once: '0-3', '4-7', '8-b', 'c-f' (one per copy); '' = all
var TABLE = 'sn_plng_att_core_resource_assignment';
gs.print('resource_assignments_allocate VERSION 2 | ' + (DRY_RUN ? 'DRY RUN' : 'UPDATING'));

// The "Resource status" field: 'state' is empty on these records (checked), so find the field that has the choices
var FIELD = '';
['status', 'resource_status', 'assignment_status', 'state'].forEach(function (f) {
    if (FIELD) return;
    var k = new GlideRecord('sys_choice'); k.addQuery('name', TABLE); k.addQuery('element', f); k.setLimit(1); k.query();
    if (k.hasNext()) FIELD = f;
});
gs.print('status field: ' + (FIELD || 'NOT FOUND - check the dictionary of ' + TABLE));
var labels = {}, c = new GlideRecord('sys_choice');
c.addQuery('name', TABLE); c.addQuery('element', FIELD); c.orderBy('sequence'); c.query();
while (c.next()) { labels[c.getValue('label')] = c.getValue('value'); gs.print('state choice: ' + c.getValue('value') + ' = ' + c.getValue('label')); }
var steps = STEPS.map(function (l) { if (!labels[l]) gs.print('NO state labelled "' + l + '" - fix STEPS'); return labels[l]; });
if (!FIELD || steps.indexOf(undefined) >= 0) { gs.print('Stopped.'); }
else {
    var target = steps[steps.length - 1];
    var allocTable = new GlideRecord('resource_allocation').isValid() ? 'resource_allocation' : '';
    function allocs(id) {
        if (!allocTable) return '?';
        var a = new GlideAggregate(allocTable);
        a.addQuery('resource_plan', id).addOrCondition('assignment', id);
        a.addAggregate('COUNT'); a.query(); a.next();
        return a.getAggregate('COUNT');
    }
    var p = new GlideRecord('pm_project');
    p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
    if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(','));
    if (SHARD) {                                  // projects split by the first character of their sys_id
        var lo = SHARD.charAt(0), hi = { '3': '4', '7': '8', 'b': 'c', 'f': '' }[SHARD.charAt(2)];
        p.addQuery('sys_id', '>=', lo);
        if (hi) p.addQuery('sys_id', '<', hi);
    }
    p.query();
    var done = 0, left = 0;
    while (p.next()) {
        var r = new GlideRecord(TABLE);
        r.addQuery('task', p.getUniqueValue());
        r.addQuery(FIELD, '!=', target);
        r.query();
        while (r.next()) {
            if (MAX && done >= MAX) { left++; continue; }
            done++;
            var before = allocs(r.getUniqueValue());
            if (!DRY_RUN) {
                steps.forEach(function (v) {
                    r.get(r.getUniqueValue());
                    if (r.getValue(FIELD) == v) return;
                    r.setValue(FIELD, v);
                    r.update();
                });
                r.get(r.getUniqueValue());
            }
            gs.print(p.getValue('number') + ' | ' + r.getDisplayValue('user_resource') + ' | status ' + r.getDisplayValue(FIELD) +
                ' | effort ' + r.getValue('effort') + ' | allocations before ' + before + (DRY_RUN ? '' : ' after ' + allocs(r.getUniqueValue())));
        }
    }
    gs.print((DRY_RUN ? 'DRY RUN - would move ' : 'Moved ') + done + ' assignments | left: ' + left);
}
