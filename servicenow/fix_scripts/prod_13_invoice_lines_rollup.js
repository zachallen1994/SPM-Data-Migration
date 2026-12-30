// PROD FIX SCRIPT 13 - run right AFTER the invoice transform (moved invoice lines do not roll up to their new plan).
// Background / Fix Script (CHANGES DATA - DRY_RUN first): recalculate the ACTUAL COST of cost plans after invoice
// expense lines were MOVED to another cost plan (12-16: invoices re-transformed onto their PO cost plans).
// Why: ServiceNow rolls an expense line up to its cost plan when the line's STATE changes to Processed - not when its
// cost_plan changes. Moved lines left the old plan's actual cost too high and the new (PO) plan at 0.
// Proven by hand on DEV (EXP1754132, PO VM-1): Processed -> Pending -> Processed set the PO plan's actual to 18,000.
// What it does: for every cost plan holding migrated invoice lines, compares the plan's Total actual cost with the sum
// of its Processed lines; where they differ, flips each of that plan's lines Pending -> Processed (business rules ON).
// Old budget-line plans with NO lines keep their stale actual cost - they are deleted afterwards (no lines = safe).
// Run AFTER the invoice re-transform. Idempotent: plans that already match are skipped.
var DRY_RUN = true;            // ✏️ false = update
var PROJECT = '';              // ✏️ one project: number or exact name; '' = every project with migrated invoice lines
var LIMIT = 200;               // ✏️ cost plans to fix per run: test 5, then e.g. 2000; run again until "left: 0"
var CREATOR_ID = 'ALLE0539';   // migration user
var FORCE = false;             // ✏️ true = flip the invoice lines of EVERY plan, even plans that already match (when the
                               //    PROJECT's Actual cost is missing the invoices although the plans are right)

function choice(label) {
    var c = new GlideRecord('sys_choice');
    c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query();
    return c.next() ? c.getValue('value') : '';
}
var PROCESSED = choice('Processed'), PENDING = choice('Pending');
if (!PROCESSED || !PENDING) gs.print('STOP: fm_expense_line state choices Processed / Pending not found (' + PROCESSED + ' / ' + PENDING + ')');
else {
    var projectId = '';
    if (PROJECT) {
        var pj = new GlideRecord('pm_project');
        if (pj.get('number', PROJECT) || pj.get('short_description', PROJECT)) projectId = pj.getUniqueValue();
        else gs.print('STOP: project "' + PROJECT + '" not found');
    }
    if (!PROJECT || projectId) {
        // sum of Processed migrated invoice lines per cost plan
        var sums = {}, ga = new GlideAggregate('fm_expense_line');
        ga.addQuery('short_description', 'STARTSWITH', 'Adaptive invoice');
        ga.addQuery('sys_created_by', CREATOR_ID);
        ga.addQuery('state', PROCESSED);
        ga.addNotNullQuery('cost_plan');
        if (projectId) ga.addQuery('task', projectId);
        ga.addAggregate('SUM', 'amount');
        ga.groupBy('cost_plan');
        ga.query();
        while (ga.next()) sums[ga.getValue('cost_plan')] = parseFloat(ga.getAggregate('SUM', 'amount')) || 0;

        var c = { plans: 0, alreadyOk: 0, wouldFix: 0, fixed: 0, stillWrong: 0, linesFlipped: 0, left: 0 }, wrong = [];
        Object.keys(sums).forEach(function (planId) {
            c.plans++;
            var p = new GlideRecord('cost_plan'); if (!p.get(planId)) return;
            // only invoice lines are compared; a plan that also holds other (e.g. labor) lines is compared as >= invoice sum
            var actual = parseFloat(p.getValue('actual_cost_default_currency')) || 0;
            var other = new GlideAggregate('fm_expense_line');
            other.addQuery('cost_plan', planId); other.addQuery('state', PROCESSED);
            other.addQuery('short_description', 'NOT LIKE', 'Adaptive invoice%');
            other.addAggregate('SUM', 'amount'); other.query();
            var otherSum = other.next() ? (parseFloat(other.getAggregate('SUM', 'amount')) || 0) : 0;
            var expected = Math.round((sums[planId] + otherSum) * 100) / 100;
            if (!FORCE && Math.abs(actual - expected) < 0.01) { c.alreadyOk++; return; }
            if (c.fixed + c.wouldFix + c.stillWrong >= LIMIT) { c.left++; return; }
            if (DRY_RUN) { c.wouldFix++; if (c.wouldFix <= 15) gs.print('would fix | ' + p.task.number + ' | ' + p.getValue('name') + ' | actual ' + actual + ' -> ' + expected); return; }
            var l = new GlideRecord('fm_expense_line');
            l.addQuery('cost_plan', planId); l.addQuery('state', PROCESSED);
            l.addQuery('short_description', 'STARTSWITH', 'Adaptive invoice'); l.addQuery('sys_created_by', CREATOR_ID);
            l.query();
            while (l.next()) {
                l.setValue('state', PENDING); l.update();
                l.setValue('state', PROCESSED); l.update();
                c.linesFlipped++;
            }
            var chk = new GlideRecord('cost_plan'); chk.get(planId);
            var now = parseFloat(chk.getValue('actual_cost_default_currency')) || 0;
            if (Math.abs(now - expected) < 0.01) c.fixed++;
            else { c.stillWrong++; if (wrong.length < 15) wrong.push(p.task.number + ' ' + p.getValue('name') + ': ' + now + ' (expected ' + expected + ')'); }
        });
        gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
        if (wrong.length) gs.print('Still wrong after the flip: ' + wrong.join(' | '));
    }
}
