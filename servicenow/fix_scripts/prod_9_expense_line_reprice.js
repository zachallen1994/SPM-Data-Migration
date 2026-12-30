// PROD FIX SCRIPT 9 - re-price migrated labor still at the $50 default (proven in DEV on Sawmill 12-17:
// 221 cards -> $49, 39 -> $0 non-billable, verify MATCH). Run AFTER: rate line start dates moved back AND fix script 7
// (duplicates). Proceed in Background. Re-run is safe (only lines still at exactly $50 are touched).
// Fix / Background Script (CHANGES DATA - DRY_RUN first): re-price migrated labor to the rate the rate model returns NOW (12-30: not only $50 lines -
// projects whose rate model was wrong (BSMH instead of RSFH, COV...) were charged BSMH's rate, e.g. $49 instead of $80).
// Needs: rate lines that cover the card's dates (rate model start dates moved back) and the card linked to its resource
// assignment. Rate = what the rate model returns for the card now (TaskRateAPI, same call as time card processing).
// Per card with exactly ONE non-zero Processed original line (Base expense empty) charged at the default:
//   original amount = card hours x new rate, and its project copy (Base expense = original) the same.
// Rules OFF for the line updates; then ONE roll-up per affected task (flip one line, as in expense_line_duplicates_fast.js)
// so task and project Actual cost recompute. Run cost_plan_actuals_recompute.js afterwards for the cost plan figures.
// A rate line with rate 0 is valid (BSMH: contractor / non-billable groups are listed at $0) -> the line becomes $0.
// Run AFTER the duplicate cleanup.
var DRY_RUN = true;                    // ✏️ false = update
var PROJECTS = [];         // ✏️ project numbers; [] = every Adaptive project
var DEFAULT_RATE = 50;                 // the rate model's default
var LIMIT = 200000;                      // ✏️ cards per run

function choice(label) { var c = new GlideRecord('sys_choice'); c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query(); return c.next() ? c.getValue('value') : ''; }
var PROCESSED = choice('Processed'), PENDING = choice('Pending');
var r2 = function (x) { return Math.round(x * 100) / 100; };
var p = new GlideRecord('pm_project');
if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(',')); else p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
p.query();
var c = { cards: 0, repriced: 0, stillDefault: 0, notDefault: 0, skippedMulti: 0, change: 0, left: 0 }, sample = [], noRate = {};
while (p.next()) {
    var tasks = {}, proj = p.getValue('number');
    var o = new GlideRecord('fm_expense_line');
    o.addQuery('time_card.top_task', p.getUniqueValue()); o.addNotNullQuery('time_card'); o.addNullQuery('base_expense'); o.addQuery('state', PROCESSED); o.addQuery('sys_created_by', 'ALLE0539');
    o.orderBy('time_card'); o.query();
    var byCard = {};
    while (o.next()) { var a = parseFloat(o.getValue('amount')) || 0; if (!a) continue;
        (byCard[o.getValue('time_card')] = byCard[o.getValue('time_card')] || []).push(o.getUniqueValue()); }
    Object.keys(byCard).forEach(function (cardId) {
        if (c.repriced + c.left >= LIMIT && !DRY_RUN) { c.left++; return; }
        c.cards++;
        if (byCard[cardId].length != 1) { c.skippedMulti++; return; }
        var tc = new GlideRecord('time_card'); tc.get(cardId);
        var line = new GlideRecord('fm_expense_line'); line.get(byCard[cardId][0]);
        var hours = parseFloat(tc.getValue('total')) || 0, amt = parseFloat(line.getValue('amount')) || 0;
        if (!hours) { c.notDefault++; return; }
        var res = new TaskRateAPI(tc).getRateForTimecard(), rl = res && res.rateRangeArray && res.rateRangeArray[0] ? res.rateRangeArray[0] : {};
        var rate = parseFloat(rl.rate_func_currency) || 0;
        if (rl.rate_line && Math.abs(amt - hours * rate) < 0.01) { c.notDefault++; return; }   // already at the rate model's rate
        if (!rl.rate_line) { c.stillDefault++; var w = tc.getDisplayValue('user'); noRate[w] = (noRate[w] || 0) + 1; return; }
        var newAmt = r2(hours * rate);
        c.repriced++; c.change += newAmt - amt;
        if (sample.length < 10) sample.push(proj + ' ' + tc.getDisplayValue('user') + ' ' + tc.getValue('week_starts_on') + ' ' + hours + ' h: ' + amt + ' -> ' + newAmt + ' (rate ' + rate + ')');
        tasks[line.getValue('task')] = true;
        if (DRY_RUN) return;
        line.setWorkflow(false); line.setValue('amount', newAmt); if (line.isValidField('rate')) line.setValue('rate', rate); line.update();
        var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', line.getUniqueValue()); cp.query();
        while (cp.next()) { tasks[cp.getValue('task')] = true; cp.setWorkflow(false); cp.setValue('amount', newAmt); if (cp.isValidField('rate')) cp.setValue('rate', rate); cp.update(); }
    });
    if (!DRY_RUN) Object.keys(tasks).forEach(function (t) {          // one roll-up per task (and the project)
        var l = new GlideRecord('fm_expense_line'); l.addQuery('task', t); l.addQuery('state', PROCESSED); l.setLimit(1); l.query();
        if (l.next()) { l.setValue('state', PENDING); l.update(); l.setValue('state', PROCESSED); l.update(); }
    });
}
c.change = r2(c.change);
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
gs.print('Sample: ' + sample.join(' | '));
var nr = Object.keys(noRate).sort(function (a, b) { return noRate[b] - noRate[a]; }).slice(0, 15);
if (nr.length) gs.print('Still no rate line (no group / group has no rate line): ' + nr.map(function (k) { return k + ': ' + noRate[k]; }).join(', '));
gs.print('change = total change in labor actual cost (negative = cheaper than $50).');
