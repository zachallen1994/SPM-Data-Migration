// PROD FIX SCRIPT 4 (proven in DEV 12-17: 210 records added, REL26002 refused 18 -> 12; TEST: Christian Talley, Bryan Holden).
// Gives every ACTIVE user who has a personal schedule a "Resource Management Schedule" record for Resource Management
// (user_has_schedule, context resource_management). The user record is NOT changed; On-Call / SLAs keep the personal
// schedule. Additive only. Undo: set UNDO = true and run again (deletes only the records created by the same person).
// After it: reload Adaptive Resources (Load All Records -> Transform) so the refused assignments are created.
// Background Script (CHANGES DATA - DRY_RUN first): make EVERY resource use the "Resource Management Schedule"
// for Resource Management, WITHOUT changing user records. Run ONCE per environment, BEFORE the resources transform.
// How: one user_has_schedule record per person (context = resource_management, schedule = Resource Management
// Schedule). RM reads it before sys_user.schedule (RMUsersCapacityAPISNC.getUserScheduleId); On-Call and everything
// else keep using the personal schedule on the user record. Proven in TEST (Christian Talley, Bryan Holden).
//
// Who: every ACTIVE user with an employee profile (= every RM resource) who has a personal schedule on the user
//      record and no Resource Management schedule record yet. Set ALL_RESOURCES = true to include people without a
//      personal schedule as well (they already get the default, so not needed).
// Not fixed here (printed as a count only): employment END dates in the past - those people still get 0 hours.
//
// Step 1: DRY_RUN = true  -> counts + first names, nothing changed.
// Step 2: DRY_RUN = false -> creates the records, MAX per run; run again until "left: 0".
// Undo:   UNDO = true      -> deletes the records this script created (this schedule + context, created by you).
var DRY_RUN = false;         // ✏️ false = create
var UNDO = false;            // ✏️ true = delete what this script created
var ALL_RESOURCES = false;   // ✏️ true = also people with no personal schedule
var MAX = 50000;
var WHO = 'users';           // ✏️ 'role' = active users with the role below (recommended); 'profiles' = users with an employee profile;
                             //    'users' = every ACTIVE user with a personal schedule
var ROLE = 'pps_resource';   // ✏️ resource role used with WHO = 'role'
                             //    (use 'users' when Global cannot read sn_employee_profile - Restricted Caller Access denied)
var CONTEXT = 'resource_management';
var NAME = gs.getProperty('com.snc.resource_management.default_schedule', '') || 'Resource Management Schedule';

var sch = new GlideRecord('cmn_schedule');
if (!sch.get('name', NAME)) gs.print('STOP: no schedule named "' + NAME + '"');
else if (UNDO) {
    var del = new GlideRecord('user_has_schedule');
    del.addQuery('context', CONTEXT); del.addQuery('schedule', sch.getUniqueValue());
    del.addQuery('sys_created_by', gs.getUserName()); del.query();
    gs.print((DRY_RUN ? 'DRY RUN - would delete ' : 'deleting ') + del.getRowCount() + ' records');
    if (!DRY_RUN) del.deleteMultiple();
} else {
    var has = {};                                             // users who already have an RM schedule record
    var h = new GlideRecord('user_has_schedule'); h.addQuery('context', CONTEXT); h.query();
    while (h.next()) has[h.getValue('user')] = true;
    var today = new GlideDate().getValue();
    var c = { resources: 0, alreadySet: 0, noPersonalSchedule: 0, wouldCreate: 0, created: 0, left: 0, pastEndDate: 0 };
    var p;
    if (WHO == 'role') { p = new GlideRecord('sys_user_has_role'); p.addQuery('role.name', ROLE); p.addQuery('user.active', true);
        if (!ALL_RESOURCES) p.addNotNullQuery('user.schedule'); }
    else if (WHO == 'users') { p = new GlideRecord('sys_user'); p.addQuery('active', true); p.addNotNullQuery('schedule'); }
    else { p = new GlideRecord('sn_employee_profile'); p.addQuery('user.active', true); p.addNotNullQuery('user'); }
    p.query();
    var seen = {};
    while (p.next()) {
        var uid = WHO == 'users' ? p.getUniqueValue() : p.getValue('user');
        if (seen[uid]) continue; seen[uid] = true;
        c.resources++;
        var ee = WHO != 'profiles' ? '' : p.getValue('employment_end_date');
        if (ee && ee.substring(0, 10) < today) c.pastEndDate++;
        if (has[uid]) { c.alreadySet++; continue; }
        if (!ALL_RESOURCES && WHO == 'profiles' && p.user.schedule.nil()) { c.noPersonalSchedule++; continue; }
        if (c.created + c.wouldCreate >= MAX) { c.left++; continue; }
        if (DRY_RUN) { c.wouldCreate++; if (c.wouldCreate <= 20) gs.print('would add | ' + (WHO == 'users' ? p.getDisplayValue('name') : p.getDisplayValue('user')) + ' | personal schedule "' + (WHO == 'users' ? p.getDisplayValue('schedule') : p.user.schedule.getDisplayValue()) + '"'); continue; }
        var n = new GlideRecord('user_has_schedule'); n.initialize();
        n.setValue('user', uid); n.setValue('schedule', sch.getUniqueValue()); n.setValue('context', CONTEXT);
        if (n.insert()) c.created++;
    }
    gs.print('WHO = ' + WHO + (WHO == 'role' ? ' (' + ROLE + ')' : '') + ' | resources = distinct active users found');
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
    gs.print('pastEndDate = active resources whose employee profile ends before today: they will still load with 0 hours (BSMH decision).');
}
