// Fix / Background Script (CHANGES DATA - DRY_RUN first): set each cost plan's TOTAL ACTUAL COST from its lines.
// Why: cost plan actual is a RUNNING total (each change adds / subtracts, it never recomputes). Moves and deletes made it
// wrong (DEV Sawmill Resource_Internal_Capex: 448,024.43 shown, lines 48,359). Project and task actuals are fine.
// Value: sum of Processed lines on the plan that sit ON THE PROJECT (invoices, project copies of task labor, labor booked
// on the project). Task-level originals are not added again - same basis as the project's Actual cost, so
// sum of the project's cost plan actuals = project Actual cost.
// Rules OFF for the write. Prints the cost plan breakdown fields once so they can be checked.
var DRY_RUN = true;                    // ✏️ false = update
var PROJECTS = ['PRJ0010215'];         // ✏️ project numbers; [] = every Adaptive project
var FIELD = 'actual_cost_default_currency';   // the "Total actual cost" field read by the earlier roll-up checks

var p = new GlideRecord('pm_project');
if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(',')); else p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
p.query();
var c = { projects: 0, plans: 0, ok: 0, changed: 0 }, printedBreakdown = false;
while (p.next()) {
    c.projects++;
    var projActual = parseFloat(p.getValue('work_cost')) || 0, planSum = 0;
    var cp = new GlideRecord('cost_plan'); cp.addQuery('task', p.getUniqueValue()); cp.query();
    while (cp.next()) {
        c.plans++;
        var l = new GlideRecord('fm_expense_line'); l.addQuery('cost_plan', cp.getUniqueValue()); l.addQuery('task', p.getUniqueValue()); l.query();
        var sum = 0;
        while (l.next()) if (l.getDisplayValue('state') == 'Processed') sum += parseFloat(l.getValue('amount')) || 0;
        sum = Math.round(sum * 100) / 100; planSum += sum;
        var now = parseFloat(cp.getValue(FIELD)) || 0;
        if (Math.abs(now - sum) < 0.01) { c.ok++; continue; }
        c.changed++;
        gs.print(p.getValue('number') + ' | ' + cp.getValue('name') + ' | ' + now + ' -> ' + sum);
        if (!DRY_RUN) { cp.setWorkflow(false); cp.setValue(FIELD, sum); cp.update(); }
        if (!printedBreakdown) {
            printedBreakdown = true;
            var b = new GlideRecord('cost_plan_breakdown');
            if (b.isValid()) { b.addQuery('cost_plan', cp.getUniqueValue()); b.setLimit(1); b.query();
                if (b.next()) { var f = b.getFields(), s = [];
                    for (var i = 0; i < f.size(); i++) { var n = f.get(i).getName(); if (/actual|cost|amount/i.test(n)) s.push(n + '=' + b.getValue(n)); }
                    gs.print('Breakdown fields (check, not changed): ' + s.join(' | ')); } }
        }
    }
    gs.print(p.getValue('number') + ': project Actual cost ' + projActual + ' | sum of plan actuals after ' + Math.round(planSum * 100) / 100 +
        (Math.abs(projActual - planSum) < 0.02 ? ' | MATCH' : ' | DIFFERENT'));
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
