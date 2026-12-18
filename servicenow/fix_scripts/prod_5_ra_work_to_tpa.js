// PROD FIX SCRIPT 5 (proven in DEV 12-18: Philip Berkshire's Work-inflated 2,968 h set to 0 -> his REL26002 assignment
// then saved 15 h instead of "not available"). Run BEFORE fix script 6. Create two records (DRY_RUN true / false):
// this one changes effort on many assignments - read the dry run's "Largest" list before the real run.
// Background / Fix Script (CHANGES DATA - DRY_RUN first): undo the go-live "Work" fallback on resource assignments.
// Why: until 12-15 the resources transform used Adaptive WORK when Total Project Assignment (TPA) was blank. Work is not
// the plan (DEV 12-18: Philip Berkshire on PRJ0010226 = 2,968 h of Work, TPA blank). Those hours fill the person's
// capacity, so the rule "Validate Resource availability" refuses their REAL assignments elsewhere ("... is not available").
// BSMH rule (12-15): effort = Total Project Assignment only.
//
// Per project-level staging row of the resources load (ISET): find the person's assignment on that project (the row's
// target if it belongs to the row's person, else project + person). Changed ONLY when effort still equals the row's
// Work (= set by the fallback; a manual change after go-live is kept) AND Work differs from TPA:
//   effort -> TPA, or BLANK_TO when TPA is blank / 0.
// Business rules ON (allocations rebuilt). Run this BEFORE resource_assignments_effort_restore.js (it frees capacity).
var DRY_RUN = true;            // ✏️ false = update
var ISET = 'ISET24034731';     // ✏️ the project-level resources load (DEV: ISET24042435; PROD: ISET24034731)
var PROJECT = '';              // ✏️ one project number, e.g. 'PRJ0010226'; '' = every row of ISET
var LIMIT = 20000;               // ✏️ updates per run; run again until "left: 0"
var BLANK_TO = 0;              // ✏️ effort when TPA is blank (BSMH decision: 0, unless the monthly hours are wanted)
var STAGING = 'u_import_adaptive_resources';
var RA = 'sn_plng_att_core_resource_assignment';

function userOf(row) {         // same lookup as transform PART B
    var email = (row.getValue('u_resource_email') || '').toLowerCase().trim(), name = (row.getValue('u_resource_name') || '').trim();
    var u = new GlideRecord('sys_user');
    if (email && email != 'undefined' && (u.addQuery('email', email), u.orderByDesc('active'), u.setLimit(1), u.query(), u.next())) return u.getUniqueValue();
    if (email.indexOf('@') > 0) { u = new GlideRecord('sys_user'); u.addQuery('email', 'STARTSWITH', email.split('@')[0] + '@'); u.addQuery('active', true); u.query(); if (u.getRowCount() == 1 && u.next()) return u.getUniqueValue(); }
    if (name && name != 'undefined') { u = new GlideRecord('sys_user'); u.addQuery('name', name); u.addQuery('active', true); u.query(); if (u.getRowCount() == 1 && u.next()) return u.getUniqueValue(); }
    return '';
}
function parentOf(corr) {
    var t = ['pm_project', 'dmn_demand'];
    for (var i = 0; i < t.length; i++) { var g = new GlideRecord(t[i]); if (g.get('correlation_id', corr)) return g; }
    return null;
}
function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : Math.round(n * 100) / 100; }

var c = { rows: 0, noAssignment: 0, noUser: 0, notFromWork: 0, alreadyRight: 0, wouldChange: 0, changed: 0, hoursRemoved: 0, left: 0 };
var sample = [], big = [], done = {};
var r = new GlideRecord(STAGING);
r.addQuery('sys_import_set.number', ISET);
r.query();
while (r.next()) {
    var corr = r.getValue('u_project_correlation_id') || '';
    if (corr.indexOf('ADAPTIVE:/Task/') == 0) continue;
    var p = parentOf(corr); if (!p) continue;
    if (PROJECT && p.getValue('number') != PROJECT) continue;
    c.rows++;
    var tpa = num(r.getValue('u_total_assignment')), work = num(r.getValue('u_work'));
    if (!(work > 0) || work == tpa) { c.alreadyRight++; continue; }
    var uid = userOf(r);
    if (!uid) { c.noUser++; continue; }
    var a = new GlideRecord(RA), found = false, tgt = r.getValue('sys_target_sys_id');
    if (tgt && a.get(tgt) && a.getValue('user_resource') == uid) found = true;
    if (!found) { a = new GlideRecord(RA); a.addQuery('task', p.getUniqueValue()); a.addQuery('user_resource', uid); a.setLimit(1); a.query(); found = a.next(); }
    if (!found) { c.noAssignment++; continue; }
    if (done[a.getUniqueValue()]) continue; done[a.getUniqueValue()] = true;
    var eff = num(a.getValue('effort')), want = tpa > 0 ? tpa : BLANK_TO;
    if (Math.abs(eff - work) > 0.01) { c.notFromWork++; continue; }      // not the fallback value: leave it
    if (c.changed + c.wouldChange >= LIMIT) { c.left++; continue; }
    c.hoursRemoved += eff - want;
    var line = a.getValue('number') + ' | ' + r.getValue('u_resource_name') + ' on ' + p.getValue('number') + ' | ' + eff + ' -> ' + want + ' h (TPA ' + (tpa || 'blank') + ', Work ' + work + ')';
    if (eff - want >= 1000 && big.length < 25) big.push(line);
    if (DRY_RUN) { c.wouldChange++; if (sample.length < 15) sample.push(line); continue; }
    a.setValue('effort', want);
    if (a.update()) c.changed++;
}
c.hoursRemoved = Math.round(c.hoursRemoved);
gs.print('Settings: DRY_RUN ' + DRY_RUN + ' | ISET ' + ISET + ' | PROJECT ' + (PROJECT || '(all)') + ' | BLANK_TO ' + BLANK_TO);
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
if (sample.length) gs.print('Sample: ' + sample.join(' || '));
if (big.length) gs.print('Largest (1,000 h or more removed): ' + big.join(' || '));
gs.print('notFromWork = effort differs from Adaptive Work (manual change or already fixed): left as is.');
