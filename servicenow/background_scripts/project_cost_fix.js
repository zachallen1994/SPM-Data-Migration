// Fix / Background Script (CHANGES DATA - DRY_RUN first): ONE script that does the whole labor-cost fix per project.
// Same logic as the five scripts proven on Sawmill (DEV 12-17), in one pass per project:
//   1. Duplicates   delete duplicate time card lines (same card + date + amount; oldest kept) + their project copies
//   2. Link         set time_card.resource_assignment on migrated cards (project-level assignment; by email if needed)
//   3. Re-price     lines still at the $50 default get hours x the rate model's rate ($0 for non-billable tasks)
//   4. Roll-up      ONE flip (Processed -> Pending -> Processed, rules ON) per affected cost plan / task
//                   -> task, parent and project Actual cost recompute
//   5. Cost plans   set each plan's Total actual cost + monthly breakdown actuals from its lines; print MATCH
// Steps 1-3 and 5 write with business rules OFF (as proven). A project already fixed finds nothing to do: safe to re-run
// (e.g. after Chad adds a rate line, re-run to price the cards that were still at $50).
// DRY_RUN prints what steps 1-3 would do; step 5 runs on the real run only (it reads the result of 1-4).
var DRY_RUN = true;                   // ✏️ false = change data
var PROJECTS = ['PRJ0010360'];        // ✏️ project numbers; [] = every Adaptive project (use SHARD / MAX_PROJECTS)
var SHARD = '';                       // ✏️ with PROJECTS = []: '0-3', '4-7', '8-b', 'c-f' (project sys_id) for parallel runs
var MAX_PROJECTS = 25;                // ✏️ projects per run when PROJECTS = []; run again until "left 0"
var CREATOR_ID = 'ALLE0539';          // migration user (only cards it created are re-linked)
var DEFAULT_RATE = 50;                // the rate model's default

var RA = 'sn_plng_att_core_resource_assignment';
function choice(label) { var c = new GlideRecord('sys_choice'); c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query(); return c.next() ? c.getValue('value') : ''; }
var PROCESSED = choice('Processed'), PENDING = choice('Pending');
function r2(x) { return Math.round(x * 100) / 100; }
var fpCache = {};
function periodOf(date) {
    if (!date) return ''; date = date.substring(0, 10);
    if (fpCache.hasOwnProperty(date)) return fpCache[date];
    var f = new GlideRecord('fiscal_period'); f.addQuery('fiscal_type', 'month');
    f.addQuery('fiscal_start_date_time', '<=', date + ' 12:00:00'); f.addQuery('fiscal_end_date_time', '>=', date + ' 12:00:00');
    f.setLimit(1); f.query();
    return (fpCache[date] = f.next() ? f.getUniqueValue() : '');
}
var raCache = {};
function assignmentOf(user, project) {
    var k = user + project; if (raCache.hasOwnProperty(k)) return raCache[k];
    var a = new GlideRecord(RA); a.addQuery('task', project); a.addQuery('user_resource', user); a.setLimit(1); a.query();
    if (a.next()) return (raCache[k] = a.getUniqueValue());
    var u = new GlideRecord('sys_user'), email = u.get(user) ? (u.getValue('email') || '').toLowerCase().trim() : '';
    if (email) { var b = new GlideRecord(RA); b.addQuery('task', project); b.addQuery('user_resource.email', email); b.orderByDesc('user_resource.active'); b.setLimit(1); b.query();
        if (b.next()) return (raCache[k] = b.getUniqueValue()); }
    return (raCache[k] = '');
}

var projects = [];
var p = new GlideRecord('pm_project');
if (PROJECTS.length) p.addQuery('number', 'IN', PROJECTS.join(','));
else {
    p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
    if (SHARD) { var hex = '0123456789abcdef', hi = hex.indexOf(SHARD.charAt(2)) + 1; p.addQuery('sys_id', '>=', SHARD.charAt(0)); if (hi < 16) p.addQuery('sys_id', '<', hex.charAt(hi)); }
}
p.orderBy('number'); p.query();
while (p.next()) projects.push({ id: p.getUniqueValue(), num: p.getValue('number') });
var T = { projects: 0, changed: 0, left: 0, duplicates: 0, dupAmount: 0, linked: 0, noAssignment: 0, repriced: 0, priceChange: 0, stillDefault: 0, plansFixed: 0, match: 0, different: 0 };
var noRate = {}, start = new Date().getTime();
if (!PROCESSED || !PENDING) { gs.print('STOP: state choices not found'); projects = []; }

