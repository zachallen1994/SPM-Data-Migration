// PROD FIX SCRIPT 14 (CHANGES DATA): delete DUPLICATE PO cost plans (same project + same PO Number).
// Why: PO Number (cost_plan.u_po_number) holds 35 characters. Adaptive PO values longer than that were stored cut, so
// the next POs load did not match them and inserted a NEW plan each run (DEV 12-30 Lorain 26082-35074-LOR:
// PO 60100156458 x5, PO 60100157034 x5 -> Planned overstated 20,281.60). The PO transform is fixed (PART G of
// po_cost_plan_transform.js). This removes the copies already created.
// Create TWO fix script records with this code:
//   "MIG 14a Delete duplicate PO cost plans - DRY RUN"  (DRY_RUN = true)
//   "MIG 14b Delete duplicate PO cost plans - RUN"      (DRY_RUN = false)
// Per project + PO Number with more than one plan:
//   KEEP   the oldest copy that has expense lines; if no copy has lines, the oldest copy.
//   DELETE every other copy ONLY when: it has NO expense line (any state) AND Created by = ALLE0539.
//   A second copy that ALSO has lines is kept and listed (move its lines by hand, then re-run).
// Run AFTER the POs load (and the transform fix), before / after invoices - copies with lines are never deleted.
// Scope: property x_mig.adaptive.scope (same as the loads): numbers / names separated by ";" -> only those;
// "all" or empty -> every Adaptive project. Business rules ON (project planned cost recalculates).
// Log tag: MIGFIX-POPLAN. Use "Proceed in Background" for all projects.
var DRY_RUN = true;            // ✏️ false = delete
var CREATOR_ID = 'ALLE0539';   // migration user

var SCOPE = (gs.getProperty('x_mig.adaptive.scope', '') + '').trim();
var ONLY = (!SCOPE || /^all$/i.test(SCOPE) || /^latest$/i.test(SCOPE)) ? [] : SCOPE.split(/\s*;\s*/).filter(function (x) { return x; });
gs.print('Scope: ' + (ONLY.length ? ONLY.join('; ') : 'all Adaptive projects') + (DRY_RUN ? ' | DRY RUN' : ''));
var c = { projects: 0, groups: 0, deleted: 0, wouldDelete: 0, keptHasLines: 0, keptByPerson: 0, plannedRemoved: 0 };
var sample = [], withLines = [], byPerson = [];
function lineCount(id) { var a = new GlideAggregate('fm_expense_line'); a.addQuery('cost_plan', id); a.addAggregate('COUNT'); a.query(); return a.next() ? parseInt(a.getAggregate('COUNT'), 10) : 0; }

['pm_project', 'dmn_demand'].forEach(function (t) {
    var p = new GlideRecord(t); p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:'); p.orderBy('number'); p.query();
    while (p.next()) {
        if (ONLY.length && ONLY.indexOf(p.getValue('number')) < 0 && ONLY.indexOf(p.getValue('short_description')) < 0) continue;
        c.projects++;
        var g = new GlideAggregate('cost_plan');
        g.addQuery('task', p.getUniqueValue()); g.addNotNullQuery('u_po_number');
        g.groupBy('u_po_number'); g.addAggregate('COUNT'); g.query();
        while (g.next()) {
            if (parseInt(g.getAggregate('COUNT'), 10) < 2) continue;
            c.groups++;
            var po = g.getValue('u_po_number'), copies = [];
            var cp = new GlideRecord('cost_plan');
            cp.addQuery('task', p.getUniqueValue()); cp.addQuery('u_po_number', po); cp.orderBy('sys_created_on'); cp.query();
            while (cp.next()) copies.push({ id: cp.getUniqueValue(), by: cp.getValue('sys_created_by'), lines: lineCount(cp.getUniqueValue()),
                cost: parseFloat(cp.getValue('cost_default_currency') || cp.getValue('unit_cost')) || 0, created: cp.getValue('sys_created_on') });
            var keep = copies.filter(function (x) { return x.lines > 0; })[0] || copies[0];
            if (sample.length < 30) sample.push(p.getValue('number') + ' ' + po + ': ' + copies.length + ' copies, keep ' + keep.created);
            copies.forEach(function (x) {
                if (x.id == keep.id) return;
                if (x.lines > 0) { c.keptHasLines++; if (withLines.length < 30) withLines.push(p.getValue('number') + ' ' + po + ' (' + x.lines + ' lines, ' + x.created + ')'); return; }
                if (x.by != CREATOR_ID) { c.keptByPerson++; if (byPerson.length < 30) byPerson.push(p.getValue('number') + ' ' + po + ' (created by ' + x.by + ')'); return; }
                c.plannedRemoved += x.cost;
                if (DRY_RUN) { c.wouldDelete++; return; }
                var d = new GlideRecord('cost_plan');
                if (d.get(x.id)) { gs.info('MIGFIX-POPLAN deleted ' + x.id + ' ' + p.getValue('number') + ' ' + po + ' cost ' + x.cost); if (d.deleteRecord()) c.deleted++; }
            });
        }
    }
});
c.plannedRemoved = Math.round(c.plannedRemoved * 100) / 100;
gs.print(JSON.stringify(c));
gs.print('Duplicate groups (first 30): ' + (sample.join(' | ') || '(none)'));
gs.print('Kept - another copy ALSO has expense lines, move them by hand then re-run (first 30): ' + (withLines.join(' | ') || '(none)'));
gs.print('Kept - created by a person (first 30): ' + (byPerson.join(' | ') || '(none)'));
