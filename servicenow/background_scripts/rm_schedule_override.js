// Background Script (CHANGES DATA - DRY_RUN first): give migrated resources a Resource Management schedule
// WITHOUT touching their user record.
// Why (read from RMUsersCapacityAPISNC.getUserScheduleId in TEST): capacity uses the FIRST of
//   1. user_has_schedule  (user, context = resource_management)   <- RM-only, wins
//   2. sys_user.schedule  (personal / on-call schedules - must not be changed)
//   3. the default "Resource Management Schedule"
// A user_has_schedule record (context resource_management) pointing at the default schedule makes RM use
// working hours for that person; sys_user.schedule, On-Call and everything else keep the personal schedule.
// Also prints, for 0-hour people it cannot help, the other causes found in the code:
//   employee profile missing / employment end date before the assignment / employment start date after it.
//
// Step 1: DRY_RUN = true  -> counts and lists, nothing changed.
// Step 2: DRY_RUN = false -> creates the records (MAX per run; run again until "left: 0").
// Undo:   UNDO = true     -> deletes the records this script created (same schedule + context, created by you).
// Then re-run Transform on the resources import sets: changed effort is re-allocated.
var DRY_RUN = true;          // ✏️ false = create
var UNDO = false;            // ✏️ true = delete what this script created
var ONLY_ZERO = true;        // ✏️ true = only people with a 0-hour migrated assignment; false = every migrated resource
var MAX = 500;
var NAME = gs.getProperty('com.snc.resource_management.default_schedule', '') || 'Resource Management Schedule';
var CONTEXT = 'resource_management';

var sch = new GlideRecord('cmn_schedule');
if (!sch.get('name', NAME)) { gs.print('STOP: no schedule named "' + NAME + '"'); }
else if (UNDO) {
    var del = new GlideRecord('user_has_schedule');
    del.addQuery('context', CONTEXT); del.addQuery('schedule', sch.getUniqueValue());
    del.addQuery('sys_created_by', gs.getUserName()); del.query();
    gs.print((DRY_RUN ? 'DRY RUN - would delete ' : 'deleting ') + del.getRowCount() + ' user_has_schedule records');
    if (!DRY_RUN) del.deleteMultiple();
} else {
    var users = {};
    var a = new GlideAggregate('sn_plng_att_core_resource_assignment');
    a.addQuery('task.correlation_id', 'STARTSWITH', 'ADAPTIVE:');
    if (ONLY_ZERO) a.addQuery('effort', 0);
    a.addNotNullQuery('user_resource');
    a.groupBy('user_resource'); a.addAggregate('MIN', 'start_date'); a.addAggregate('MAX', 'end_date'); a.query();
    while (a.next()) users[a.getValue('user_resource')] = { s: (a.getAggregate('MIN', 'start_date') || '').substring(0, 10),
                                                            e: (a.getAggregate('MAX', 'end_date') || '').substring(0, 10) };
    var c = { people: 0, created: 0, wouldCreate: 0, left: 0, otherRmSchedule: 0, noProfile: 0, endBefore: 0, startAfter: 0, noScheduleOther: 0 };
    Object.keys(users).forEach(function (uid) {
        c.people++;
        var u = new GlideRecord('sys_user'); if (!u.get(uid)) return;
        var who = u.getValue('name') + ' (' + u.getValue('user_name') + ')';
        var r = users[uid];
        // other causes (employee profile dates) - printed, not changed
        var p = new GlideRecord('sn_employee_profile'); p.addQuery('user', uid); p.setLimit(1); p.query();
        if (!p.next()) { c.noProfile++; gs.print('NO EMPLOYEE PROFILE | ' + who); return; }
        var es = p.getValue('employment_start_date') || '', ee = p.getValue('employment_end_date') || '';
        if (ee && r.s && ee.substring(0, 10) < r.s) { c.endBefore++; gs.print('EMPLOYMENT END ' + ee + ' before assignments (' + r.s + ') | ' + who); return; }
        if (es && r.e && es.substring(0, 10) > r.e) { c.startAfter++; gs.print('EMPLOYMENT START ' + es + ' after assignments (' + r.e + ') | ' + who); return; }
        var h = new GlideRecord('user_has_schedule'); h.addQuery('user', uid); h.addQuery('context', CONTEXT); h.query();
        if (h.next()) {
            if (h.getValue('schedule') != sch.getUniqueValue()) { c.otherRmSchedule++; gs.print('RM SCHEDULE ALREADY SET to "' + h.getDisplayValue('schedule') + '" | ' + who); }
            return;
        }
        if (!u.getValue('schedule')) { c.noScheduleOther++; gs.print('NO SCHEDULE, dates OK - other cause (time off?) | ' + who + ' | ' + r.s + '..' + r.e); return; }
        if (c.created + c.wouldCreate >= MAX) { c.left++; return; }
        if (DRY_RUN) { c.wouldCreate++; if (c.wouldCreate <= 30) gs.print('would add RM schedule | ' + who + ' | personal schedule "' + u.getDisplayValue('schedule') + '"'); return; }
        var n = new GlideRecord('user_has_schedule'); n.initialize();
        n.setValue('user', uid); n.setValue('schedule', sch.getUniqueValue()); n.setValue('context', CONTEXT);
        if (n.insert()) c.created++;
    });
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
}
