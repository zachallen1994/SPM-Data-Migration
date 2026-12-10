// READ-ONLY. Defect "hours did not come over" for one person (e.g. Kristen Hick). Changes nothing.
// Follows the hours step by step, so the output shows WHERE they are lost:
//   1. users        - every sys_user with this name (duplicates / inactive twins), role pps_resource, schedules, employee profile
//   2. staging      - the person's rows in the Adaptive Resources import sets (hours from Adaptive, row state, error)
//   3. assignment   - the person's resource assignments: every non-empty field (effort, planned / allocated hours, status, dates)
//   4. allocations  - records that point at each assignment (found from the dictionary), with their hour / effort totals
// Run: Scripts - Background (Global). If a table says "not readable", run again with the scope "SPM Planning Attributes Core".
var NAME = 'Kristen Hick';                 // ✏️ part of the person's name (matches "Kristen Hick" and "Kristen Hicks")
var RA = 'sn_plng_att_core_resource_assignment';
var STAGING = 'u_import_adaptive_resources';

function nonEmpty(g) {
    var out = [], f = g.getFields();
    for (var i = 0; i < f.size(); i++) {
        var e = f.get(i), n = e.getName(), v = e.getDisplayValue();
        if (n.indexOf('sys_') == 0 || v === '' || v == null || v == '0' || v == 'false') continue;
        out.push(n + '=' + v);
    }
    return out.join(' | ');
}

gs.print('=== 1. Users named like "' + NAME + '" ===');
var ids = [];
var u = new GlideRecord('sys_user'); u.addQuery('name', 'CONTAINS', NAME); u.query();
while (u.next()) {
    ids.push(u.getUniqueValue());
    var role = new GlideRecord('sys_user_has_role'); role.addQuery('user', u.getUniqueValue()); role.addQuery('role.name', 'pps_resource'); role.query();
    var uhs = [], s = new GlideRecord('user_has_schedule'); s.addQuery('user', u.getUniqueValue()); s.query();
    while (s.next()) uhs.push(s.getDisplayValue('schedule') + ' (' + (s.getValue('context') || '') + ')');
    var prof = '?', any = new GlideRecord('sn_employee_profile'); any.setLimit(1); any.query();
    var profReadable = any.hasNext();           // Global is often denied read (Restricted Caller Access) -> every user would look like "NO"
    var ep = new GlideRecord('sn_employee_profile');
    if (ep.isValid()) { ep.addQuery('user', u.getUniqueValue()); ep.query(); prof = ep.next() ? 'yes' + (ep.isValidField('employment_end_date') && ep.getValue('employment_end_date') ? ', end ' + ep.getValue('employment_end_date') : '') : (profReadable ? 'NO' : 'NOT READABLE from this scope'); }
    gs.print('  ' + u.name + ' | ' + u.user_name + ' | ' + u.email + ' | active ' + u.active + ' | pps_resource ' + (role.hasNext() ? 'yes' : 'NO') +
        ' | user schedule ' + (u.getDisplayValue('schedule') || '(none)') + ' | user_has_schedule ' + (uhs.join(', ') || '(none)') + ' | employee profile ' + prof);
}
if (!ids.length) gs.print('  no user found');

gs.print('=== 2. Adaptive staging rows (' + STAGING + ') ===');
var st = new GlideRecord(STAGING);
if (!st.isValid()) gs.print('  table not found'); else {
    st.addQuery('u_resource_name', 'CONTAINS', NAME); st.orderByDesc('sys_created_on'); st.setLimit(40); st.query();
    while (st.next()) {
        var corr = st.getValue('u_project_correlation_id') || '', where = '';
        ['pm_project', 'dmn_demand', 'pm_project_task'].forEach(function (t) { var g = new GlideRecord(t); if (!where && g.get('correlation_id', corr)) where = g.getValue('number') + ' ' + g.getValue('short_description'); });
        gs.print('  ' + st.sys_import_set.number + ' | ' + st.sys_created_on + ' | total assignment "' + st.u_total_assignment + '" | work "' + st.u_work +
            '" | start ' + st.u_start_date + ' | end ' + st.u_end_date + ' | state ' + st.sys_import_state + ' | ' + (st.sys_import_state_comment || '') +
            ' | on ' + (where || ('NOT FOUND ' + corr)));
    }
}

gs.print('=== 3 + 4. Resource assignments and what points at them ===');
var refs = [], d = new GlideRecord('sys_dictionary'); d.addQuery('reference', RA); d.addQuery('internal_type', 'reference'); d.query();
while (d.next()) if (d.getValue('name') != RA) refs.push({ table: d.getValue('name'), field: d.getValue('element') });
gs.print('  tables that reference an assignment: ' + (refs.map(function (r) { return r.table + '.' + r.field; }).join(', ') || '(none found)'));
var a = new GlideRecord(RA);
if (!a.isValid()) gs.print('  ' + RA + ' not readable from this scope'); else {
    a.addQuery('user_resource', 'IN', ids.join(',')); a.orderBy('task'); a.query();
    if (!a.hasNext()) gs.print('  no assignments (field user_resource) for these users');
    while (a.next()) {
        gs.print('  ' + a.getValue('number') + ' on ' + a.getDisplayValue('task') + '\n      ' + nonEmpty(a));
        refs.forEach(function (r) {
            try {
                var c = new GlideRecord(r.table); if (!c.isValid()) return;
                c.addQuery(r.field, a.getUniqueValue()); c.query();
                var n = 0, sums = {};
                while (c.next()) {
                    n++;
                    var f = c.getFields();
                    for (var i = 0; i < f.size(); i++) {
                        var nm = f.get(i).getName();
                        if (!/hour|effort|fte|capacity|alloc/i.test(nm) || nm.indexOf('sys_') == 0) continue;
                        var v = parseFloat(c.getValue(nm)); if (!isNaN(v)) sums[nm] = Math.round(((sums[nm] || 0) + v) * 100) / 100;
                    }
                }
                if (n) gs.print('      -> ' + r.table + ': ' + n + ' records | totals ' + JSON.stringify(sums));
            } catch (e) { gs.print('      -> ' + r.table + ': not readable (' + e + ')'); }
        });
    }
}
