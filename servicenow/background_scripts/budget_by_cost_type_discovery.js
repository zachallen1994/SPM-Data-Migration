// Background Script (READ-ONLY, DEV): which table holds the BUDGET per cost type that the project's financial grid
// shows in its "Budget" column (next to Forecast)? Lists every table whose name or label mentions budget / funding,
// with how many records point at ONE project, and the fields of the ones that do.
// Tip: first type a budget by hand for one cost type in that grid on PROJECT, save, then run this - the table that
// holds the new record shows up with a count.
var PROJECT = 'PRJ0010337';   // ✏️ project number (Change Healthcare Cardiology in DEV/TEST/PROD numbering may differ)
var p = new GlideRecord('pm_project');
if (!p.get('number', PROJECT)) gs.print('Project not found: ' + PROJECT);
else {
    var pid = p.getUniqueValue();
    gs.print(PROJECT + ' ' + p.getValue('short_description') + ' | budget_cost ' + p.getValue('budget_cost'));
    var t = new GlideRecord('sys_db_object');
    t.addEncodedQuery('nameLIKEbudget^ORlabelLIKEbudget^ORnameLIKEfunding^ORlabelLIKEfunding');
    t.orderBy('name'); t.query();
    while (t.next()) {
        var name = t.getValue('name'), g = new GlideRecord(name);
        if (!g.isValid()) continue;
        var refs = [];
        ['task', 'project', 'investment', 'top_task', 'parent', 'portfolio_item', 'planning_item', 'demand'].forEach(function (f) {
            if (g.isValidField(f)) refs.push(f); });
        var n = 0;
        refs.forEach(function (f) { var c = new GlideAggregate(name); c.addQuery(f, pid); c.addAggregate('COUNT'); c.query(); if (c.next()) n += parseInt(c.getAggregate('COUNT'), 10); });
        gs.print((n ? '>> ' : '   ') + name + ' (' + t.getValue('label') + ') | links ' + (refs.join(',') || 'none') + ' | records for project: ' + n);
        if (n) {
            var r = new GlideRecord(name); r.addQuery(refs[0], pid); r.setLimit(3); r.query();
            while (r.next()) {
                var out = [];
                var els = r.getElements();
                for (var i = 0; i < els.size(); i++) { var e = els.get(i), v = e.getDisplayValue(); if (v && e.getName().indexOf('sys_') != 0) out.push(e.getName() + '=' + v); }
                gs.print('      ' + out.join(' | ').substring(0, 600));
            }
        }
    }
}
