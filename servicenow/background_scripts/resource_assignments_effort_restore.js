// Background / Fix Script (CHANGES DATA - DRY_RUN first): give every migrated PROJECT-LEVEL resource assignment the
// Adaptive hours ("Total Project Assignment") when its effort is 0 / empty.
// Why: at load, the rule "Validate Resource availability" sets effort to 0 (or refuses the assignment) when the person
// has no working time for Resource Management. The RM schedule records (rm_schedule_all_resources.js, WHO = 'role')
// were created only for users with role pps_resource - people without that role (e.g. Kristen Hicks) still got 0.
//
// Source: the staging rows of the PROJECT-LEVEL resources load (import set ISET below, table u_import_adaptive_resources).
// Per row: hours = Total Project Assignment only (no Work fallback - same as transform PART G since 12-15). Assignment = the row's target record, else
// the assignment on the same project for the same user (same user lookup as transform PART B).
//   effort > 0 already      -> left alone (counts as ok; manual changes after go-live are kept)
//   effort 0 / empty        -> (ADD_RM_SCHEDULE) person gets the RM schedule record if missing, then effort = hours.
//                              Re-read after the update: still 0 = the rule zeroed it again -> printed under "stillZero".
//   no assignment at all    -> printed under "noAssignment" with the project numbers: after the people are fixed,
//                              set x_mig.adaptive.scope to that list, Load All Records on the Resources data source and
//                              transform (coalesce creates only the missing ones).
//   Adaptive hours 0/empty  -> printed under "adaptiveZero" (nothing to restore from this load).
// Nothing else on the assignment changes. Business rules ON (allocations are rebuilt from the new effort).
var DRY_RUN = true;            // ✏️ false = update
var ISET = 'ISET24034731';     // ✏️ the project-level resources reload (scope = all) - see docs/21_prod_run_log.md
var PROJECT = '';              // ✏️ test on ONE project: its number, e.g. 'PRJ0010289'; '' = all rows of ISET
var LIMIT = 20;                // ✏️ updates per run: test 20, then e.g. 2000; run again until "left: 0"
var ADD_RM_SCHEDULE = true;    // ✏️ add the "Resource Management Schedule" record (user_has_schedule) when the person has none
var STAGING = 'u_import_adaptive_resources';
var RA = 'sn_plng_att_core_resource_assignment';
// Settings can come from system properties (create them once in sys_properties, no script edit / move needed):
//   x_mig.fix.dry_run = true | false     x_mig.fix.project = PRJ number or blank     x_mig.fix.limit = number
function prop(n, d) { var v = (gs.getProperty(n, '') + '').trim(); return v === '' ? d : v; }
DRY_RUN = prop('x_mig.fix.dry_run', DRY_RUN + '') != 'false';
LIMIT = parseInt(prop('x_mig.fix.limit', LIMIT + ''), 10);
PROJECT = prop('x_mig.fix.project', PROJECT);
ISET = prop('x_mig.fix.iset', ISET);
gs.print('Settings: DRY_RUN ' + DRY_RUN + ' | LIMIT ' + LIMIT + ' | PROJECT ' + (PROJECT || '(all)') + ' | ISET ' + ISET);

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
var sch = new GlideRecord('cmn_schedule'), RMS = '';
if (sch.get('name', gs.getProperty('com.snc.resource_management.default_schedule', '') || 'Resource Management Schedule')) RMS = sch.getUniqueValue();
var hasRms = {};
var h = new GlideRecord('user_has_schedule'); h.addQuery('context', 'resource_management'); h.query();
while (h.next()) hasRms[h.getValue('user')] = true;

