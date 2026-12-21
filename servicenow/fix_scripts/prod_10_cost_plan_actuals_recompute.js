// PROD FIX SCRIPT 10 - LAST STEP: cost plan Total actual cost + monthly breakdowns recomputed from their lines
// (proven in DEV on Sawmill 12-17: MATCH). Run once, after Fix A (invoices on POs) and fix scripts 7 and 9.
// DRY_RUN true first (lists plans that would change), then false. Proceed in Background.
// Fix / Background Script (CHANGES DATA - DRY_RUN first): set each cost plan's TOTAL ACTUAL COST and its MONTHLY
// BREAKDOWN actuals from its lines.
// Why: cost plan actuals are RUNNING totals (each change adds / subtracts, never recomputed). Moves and deletes made them
// wrong (DEV Sawmill Resource_Internal_Capex: 448,024.43 shown, lines 24,267; its breakdowns still summed 448,024.43).
// Value: Processed lines on the plan that sit ON THE PROJECT (invoices, project copies of task labor, labor booked on the
// project) - same basis as the project's Actual cost, so the sum of the plan actuals = project Actual cost (MATCH).
// Breakdown actual = those lines grouped by the fiscal MONTH of their date; a breakdown with no lines -> 0.
// Rules OFF for the writes. Lines in months that have no breakdown are reported (not added).
var DRY_RUN = true;                    // ✏️ false = update
var PROJECTS = [];         // ✏️ project numbers; [] = every Adaptive project
var FIELD = 'actual_cost_default_currency';   // cost plan "Total actual cost"
var B_FIELD = 'actual';                       // cost_plan_breakdown "Actual"

var fpCache = {};
function periodOf(date) {                     // fiscal month containing the date (noon: periods are stored in UTC)
    if (!date) return '';
    date = date.substring(0, 10);
    if (fpCache.hasOwnProperty(date)) return fpCache[date];
    var f = new GlideRecord('fiscal_period'); f.addQuery('fiscal_type', 'month');
    f.addQuery('fiscal_start_date_time', '<=', date + ' 12:00:00'); f.addQuery('fiscal_end_date_time', '>=', date + ' 12:00:00');
    f.setLimit(1); f.query();
    return (fpCache[date] = f.next() ? f.getUniqueValue() : '');
}
function r2(x) { return Math.round(x * 100) / 100; }

var p = new GlideRecord('pm_project');
if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(',')); else p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
p.query();
var c = { projects: 0, plans: 0, plansOk: 0, plansChanged: 0, breakdownsChanged: 0, projectsMatch: 0, projectsDifferent: 0 };
while (p.next()) {
    c.projects++;
    var projActual = parseFloat(p.getValue('work_cost')) || 0, planSum = 0;
    var cp = new GlideRecord('cost_plan'); cp.addQuery('task', p.getUniqueValue()); cp.query();
    while (cp.next()) {
        c.plans++;
        var l = new GlideRecord('fm_expense_line'); l.addQuery('cost_plan', cp.getUniqueValue()); l.addQuery('task', p.getUniqueValue()); l.query();
        var sum = 0, byPeriod = {}, noPeriod = 0;
        while (l.next()) {
            if (l.getDisplayValue('state') != 'Processed') continue;
            var amt = parseFloat(l.getValue('amount')) || 0; sum += amt;
            var fp = periodOf(l.getValue('date'));
            if (fp) byPeriod[fp] = (byPeriod[fp] || 0) + amt; else noPeriod += amt;
        }
        sum = r2(sum); planSum += sum;
        var now = parseFloat(cp.getValue(FIELD)) || 0;
        var b = new GlideRecord('cost_plan_breakdown'), bChanged = 0, missing = noPeriod, seen = {};
        b.addQuery('cost_plan', cp.getUniqueValue()); b.query();
        while (b.next()) {
            var fpId = b.getValue('fiscal_period'); seen[fpId] = true;
            var want = r2(byPeriod[fpId] || 0), had = parseFloat(b.getValue(B_FIELD)) || 0;
            if (Math.abs(want - had) < 0.01) continue;
            bChanged++;
            if (!DRY_RUN) { b.setWorkflow(false); b.setValue(B_FIELD, want); b.update(); }
        }
        Object.keys(byPeriod).forEach(function (id) { if (!seen[id]) missing += byPeriod[id]; });
        if (missing) gs.print('   WARNING ' + p.getValue('number') + ' ' + cp.getValue('name') + ': ' + r2(missing) + ' of lines fall in months with no breakdown (not added)');
        c.breakdownsChanged += bChanged;
        var totalOff = Math.abs(now - sum) >= 0.01;
        if (!totalOff && !bChanged) { c.plansOk++; continue; }
        c.plansChanged++;
        gs.print(p.getValue('number') + ' | ' + cp.getValue('name') + ' | total ' + now + ' -> ' + sum + ' | monthly breakdowns changed ' + bChanged);
        if (!DRY_RUN && totalOff) { cp.setWorkflow(false); cp.setValue(FIELD, sum); cp.update(); }
    }
    var match = Math.abs(projActual - planSum) < 0.02;
    if (match) c.projectsMatch++; else c.projectsDifferent++;
    gs.print(p.getValue('number') + ': project Actual cost ' + projActual + ' | sum of plan actuals ' + r2(planSum) + (match ? ' | MATCH' : ' | DIFFERENT'));
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
