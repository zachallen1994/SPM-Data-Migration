// Background Script (READ-ONLY): why does "Validate Resource availability" say ONE person "is not available"?
// Prints, for one resource assignment: the user (active? user ID), every RM schedule record, every employee profile of
// that user (with dates), and what the rule's own capacity API returns for the assignment's dates.
// If it errors with "ResourceProfile is not defined": set the script's scope to "SPM Planning Attributes Core".
var RA_NUMBER = 'RA0041976';   // ✏️ the assignment (Philip Berkshire, REL26002)

var a = new GlideRecord('sn_plng_att_core_resource_assignment');
if (!a.get('number', RA_NUMBER)) gs.print('Not found: ' + RA_NUMBER);
else {
    var uid = a.getValue('user_resource'), u = new GlideRecord('sys_user'); u.get(uid);
    gs.print(RA_NUMBER + ' | ' + a.getValue('start_date') + ' -> ' + a.getValue('end_date') + ' | effort ' + a.getValue('effort'));
    gs.print('User: ' + u.getValue('name') + ' | user ID ' + u.getValue('user_name') + ' | sys_id ' + uid + ' | active ' + u.getValue('active') +
        ' | personal schedule ' + (u.getDisplayValue('schedule') || '(none)') + ' | time zone ' + (u.getValue('time_zone') || '(default)'));
    var h = new GlideRecord('user_has_schedule'); h.addQuery('user', uid); h.query();
    if (!h.hasNext()) gs.print('User schedules: (none)');
    while (h.next()) gs.print('User schedule: ' + h.getDisplayValue('schedule') + ' | context ' + h.getValue('context'));
    var ep = new GlideRecord('sn_employee_profile'); ep.addQuery('user', uid); ep.query();
    if (!ep.hasNext()) gs.print('Employee profiles of THIS user: NONE (the profile you opened may be on another user record with the same name)');
    while (ep.next()) gs.print('Employee profile: ' + ep.getValue('number') + ' | start ' + (ep.getValue('employment_start_date') || '-') + ' | end ' + (ep.getValue('employment_end_date') || '-'));
    var same = new GlideRecord('sys_user'); same.addQuery('name', u.getValue('name')); same.addQuery('sys_id', '!=', uid); same.query();
    while (same.next()) gs.print('Other user with the same name: ' + same.getValue('user_name') + ' | active ' + same.getValue('active') + ' | email ' + same.getValue('email'));
    var RP, CAP;
    try { RP = ResourceProfile; CAP = RMUsersCapacityAPI; } catch (e) { try { RP = sn_plng_att_core.ResourceProfile; CAP = sn_plng_att_core.RMUsersCapacityAPI; } catch (e2) { } }
    if (!RP || !CAP) gs.print('Planning APIs not reachable - set the scope to "SPM Planning Attributes Core" and run again');
    else {
        try { gs.print('Rule check - has employee profile: ' + new RP().getUsersEmpProfiles([uid]).hasNext()); } catch (e) { gs.print('profile check error ' + e); }
        try { var res = new CAP(a.start_date, a.end_date).getTotalCapacityAndWorkingDaysOfUsers([uid]);
              gs.print('Rule check - working days ' + res.usersWorkingDays[uid] + ' | raw ' + JSON.stringify(res)); } catch (e) { gs.print('capacity check error ' + e); }
    }
}
