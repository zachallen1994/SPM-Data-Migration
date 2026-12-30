// PROD FIX SCRIPT 3 (CHANGES DATA): delete the OLD budget-line cost plans once the PO cost plans are loaded and the
// invoices have been re-transformed onto their POs. Create TWO fix script records with this code:
//   "MIG 3a Delete old budget cost plans - DRY RUN"  (DRY_RUN = true)
//   "MIG 3b Delete old budget cost plans - RUN"      (DRY_RUN = false)
// Deletes a cost plan ONLY when ALL of these are true:
//   - it is on an Adaptive project / demand (correlation_id starts with ADAPTIVE:)
//   - PO Number (u_po_number) is empty          -> never a PO plan
//   - name does not contain "Resource_" and does not start with "System generated"  -> never a labor / default plan
//   - NO expense line points to it (any state)   -> never takes an invoice or labor line with it
//   - it is REPLACED: a PO plan of the SAME cost type exists, or it is an old monthly plan "<line> yyyy-MM" and the
//     line's own plan "<line>" exists (12-30: one plan per Adaptive line). Run AFTER the budget lines AND invoice loads.
//   - Created by = the migration user (ALLE0539) -> a plan a PERSON created is never deleted. Plans the migration
//     created are deleted even if people edited them since (BSMH confirmed 12-21: POs replace them).
// A plan that still has lines is KEPT and listed (e.g. an invoice without a PO sits on its "<cost type> <yyyy-MM>" plan).
// Scope: the existing property x_mig.adaptive.scope (same as the Adaptive loads): project numbers / names separated by
// ";" -> only those; "all" or empty -> every Adaptive project. Business rules ON (planned cost recalculates).
// Project Funding (Total Budget) is not touched.
var DRY_RUN = true;   // ✏️ false = delete
var CREATOR_ID = 'ALLE0539';   // migration user

var SCOPE = (gs.getProperty('x_mig.adaptive.scope', '') + '').trim();
var ONLY = (!SCOPE || /^all$/i.test(SCOPE) || /^latest$/i.test(SCOPE)) ? [] : SCOPE.split(/\s*;\s*/).filter(function (x) { return x; });
gs.print('Scope: ' + (ONLY.length ? ONLY.join('; ') : 'all Adaptive projects') + (DRY_RUN ? ' | DRY RUN' : ''));
var c = { projects: 0, keptNoReplacement: 0, plansChecked: 0, deleted: 0, wouldDelete: 0, keptHasLines: 0, keptEditedByPeople: 0, plannedRemoved: 0 }, kept = [], edited = [], noPO = [];
['pm_project', 'dmn_demand'].forEach(function (t) {
    var p = new GlideRecord(t); p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:'); p.orderBy('number'); p.query();
    while (p.next()) {
        if (ONLY.length && ONLY.indexOf(p.getValue('number')) < 0 && ONLY.indexOf(p.getValue('short_description')) < 0) continue;
        c.projects++;
        var cp = new GlideRecord('cost_plan');
        cp.addQuery('task', p.getUniqueValue()); cp.addNullQuery('u_po_number');
        cp.addQuery('name', 'DOES NOT CONTAIN', 'Resource_'); cp.addQuery('name', 'NOT LIKE', 'System generated%');
        cp.query();
        while (cp.next()) {
            c.plansChecked++;
            if (cp.getValue('sys_created_by') != CREATOR_ID) {
                c.keptEditedByPeople++; if (edited.length < 50) edited.push(p.getValue('number') + ' ' + cp.getValue('name') + ' (created by ' + cp.getValue('sys_created_by') + ')'); continue; }
            // Replaced when: (a) a PO plan of the SAME cost type exists (the POs are that line's plans), or
            // (b) it is an old monthly plan "<line> yyyy-MM" and the line's own plan "<line>" exists (12-30 naming).
            var po = new GlideRecord('cost_plan'); po.addQuery('task', p.getUniqueValue()); po.addNotNullQuery('u_po_number');
            po.addQuery('resource_type', cp.getValue('resource_type')); po.setLimit(1); po.query();
            var mm = (cp.getValue('name') || '').match(/^(.+) \d{4}-\d{2}$/), line = false;
            if (mm) { var ln = new GlideRecord('cost_plan'); ln.addQuery('task', p.getUniqueValue()); ln.addQuery('name', mm[1]); ln.setLimit(1); ln.query(); line = ln.hasNext(); }
            if (!po.hasNext() && !line) { c.keptNoReplacement++; if (noPO.length < 30) noPO.push(p.getValue('number') + ' ' + cp.getValue('name')); continue; }
            var l = new GlideRecord('fm_expense_line'); l.addQuery('cost_plan', cp.getUniqueValue()); l.setLimit(1); l.query();
            if (l.hasNext()) { c.keptHasLines++; if (kept.length < 30) kept.push(p.getValue('number') + ' ' + cp.getValue('name')); continue; }
            c.plannedRemoved += parseFloat(cp.getValue('cost_default_currency') || cp.getValue('unit_cost')) || 0;
            if (DRY_RUN) { c.wouldDelete++; continue; }
            gs.info('MIGFIX-PLAN deleted ' + cp.getUniqueValue() + ' ' + p.getValue('number') + ' ' + cp.getValue('name') + ' unit cost ' + cp.getValue('unit_cost'));
            if (cp.deleteRecord()) c.deleted++;
        }
    }
});
c.plannedRemoved = Math.round(c.plannedRemoved * 100) / 100;
gs.print(JSON.stringify(c));
gs.print('Kept - still has expense lines (first 30): ' + (kept.join(' | ') || '(none)'));
gs.print('Kept - created by a person (first 50): ' + (edited.join(' | ') || '(none)'));
gs.print('Kept - nothing replaces it yet: no PO of its cost type, no line plan of its name (first 30): ' + (noPO.join(' | ') || '(none)'));
