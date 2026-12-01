// Background Script (read-only): which Asana files are ALREADY copied into ServiceNow, and where to find them.
// Looks at attachments on projects and project tasks whose correlation_id starts with ASANA:.
// Prints: totals, a count per file type (.pdf, .docx, .msg ...), and a few examples per type with the record
// number and the project, so you can open them and check they open. Changes nothing. Safe in DEV / TEST / PROD.
var EXAMPLES_PER_TYPE = 3;      // ✏️ examples printed for each file type
var TABLES = ['pm_project', 'pm_project_task'];

var byType = {}, total = 0, bytes = 0, records = {};
TABLES.forEach(function (table) {
    var a = new GlideRecord('sys_attachment');
    a.addQuery('table_name', table);
    a.addJoinQuery(table, 'table_sys_id', 'sys_id').addCondition('correlation_id', 'STARTSWITH', 'ASANA:');
    a.orderBy('file_name');
    a.query();
    while (a.next()) {
        total++;
        bytes += parseInt(a.getValue('size_bytes'), 10) || 0;
        records[table + a.getValue('table_sys_id')] = true;
        var name = a.getValue('file_name') || '';
        var dot = name.lastIndexOf('.');
        var ext = dot > 0 ? name.substring(dot).toLowerCase() : '(no extension)';
        var t = byType[ext] || (byType[ext] = { n: 0, ex: [] });
        t.n++;
        if (t.ex.length < EXAMPLES_PER_TYPE) {
            var r = new GlideRecord(table), where = '?';
            if (r.get(a.getValue('table_sys_id'))) {
                where = r.getValue('number') + ' "' + r.getValue('short_description') + '"';
                if (table == 'pm_project_task' && r.top_task) where += ' in ' + r.top_task.number + ' "' + r.top_task.short_description + '"';
            }
            t.ex.push(name + ' | ' + a.getValue('content_type') + ' | ' + Math.round((parseInt(a.getValue('size_bytes'), 10) || 0) / 1024) + ' KB | ' + where);
        }
    }
});
gs.print('Asana files in ServiceNow: ' + total + ' on ' + Object.keys(records).length + ' records, ' + Math.round(bytes / 1048576) + ' MB');
Object.keys(byType).sort(function (x, y) { return byType[y].n - byType[x].n; }).forEach(function (ext) {
    gs.print('');
    gs.print(ext + ': ' + byType[ext].n + ' files');
    byType[ext].ex.forEach(function (e) { gs.print('   ' + e); });
});
