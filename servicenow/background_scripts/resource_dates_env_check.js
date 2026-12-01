// Background Script (read-only): why do resource assignments on one project all start on the PROJECT start
// instead of the date the person was added in Adaptive ("Added On")? Changes nothing. Safe in DEV / TEST / PROD.
// Prints the facts for the three possible causes:
//   1. the start_date / end_date field maps in THIS instance are an older version (no Added On / noon logic)
//   2. the staging rows have no Added On value (column missing or empty)
//   3. the assignments were created by an earlier run and the latest run did not update them
var PROJECT = 'PRJ0011059';     // ✏️ ServiceNow project number (Powdersville MOB in TEST)
var ROWS = 8;                   // ✏️ staging rows / assignments to print

var p = new GlideRecord('pm_project');
if (!p.get('number', PROJECT)) { gs.print('Project ' + PROJECT + ' not found'); }
else {
    var corr = p.getValue('correlation_id');
    gs.print('PROJECT ' + PROJECT + ' "' + p.getValue('short_description') + '" | start ' +
        (p.start_date.nil() ? '-' : p.start_date.getGlideObject().getLocalDate().getValue()) + ' | end ' +
        (p.end_date.nil() ? '-' : p.end_date.getGlideObject().getLocalDate().getValue()) + ' | ' + corr);

    // 1. Field maps in THIS instance
    gs.print('');
    gs.print('1. FIELD MAPS (current version contains u_added_on AND 12:00:00)');
    var m = new GlideRecord('sys_transform_map');
    m.addQuery('target_table', 'sn_plng_att_core_resource_assignment');
    m.query();
    while (m.next()) {
        var e = new GlideRecord('sys_transform_entry');
        e.addQuery('map', m.getUniqueValue());
        e.addQuery('target_field', 'IN', 'start_date,end_date');
        e.query();
        var any = false;
        while (e.next()) {
            any = true;
            var s = e.getValue('source_script') || '';
            var f = (s.match(/var FIELD = '(\w+)'/) || [])[1] || '?';
            gs.print('   map "' + m.getValue('name') + '" (active ' + m.getValue('active') + ') -> ' + e.getValue('target_field') +
                ' | script ' + (e.getValue('use_source_script') == '1' ? 'yes' : 'NO (source field ' + e.getValue('source_field') + ')') +
                ' | FIELD=' + f + ' | Added On: ' + (s.indexOf('u_added_on') >= 0 ? 'yes' : 'NO') +
                ' | noon: ' + (s.indexOf('12:00:00') >= 0 ? 'yes' : 'NO') + ' | date format "' + (e.getValue('date_format') || '') + '"' +
                ' | updated ' + e.getValue('sys_updated_on') + ' by ' + e.getValue('sys_updated_by'));
        }
        if (!any) gs.print('   map "' + m.getValue('name') + '": NO start_date / end_date field map');
    }

    // 2. Staging rows for this project (and its tasks) in the latest load
    gs.print('');
    var st = new GlideRecord('u_import_adaptive_resources');
    gs.print('2. STAGING u_import_adaptive_resources | column u_added_on exists: ' + (st.isValidField('u_added_on') ? 'yes' : 'NO') +
        ' | u_start_date: ' + (st.isValidField('u_start_date') ? 'yes' : 'NO'));
    var stg = new GlideRecord('u_import_adaptive_resources');
    stg.addQuery('u_project_correlation_id', corr);
    stg.orderByDesc('sys_created_on');
    stg.setLimit(ROWS);
    stg.query();
    if (!stg.hasNext()) gs.print('   no staging rows with u_project_correlation_id = ' + corr);
    while (stg.next()) {
        gs.print('   ' + stg.getValue('sys_created_on') + ' | ' + stg.getValue('u_resource_name') +
            ' | Start Date "' + (stg.getValue('u_start_date') || '') + '" | Added On "' + (stg.getValue('u_added_on') || '') +
            '" | End Date "' + (stg.getValue('u_end_date') || '') + '" | ' + stg.getValue('sys_import_state') +
            ' | set ' + stg.getDisplayValue('sys_import_set') + ' | ' + (stg.getValue('sys_import_state_comment') || ''));
    }

    // 3. The assignments: when created / last updated
    gs.print('');
    gs.print('3. ASSIGNMENTS on the project');
    var a = new GlideRecord('sn_plng_att_core_resource_assignment');
    a.addQuery('task', p.getUniqueValue());
    a.orderBy('user_resource.name');
    a.setLimit(ROWS);
    a.query();
    while (a.next()) {
        gs.print('   ' + a.getValue('number') + ' | ' + a.getDisplayValue('user_resource') +
            ' | start ' + (a.start_date.nil() ? '-' : a.start_date.getGlideObject().getLocalDate().getValue()) +
            ' | end ' + (a.end_date.nil() ? '-' : a.end_date.getGlideObject().getLocalDate().getValue()) +
            ' | created ' + a.getValue('sys_created_on') + ' | updated ' + a.getValue('sys_updated_on') + ' by ' + a.getValue('sys_updated_by'));
    }
}
