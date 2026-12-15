// Background Script (read-only, reads ADAPTIVE only; DEV) - round 2 of resource_assignment_timephase_discovery.js.
// Round 1: no time-phase entity points at the resource LINK. Two candidates left:
//   - StaffTimePhasedDataMonthly: has a "ProjectAssignment" field and a Project reference
//   - RLTimePhaseMonthly / RLTimePhase ("RL" = resource link?)
// For each: every field (name | type | references) and up to ROWS records found by ANY reference = the project id or
// the link id, with every non-empty value. Look for ProjectAssignment = 176 / 168 / 160 / 184 (Dec 26 - Mar 27).
var PROJECT = '25099-29611-ENT LIS Transformation Operational Readiness';   // ✏️
var PERSON = 'Hinna Patel';                                                  // ✏️
var ENTITIES = ['StaffTimePhasedDataMonthly', 'RLTimePhaseMonthly', 'RLTimePhase'];
var ROWS = 8;

function call(method, path, body) {
    var r = new sn_ws.RESTMessageV2();
    r.setHttpMethod(method);
    r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + path);
    r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
    r.setRequestHeader('Content-Type', 'application/json');
    if (body) r.setRequestBody(JSON.stringify(body));
    var res = r.execute();
    return res.getStatusCode() == 200 ? JSON.parse(res.getBody()) : { error: res.getStatusCode() + ' ' + (res.getBody() || '').substring(0, 300) };
}
function q(sql, limit) { var r = call('POST', '/data/query', { q: sql, paging: { from: 0, limit: limit || 200 } }); return r.error ? { error: r.error } : (r.entities || []); }
function show(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v == 'object') return v.value !== undefined ? v.value + (v.unit ? ' ' + v.unit : '') : (v.Name || v.id || JSON.stringify(v));
    return String(v);
}
try {
    var p = q("SELECT Name FROM Project WHERE Name = '" + PROJECT.replace(/'/g, "''") + "'");
    var links = p.length ? q("SELECT Resource.Name FROM RegularResourceLink WHERE WorkItem = '" + p[0].id + "'") : [];
    var link = null; (links.error ? [] : links).forEach(function (l) { if (!link && l.Resource && l.Resource.Name == PERSON) link = l; });
    gs.print('project ' + (p.length ? p[0].id : 'NOT FOUND') + ' | link ' + (link ? link.id : 'NOT FOUND'));
    var ids = [p.length ? p[0].id : null, link ? link.id : null].filter(function (x) { return x; });
    ENTITIES.forEach(function (ent) {
        var d = call('GET', '/metadata/describeEntities?typeNames=' + ent);
        if (d.error || !d.entityDescriptions) { gs.print('\n' + ent + ': ' + (d.error || 'no description')); return; }
        var f = d.entityDescriptions[0].fields;
        gs.print('\n=== ' + ent + ' (' + f.length + ' fields)');
        f.forEach(function (x) { gs.print('   ' + x.name + ' | ' + x.type + ((x.referencedEntities || []).length ? ' -> ' + x.referencedEntities.join(',') : '')); });
        var refs = f.filter(function (x) { return x.type == 'Entity' || (x.referencedEntities || []).length; }).map(function (x) { return x.name; });
        var sel = f.filter(function (x) { return !/^(CreatedBy|LastUpdatedBy|CreatedOn|LastUpdatedOn|EntityType)$/.test(x.name); }).map(function (x) { return x.name; }).slice(0, 60);
        refs.forEach(function (r) {
            ids.forEach(function (id) {
                var rows = q('SELECT ' + sel.join(', ') + ' FROM ' + ent + ' WHERE ' + r + " = '" + id + "'", ROWS);
                if (rows.error) { if (/project|link|resource|user|work/i.test(r)) gs.print('    ' + ent + '.' + r + ' query error: ' + rows.error); return; }
                if (!rows.length) return;
                gs.print('--- ' + ent + ' WHERE ' + r + ' = ' + (id == ids[0] ? 'project' : 'link') + ': ' + rows.length + '+ rows');
                rows.forEach(function (x) {
                    gs.print('     ' + sel.map(function (n) { var v = show(x[n]); return v && v != '0' && !/^0 \w+$/.test(v) ? n + '=' + v : ''; })
                        .filter(function (s) { return s; }).join(' | '));
                });
            });
        });
    });
} catch (err) { gs.print('ERROR: ' + err); }
