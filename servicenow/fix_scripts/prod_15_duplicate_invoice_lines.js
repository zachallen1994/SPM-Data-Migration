// FIX SCRIPT 15 - "MIG Delete duplicate invoice lines" (CHANGES DATA - DRY_RUN first)
// Deletes only the EXTRA copies of migrated invoice expense lines: same project + same short description
// ("Adaptive invoice <no> (PO <po>) - <vendor>...") + same amount. Keeps one copy of each invoice.
// Why: invoice loads before the 12-15 fix (description cut to the field length) inserted a new copy on every re-run.
// Later loads update ONE copy, so the old extra copies stay and double the actuals (TEST 12-31: Project Voyager).
// Much faster than deleting every invoice line and reloading: only the extras are touched, deleted with business rules
// OFF, then one line per affected cost plan is flipped Pending -> Processed (rules ON) so the plan rolls up again.
// Copies with a DIFFERENT amount are kept and listed (could be split lines in Adaptive - check by hand).
// Also a CHECK: in PROD run it with DRY_RUN = true - "groups": 0 means there is nothing to do.
// Run after the invoice transform, BEFORE "Expense Line Re-Process" and "Recalculate cost plan actuals".
var DRY_RUN = true;            // false = delete
var PROJECT = '';              // one project: number or exact name; '' = every project
var LIMIT = 5000;              // duplicate groups per run; run again until "left": 0
var CREATOR_ID = 'ALLE0539';   // migration user
var ALL_CREATORS = false;      // true = also copies created by OTHER users (PROD 12-31: 243 copies from a 12-23 invoice load run as GREE323); oldest copy still kept

function choice(label) {
    var c = new GlideRecord('sys_choice');
    c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query();
    return c.next() ? c.getValue('value') : '';
}
var PROCESSED = choice('Processed'), PENDING = choice('Pending');
var projectId = '';
if (PROJECT) {
    var pj = new GlideRecord('pm_project');
    if (pj.get('number', PROJECT) || pj.get('short_description', PROJECT)) projectId = pj.getUniqueValue();
}
if (PROJECT && !projectId) gs.print('STOP: project "' + PROJECT + '" not found');
else if (!PROCESSED || !PENDING) gs.print('STOP: expense line states Processed / Pending not found');
else {
    var c = { groups: 0, deleted: 0, wouldDelete: 0, keptDiffAmount: 0, plansRolledUp: 0, left: 0 }, diff = [], sample = [], plans = {};
    var ga = new GlideAggregate('fm_expense_line');
    ga.addQuery('short_description', 'STARTSWITH', 'Adaptive invoice');
    if (!ALL_CREATORS) ga.addQuery('sys_created_by', CREATOR_ID);
    if (projectId) ga.addQuery('task', projectId);
    ga.addAggregate('COUNT');
    ga.groupBy('task'); ga.groupBy('short_description');
    ga.addHaving('COUNT', '>', '1');
    ga.query();
    while (ga.next()) {
        if (c.groups >= LIMIT) { c.left++; continue; }
        c.groups++;
        var l = new GlideRecord('fm_expense_line');
        l.addQuery('task', ga.getValue('task'));
        l.addQuery('short_description', ga.getValue('short_description'));
        if (!ALL_CREATORS) l.addQuery('sys_created_by', CREATOR_ID);
        l.orderBy('sys_created_on');
        l.query();
        var keep = null;
        while (l.next()) {
            if (!keep) { keep = { amount: parseFloat(l.getValue('amount')) || 0, plan: l.getValue('cost_plan') }; continue; }
            var amt = parseFloat(l.getValue('amount')) || 0;
            if (Math.abs(amt - keep.amount) > 0.005) {
                c.keptDiffAmount++;
                if (diff.length < 20) diff.push(l.task.number + ' ' + l.getValue('number') + ' ' + amt + ' vs ' + keep.amount);
                continue;
            }
            if (sample.length < 15) sample.push(l.task.number + ' ' + l.getValue('number') + ' ' + amt);
            if (DRY_RUN) { c.wouldDelete++; continue; }
            if (l.getValue('cost_plan')) plans[l.getValue('cost_plan')] = true;
            l.setWorkflow(false);
            l.deleteRecord();
            c.deleted++;
        }
    }
    if (!DRY_RUN) {
        // roll each touched cost plan up again: flip one remaining invoice line Pending -> Processed (business rules ON)
        Object.keys(plans).forEach(function (planId) {
            var f = new GlideRecord('fm_expense_line');
            f.addQuery('cost_plan', planId); f.addQuery('state', PROCESSED);
            f.addQuery('short_description', 'STARTSWITH', 'Adaptive invoice');
            f.setLimit(1); f.query();
            if (f.next()) { f.setValue('state', PENDING); f.update(); f.setValue('state', PROCESSED); f.update(); c.plansRolledUp++; }
        });
    }
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
    gs.print((DRY_RUN ? 'Would delete' : 'Deleted') + ' (first 15): ' + (sample.join(' | ') || '(none)'));
    gs.print('Kept - same description but DIFFERENT amount, check by hand (first 20): ' + (diff.join(' | ') || '(none)'));
}