for (var i = 0; i < projects.length; i++) {
    var pj = projects[i];
    if (!PROJECTS.length && T.changed >= MAX_PROJECTS) { T.left = projects.length - i; break; }
    T.projects++;
    var plans = {}, tasks = {}, s = { dup: 0, dupAmt: 0, linked: 0, noRA: 0, repriced: 0, change: 0, still: 0 };
    var touch = function (line) { if (line.getValue('cost_plan')) plans[line.getValue('cost_plan')] = true; if (line.getValue('task')) tasks[line.getValue('task')] = true; };

    // ---- 1. duplicates ----
    var q = new GlideRecord('fm_expense_line');
    q.addQuery('time_card.top_task', pj.id); q.addNotNullQuery('time_card'); q.addNullQuery('base_expense'); q.addQuery('state', PROCESSED);
    q.orderBy('time_card'); q.orderBy('sys_created_on'); q.query();
    var seen = {}, byCard = {};
    while (q.next()) {
        var amt = parseFloat(q.getValue('amount')) || 0; if (!amt) continue;
        var key = q.getValue('time_card') + '|' + q.getValue('date') + '|' + amt.toFixed(2);
        if (seen[key]) { s.dup++; s.dupAmt += amt; touch(q);
            var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', q.getUniqueValue()); cp.query();
            while (cp.next()) { touch(cp); if (!DRY_RUN) { cp.setWorkflow(false); cp.deleteRecord(); } }
            if (!DRY_RUN) { var del = new GlideRecord('fm_expense_line'); if (del.get(q.getUniqueValue())) { del.setWorkflow(false); del.deleteRecord(); } }
            continue; }
        seen[key] = true;
        (byCard[q.getValue('time_card')] = byCard[q.getValue('time_card')] || []).push(q.getUniqueValue());
    }

    // ---- 2. link migrated cards to the project-level resource assignment ----
    var linkTo = {};
    var tc = new GlideRecord('time_card');
    tc.addQuery('sys_created_by', CREATOR_ID);
    tc.addEncodedQuery('task=' + pj.id + '^ORtask.ref_pm_project_task.top_task=' + pj.id);
    tc.query();
    while (tc.next()) {
        var cur = tc.getValue('resource_assignment'), chk = new GlideRecord(RA);
        if (cur && chk.get(cur)) continue;
        var ra = assignmentOf(tc.getValue('user'), pj.id);
        if (!ra) { s.noRA++; continue; }
        s.linked++; linkTo[tc.getUniqueValue()] = ra;
        if (!DRY_RUN) { tc.setWorkflow(false); tc.setValue('resource_assignment', ra); tc.update(); }
    }

    // ---- 3. re-price lines still at the $50 default (cards with exactly one remaining original) ----
    Object.keys(byCard).forEach(function (cardId) {
        if (byCard[cardId].length != 1) return;
        var card = new GlideRecord('time_card'); if (!card.get(cardId)) return;
        var line = new GlideRecord('fm_expense_line'); if (!line.get(byCard[cardId][0])) return;
        var hours = parseFloat(card.getValue('total')) || 0, amt = parseFloat(line.getValue('amount')) || 0;
        if (!hours) return;
        if (linkTo[cardId]) card.setValue('resource_assignment', linkTo[cardId]);   // dry run: link in memory only
        var res = new TaskRateAPI(card).getRateForTimecard(), rl = res && res.rateRangeArray && res.rateRangeArray[0] ? res.rateRangeArray[0] : {};
        var rate = parseFloat(rl.rate_func_currency) || 0;
        if (rl.rate_line && Math.abs(amt - hours * rate) < 0.01) return;      // already at the rate model's rate
        if (!rl.rate_line) { s.still++; var w = pj.num + ' ' + card.getDisplayValue('user'); noRate[w] = (noRate[w] || 0) + 1; return; }
        var newAmt = r2(hours * rate);
        s.repriced++; s.change += newAmt - amt; touch(line);
        if (DRY_RUN) return;
        line.setWorkflow(false); line.setValue('amount', newAmt); if (line.isValidField('rate')) line.setValue('rate', rate); line.update();
        var c2 = new GlideRecord('fm_expense_line'); c2.addQuery('base_expense', line.getUniqueValue()); c2.query();
        while (c2.next()) { touch(c2); c2.setWorkflow(false); c2.setValue('amount', newAmt); if (c2.isValidField('rate')) c2.setValue('rate', rate); c2.update(); }
    });

    var changed = s.dup || s.linked || s.repriced;
    if (changed) T.changed++;
    T.duplicates += s.dup; T.dupAmount += s.dupAmt; T.linked += s.linked; T.noAssignment += s.noRA; T.repriced += s.repriced; T.priceChange += s.change; T.stillDefault += s.still;
    var line1 = pj.num + ': duplicates ' + s.dup + ' (' + r2(s.dupAmt) + ') | linked ' + s.linked + (s.noRA ? ' (no assignment ' + s.noRA + ')' : '') +
        ' | repriced ' + s.repriced + ' (' + r2(s.change) + ') | still $50 ' + s.still;
    if (DRY_RUN) { gs.print(line1); continue; }

    // ---- 4. one roll-up per affected cost plan, then per task not yet covered ----
    var done = {};
    var flipOne = function (field, id) {
        var l = new GlideRecord('fm_expense_line'); l.addQuery(field, id); l.addQuery('state', PROCESSED); l.setLimit(1); l.query();
        if (!l.next()) return;
        l.setValue('state', PENDING); l.update(); l.setValue('state', PROCESSED); l.update(); done[l.getValue('task')] = true;
    };
    Object.keys(plans).forEach(function (id) { flipOne('cost_plan', id); });
    Object.keys(tasks).forEach(function (id) { if (!done[id]) flipOne('task', id); });

    // ---- 5. cost plan totals + monthly breakdowns from the lines; MATCH check ----
    var proj = new GlideRecord('pm_project'); proj.get(pj.id);
    var projActual = parseFloat(proj.getValue('work_cost')) || 0, planSum = 0, fixed = 0;
    var cpl = new GlideRecord('cost_plan'); cpl.addQuery('task', pj.id); cpl.query();
    while (cpl.next()) {
        var l = new GlideRecord('fm_expense_line'); l.addQuery('cost_plan', cpl.getUniqueValue()); l.addQuery('task', pj.id); l.query();
        var sum = 0, byPeriod = {};
        while (l.next()) { if (l.getDisplayValue('state') != 'Processed') continue;
            var a = parseFloat(l.getValue('amount')) || 0; sum += a; var fp = periodOf(l.getValue('date')); if (fp) byPeriod[fp] = (byPeriod[fp] || 0) + a; }
        sum = r2(sum); planSum += sum;
        var b = new GlideRecord('cost_plan_breakdown'), bChanged = 0; b.addQuery('cost_plan', cpl.getUniqueValue()); b.query();
        while (b.next()) { var want = r2(byPeriod[b.getValue('fiscal_period')] || 0);
            if (Math.abs(want - (parseFloat(b.getValue('actual')) || 0)) < 0.01) continue;
            bChanged++; b.setWorkflow(false); b.setValue('actual', want); b.update(); }
        var off = Math.abs((parseFloat(cpl.getValue('actual_cost_default_currency')) || 0) - sum) >= 0.01;
        if (off) { cpl.setWorkflow(false); cpl.setValue('actual_cost_default_currency', sum); cpl.update(); }
        if (off || bChanged) fixed++;
    }
    var match = Math.abs(projActual - planSum) < 0.02;
    T.plansFixed += fixed; if (match) T.match++; else T.different++;
    gs.print(line1 + ' | plans fixed ' + fixed + ' | Actual cost ' + projActual + ' vs plans ' + r2(planSum) + (match ? ' MATCH' : ' DIFFERENT') +
        ' | ' + Math.round((new Date().getTime() - start) / 1000) + ' s');
}
T.dupAmount = r2(T.dupAmount); T.priceChange = r2(T.priceChange); T.seconds = Math.round((new Date().getTime() - start) / 1000);
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(T) + (T.left ? ' -> run again' : ''));
var nr = Object.keys(noRate).sort(function (a, b) { return noRate[b] - noRate[a]; }).slice(0, 20);
if (nr.length) gs.print('Still $50 - no rate line for their group (project person: cards): ' + nr.map(function (k) { return k + ': ' + noRate[k]; }).join(', '));
