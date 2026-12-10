// READ-ONLY check for Option B (Adaptive invoices -> expense lines). Run in Scripts - Background (Global). Changes nothing.
// Prints: column lengths, the newest import set and its rows, whether each row finds its project,
// the transform scripts (When / Order / Active), and the latest transform history counts and errors.
var TABLE = 'u_adaptive_invoices';
var MAP = 'Import Adaptive Invoices';

gs.print('=== 1. Column lengths (' + TABLE + ') ===');
var d = new GlideRecord('sys_dictionary'); d.addQuery('name', TABLE); d.addQuery('element', 'STARTSWITH', 'u_'); d.orderBy('element'); d.query();
while (d.next()) gs.print('  ' + d.element + ' | ' + d.internal_type + ' | max ' + d.max_length);

gs.print('=== 2. Newest import set ===');
var s = new GlideRecord('sys_import_set'); s.addQuery('table_name', TABLE); s.orderByDesc('sys_created_on'); s.setLimit(1); s.query();
if (!s.next()) { gs.print('  none'); } else {
    gs.print('  ' + s.number + ' | state ' + s.state + ' | created ' + s.sys_created_on);
    var r = new GlideRecord(TABLE); r.addQuery('sys_import_set', s.getUniqueValue()); r.query();
    while (r.next()) {
        var corr = r.getValue('u_project_correlation_id') || '', found = '';
        ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!found && g.get('correlation_id', corr)) found = t + ' ' + g.number; });
        gs.print('  row ' + r.u_invoice_number + ' | amount "' + r.u_amount + '" | proj corr "' + corr + '" (' + corr.length + ' chars) | found: ' + (found || 'NO') +
            ' | state ' + r.sys_import_state + ' | comment ' + r.sys_import_state_comment);
    }
}

gs.print('=== 3. Transform scripts on "' + MAP + '" ===');
var m = new GlideRecord('sys_transform_map'); m.addQuery('name', MAP); m.query();
if (!m.next()) gs.print('  map not found'); else {
    gs.print('  map source ' + m.source_table + ' -> target ' + m.target_table + ' | active ' + m.active);
    var t = new GlideRecord('sys_transform_script'); t.addQuery('map', m.getUniqueValue()); t.query();
    while (t.next()) gs.print('  when ' + t.when + ' | order ' + t.order + ' | active ' + t.active + ' | first line: ' + (t.getValue('script') || '').split('\n').filter(function (l) { return l.trim() && l.trim().indexOf('//') != 0; })[1]);
    var f = new GlideRecord('sys_transform_entry'); f.addQuery('map', m.getUniqueValue()); f.query();
    gs.print('  field maps: ' + f.getRowCount());
}

gs.print('=== 4. Latest transform run ===');
var h = new GlideRecord('sys_import_set_run'); h.addQuery('set.table_name', TABLE); h.orderByDesc('sys_created_on'); h.setLimit(1); h.query();
if (h.next()) {
    gs.print('  ' + h.set.number + ' | total ' + h.total + ' | inserts ' + h.inserts + ' | updates ' + h.updates + ' | ignored ' + h.ignored + ' | skipped ' + h.skipped + ' | errors ' + h.errors);
    var l = new GlideRecord('import_log'); l.addQuery('run_history', h.getUniqueValue()); l.orderBy('sys_created_on'); l.setLimit(10); l.query();
    while (l.next()) gs.print('  log ' + l.level + ': ' + l.message);
}