var c = { targetMismatch: 0, rows: 0, taskRowsSkipped: 0, ok: 0, wouldRestore: 0, restored: 0, stillZero: 0, noAssignment: 0, noUser: 0, adaptiveZero: 0, rmScheduleAdded: 0, wouldAddRmSchedule: 0, left: 0 };
var still = [], missing = {}, missingPeople = [], zero = [];
var r = new GlideRecord(STAGING);
r.addQuery('sys_import_set.number', ISET);
r.query();
while (r.next()) {
    var corr = r.getValue('u_project_correlation_id') || '';
    if (corr.indexOf('ADAPTIVE:/Task/') == 0) { c.taskRowsSkipped++; continue; }
    var p = parentOf(corr); if (!p) continue;
    if (PROJECT && p.getValue('number') != PROJECT) continue;
    c.rows++;
    var who = r.getValue('u_resource_name') + ' on ' + p.getValue('number');
    var hrs = parseFloat(r.getValue('u_total_assignment'));   // Adaptive "Total Project Assignment" ONLY - never Work
                                                             // (BSMH 12-15; transform PART G has no Work fallback either)
    var a = new GlideRecord(RA), found = false, tgt = r.getValue('sys_target_sys_id');
    if (tgt) found = a.get(tgt);
    var rowUser = userOf(r);
    // Guard (DEV 12-18, REL26002): several staging rows ("Not Assigned", Jesse Burkart, Amanda Keller) pointed at the SAME
    // assignment RA0041858 -> the first row's hours (2232 h of "Not Assigned") would land on someone else's assignment.
    // Use the row's target only when it belongs to the row's person; otherwise look the assignment up by person.
    if (found && (!rowUser || a.getValue('user_resource') != rowUser)) { found = false; c.targetMismatch++; }
    var uid = found ? a.getValue('user_resource') : rowUser;
    if (!found) {
        if (!uid) { c.noUser++; continue; }
        a = new GlideRecord(RA); a.addQuery('task', p.getUniqueValue()); a.addQuery('user_resource', uid); a.setLimit(1); a.query(); found = a.next();
    }
    if (isNaN(hrs) || hrs <= 0) { if (!found || !(parseFloat(a.getValue('effort')) > 0)) { c.adaptiveZero++; if (zero.length < 30) zero.push(who); } else c.ok++; continue; }
    hrs = Math.round(hrs * 100) / 100;
    if (!found) { c.noAssignment++; missing[p.getValue('number')] = true; if (missingPeople.length < 30) missingPeople.push(who + ' (' + hrs + ' h, row ' + r.getValue('sys_import_state') + ')'); continue; }
    if (parseFloat(a.getValue('effort')) > 0) { c.ok++; continue; }
    if (c.restored + c.wouldRestore + c.stillZero >= LIMIT) { c.left++; continue; }
    var needRms = ADD_RM_SCHEDULE && RMS && !hasRms[uid];
    if (DRY_RUN) {
        c.wouldRestore++; if (needRms) { c.wouldAddRmSchedule++; hasRms[uid] = true; }
        if (c.wouldRestore <= 20) gs.print('would set | ' + a.getValue('number') + ' | ' + who + ' | 0 -> ' + hrs + ' h' + (needRms ? ' | + RM schedule record' : ''));
        continue;
    }
    if (needRms) {
        var n = new GlideRecord('user_has_schedule'); n.initialize();
        n.setValue('user', uid); n.setValue('schedule', RMS); n.setValue('context', 'resource_management');
        if (n.insert()) { c.rmScheduleAdded++; hasRms[uid] = true; }
    }
    a.setValue('effort', hrs);
    a.update();
    var chk = new GlideRecord(RA); chk.get(a.getUniqueValue());
    if (parseFloat(chk.getValue('effort')) > 0) c.restored++;
    else { c.stillZero++; if (still.length < 30) still.push(a.getValue('number') + ' ' + who); }
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
if (!RMS) gs.print('NOTE: no schedule "Resource Management Schedule" found - RM schedule records not added');
if (still.length) gs.print('stillZero (rule zeroed it again - person has no working time: employee profile / end date?): ' + still.join(' | '));
if (zero.length) gs.print('adaptiveZero (Adaptive sent no hours in this load): ' + zero.join(' | '));
if (missingPeople.length) gs.print('noAssignment (Adaptive has it, ServiceNow does not): ' + missingPeople.join(' | '));
var mp = Object.keys(missing);
if (mp.length) gs.print('noAssignment projects (for x_mig.adaptive.scope): ' + mp.join(';'));
