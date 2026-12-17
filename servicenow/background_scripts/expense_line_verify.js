// READ-ONLY. Is labor cost counted once? Verifies one project (or every Adaptive project) end to end. Changes nothing.
// Checks:
//  1. Each Processed time card: exactly ONE original line (Base expense empty) and at most ONE copy
//     (Base expense = that original, on the top project). Copy amount = original amount.
//  2. Original amount = card total hours x the line's rate (rate from the line; flags $50 default rate separately).
//  3. Project Actual cost = sum of Processed lines ON the project (invoices + copies + project-level labor).
//  4. Each project task's Actual cost = sum of Processed lines ON that task.
// Prints counts + the first problems of each kind. Run in DEV first (Scripts - Background), then the same in PROD.
var PROJECT = 'PRJ0010360';   // ✏️ one project number; '' = every project whose correlation id starts with ADAPTIVE (slow)
var SHOW = 10;                 // problems printed per check

function n(v) { return Math.round((parseFloat(v) || 0) * 100) / 100; }
var UNUSED = (function () { var c = new GlideRecord('sys_choice'); c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state');
    c.addQuery('label', 'Processed'); c.query(); return c.next() ? c.getValue('value') : 'processed'; })();
var projects = [];
var p = new GlideRecord('pm_project');
if (PROJECT) p.addQuery('number', PROJECT); else p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
p.query();
while (p.next()) projects.push({ id: p.getUniqueValue(), num: p.getValue('number'), actual: n(p.getValue('work_cost')) });
var c = { projects: 0, projectOk: 0, projectDiff: 0, tasks: 0, taskOk: 0, taskDiff: 0, cards: 0, cardOk: 0, noOriginal: 0, extraOriginal: 0,
          noCopy: 0, extraCopy: 0, copyAmountDiff: 0, amountNotHoursXRate: 0, defaultRate50: 0 };
var probs = {};
function prob(k, msg) { probs[k] = probs[k] || []; if (probs[k].length < SHOW) probs[k].push(msg); }
function lineSum(taskId) {     // Processed lines on this task (state compared by its label - value differs per instance)
    var l = new GlideRecord('fm_expense_line'); l.addQuery('task', taskId); l.query();
    var sum = 0;
    while (l.next()) if (l.getDisplayValue('state') == 'Processed') sum += parseFloat(l.getValue('amount')) || 0;
    return n(sum);
}
projects.forEach(function (pj) {
    c.projects++;
    var s = lineSum(pj.id);
    if (Math.abs(s - pj.actual) < 0.02) c.projectOk++; else { c.projectDiff++; prob('projectDiff', pj.num + ' actual ' + pj.actual + ' vs lines on project ' + s); }
    // tasks: actual cost rolls up from child tasks, so compare with lines on the task AND all its descendants
    var tasks = {}, ids = [];
    var t = new GlideRecord('pm_project_task'); t.addQuery('top_task', pj.id); t.query();
    while (t.next()) { tasks[t.getUniqueValue()] = { num: t.getValue('number'), parent: t.getValue('parent'), actual: n(t.getValue('work_cost')), own: 0, rolled: 0 }; ids.push(t.getUniqueValue()); }
    var copies = 0, originalsOnTasks = 0;
    var l = new GlideRecord('fm_expense_line'); l.addQuery('task', 'IN', ids.concat([pj.id]).join(',')); l.query();
    while (l.next()) {
        if (l.getDisplayValue('state') != 'Processed') continue;
        var amt = parseFloat(l.getValue('amount')) || 0;
        if (tasks[l.getValue('task')]) { tasks[l.getValue('task')].own += amt; if (!l.getValue('base_expense')) originalsOnTasks += amt; }
        else if (l.getValue('base_expense')) copies += amt;
    }
    ids.forEach(function (id) {            // add each task's own lines to itself and every ancestor
        var cur = id, guard = 0;
        while (cur && tasks[cur] && guard++ < 50) { tasks[cur].rolled += tasks[id].own; cur = tasks[cur].parent; }
    });
    ids.forEach(function (id) {
        var x = tasks[id]; c.tasks++;
        if (Math.abs(n(x.rolled) - x.actual) < 0.02) c.taskOk++; else { c.taskDiff++; prob('taskDiff', x.num + ' actual ' + x.actual + ' vs lines (incl. sub-tasks) ' + n(x.rolled)); }
    });
    gs.print(pj.num + ': originals on tasks ' + n(originalsOnTasks) + ' | copies on project ' + n(copies) + (Math.abs(originalsOnTasks - copies) < 0.02 ? ' | MATCH' : ' | DIFFERENT'));
    var tc = new GlideRecord('time_card'); tc.addQuery('task', 'IN', ids.concat([pj.id]).join(',')); tc.query();
    while (tc.next()) {
        if (tc.getDisplayValue('state') != 'Processed') { c.cardsNotProcessed = (c.cardsNotProcessed || 0) + 1; continue; }
        c.cards++;
        var o = new GlideRecord('fm_expense_line'); o.addQuery('time_card', tc.getUniqueValue()); o.addNullQuery('base_expense'); o.query();
        var originals = [];
        while (o.next()) if (n(o.getValue('amount')) != 0) originals.push({ id: o.getUniqueValue(), num: o.getValue('number'), amt: n(o.getValue('amount')), rate: n(o.getValue('rate')), task: o.getValue('task') });
        var label = tc.getDisplayValue('user') + ' ' + tc.task.number + ' ' + tc.getValue('week_starts_on');
        if (!originals.length) { c.noOriginal++; prob('noOriginal', label); continue; }
        if (originals.length > 1) { c.extraOriginal++; prob('extraOriginal', label + ' has ' + originals.length + ' originals: ' + originals.map(function (x) { return x.num + ' ' + x.amt; }).join(', ')); }
        var ok = originals.length == 1;
        originals.forEach(function (orig) {
            var hrs = n(tc.getValue('total'));
            if (orig.rate == 50) { c.defaultRate50++; }
            if (orig.rate && Math.abs(hrs * orig.rate - orig.amt) > 0.02) { c.amountNotHoursXRate++; ok = false; prob('amountNotHoursXRate', label + ' ' + orig.num + ' ' + hrs + ' h x ' + orig.rate + ' != ' + orig.amt); }
            var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', orig.id); cp.query();
            var copies = 0;
            while (cp.next()) { copies++; if (Math.abs(n(cp.getValue('amount')) - orig.amt) > 0.02) { c.copyAmountDiff++; ok = false; prob('copyAmountDiff', label + ' ' + orig.num + ' ' + orig.amt + ' vs copy ' + cp.getValue('amount')); } }
            var onProject = orig.task == pj.id;
            if (!onProject && copies == 0) { c.noCopy++; ok = false; prob('noCopy', label + ' ' + orig.num); }
            if (copies > 1) { c.extraCopy++; ok = false; prob('extraCopy', label + ' ' + orig.num + ' has ' + copies + ' copies'); }
        });
        if (ok) c.cardOk++;
    }
});
gs.print(JSON.stringify(c));
Object.keys(probs).forEach(function (k) { gs.print(k + ': ' + probs[k].join(' | ')); });
gs.print('Reading: projectDiff 0 + taskDiff 0 + extraOriginal 0 + extraCopy 0 = every cost counted once per level. ' +
    'defaultRate50 = migrated cards priced at the $50 default (separate rate issue).');
