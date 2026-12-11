// READ-ONLY. One snapshot of every migration build piece in this instance, to compare DEV / TEST / PROD.
// Run the SAME script in each instance (Scripts - Background or a Fix Script, Global), copy the output, and compare
// (or paste the outputs to Claude). Lines are sorted; a different "fp" (fingerprint) = that piece differs.
// Covers: data sources, transform maps, field maps, transform scripts (active / when / order), x_mig properties,
// staging table column lengths. Changes nothing.
var MATCH = ['adaptive', 'asana', 'invoice'];            // ✏️ name parts of the migration data sources / maps

function fp(gr) {                                     // fingerprint of every non-system field of the record
    var s = [], f = gr.getFields();
    for (var i = 0; i < f.size(); i++) {
        var n = f.get(i).getName();
        if (n.indexOf('sys_') == 0 || n == 'map' || n == 'data_source') continue;   // ids differ between instances
        s.push(n + '=' + (gr.getValue(n) || ''));
    }
    s.sort();
    return new GlideDigest().getMD5Hex(s.join('\n')).substring(0, 8);
}
function matches(name) { name = (name || '').toLowerCase(); return MATCH.some(function (m) { return name.indexOf(m) > -1; }); }
function grab(text, re) { var m = (text || '').match(re); return m ? m[0].replace(/\s+/g, ' ').substring(0, 120) : ''; }
var out = [];

var ds = new GlideRecord('sys_data_source'); ds.query();
while (ds.next()) {
    if (!matches(ds.getValue('name'))) continue;
    var all = ''; var f = ds.getFields();
    for (var i = 0; i < f.size(); i++) all += (ds.getValue(f.get(i).getName()) || '') + '\n';
    out.push('DATA SOURCE | ' + ds.getValue('name') + ' | table ' + ds.getValue('import_set_table_name') + ' | fp ' + fp(ds) +
        (grab(all, /PARENT_TABLES\s*=\s*\[[^\]]*\]/) ? ' | ' + grab(all, /PARENT_TABLES\s*=\s*\[[^\]]*\]/) : ''));
}

var m = new GlideRecord('sys_transform_map'); m.query();
while (m.next()) {
    if (!matches(m.getValue('name'))) continue;
    var mn = m.getValue('name');
    out.push('MAP | ' + mn + ' | ' + m.getValue('source_table') + ' -> ' + m.getValue('target_table') + ' | active ' + m.getValue('active') +
        ' | run BRs ' + m.getValue('run_business_rules') + ' | fp ' + fp(m));
    var e = new GlideRecord('sys_transform_entry'); e.addQuery('map', m.getUniqueValue()); e.query();
    while (e.next()) out.push('MAP | ' + mn + ' | field map ' + (e.getValue('source_field') || '(script)') + ' -> ' + e.getValue('target_field') +
        ' | coalesce ' + e.getValue('coalesce') + ' | date format ' + (e.getValue('date_format') || '') + ' | fp ' + fp(e));
    var t = new GlideRecord('sys_transform_script'); t.addQuery('map', m.getUniqueValue()); t.query();
    while (t.next()) {
        var sc = t.getValue('script') || '';
        var tag = grab(sc, /PART [A-Z]\b[^\n]*/) || grab(sc, /\S[^\n]*/);
        out.push('MAP | ' + mn + ' | script ' + t.getValue('when') + ' order ' + t.getValue('order') + ' active ' + t.getValue('active') +
            ' | ' + (grab(sc, /FORCE_PROJECT\s*=\s*\[[^\]]*\]/) || tag) + ' | fp ' + fp(t));
    }
}

var p = new GlideRecord('sys_properties'); p.addQuery('name', 'STARTSWITH', 'x_mig.'); p.query();
while (p.next()) out.push('PROPERTY | ' + p.getValue('name') + ' = ' + (/key|secret|token|password/i.test(p.getValue('name')) ? '(hidden)' : (p.getValue('value') || '(blank)')));

var d = new GlideRecord('sys_dictionary');
d.addEncodedQuery('nameSTARTSWITHu_import_adaptive^ORnameSTARTSWITHu_import_asana^ORnameSTARTSWITHu_adaptive^elementSTARTSWITHu_');
d.query();
while (d.next()) out.push('COLUMN | ' + d.getValue('name') + '.' + d.getValue('element') + ' | ' + d.getValue('internal_type') + ' ' + d.getValue('max_length'));

out.sort();
gs.print('Instance ' + gs.getProperty('instance_name') + ' | ' + out.length + ' lines\n' + out.join('\n'));
