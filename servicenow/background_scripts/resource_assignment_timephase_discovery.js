// Background Script (read-only, reads ADAPTIVE only; DEV): where does Adaptive keep the MONTHLY "Project Assignment"
// hours of the Resource Planning View (e.g. Hinna Patel on 25099 LIS Operational Readiness: Dec 26 176, Jan 27 168,
// Feb 27 160, Mar 27 184)? Total Project Assignment is often blank and Work is not the assignment, so the resource
// load must sum these months instead.
// Prints: 1) the person's RegularResourceLink on the project (id, TotalAssignment, Work)
//         2) every Adaptive entity whose name contains "TimePhase", its reference fields, and - where a reference
//            points at the link - the monthly rows with every number / duration field
// Changes nothing. Compare the printed months with the Resource Planning View; tell Claude which entity.field matches.
var PROJECT = '25099-29611-ENT LIS Transformation Operational Readiness';   // ✏️ exact Adaptive project name
var PERSON = 'Hinna Patel';                                                  // ✏️ exact Adaptive resource name
var FROM_MONTH = '2026-12', ROWS = 6;                                        // ✏️ months to print (Dec 26 .. May 27)

function call(method, path, body) {
    var r = new sn_ws.RESTMessageV2();
    r.setHttpMethod(method);
    r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + path);
    r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
    r.setRequestHeader('Content-Type', 'application/json');
    if (body) r.setRequestBody(JSON.stringify(body));
    var res = r.execute();
    return res.getStatusCode() == 200 ? JSON.parse(res.getBody()) : { error: res.getStatusCode() + ' ' + (res.getBody() || '').substring(0, 200) };
}
function q(sql) { var r = call('POST', '/data/query', { q: sql, paging: { from: 0, limit: 200 } }); return r.error ? { error: r.error } : (r.entities || []); }
function show(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v == 'object') return v.value !== undefined ? v.value + (v.unit ? ' ' + v.unit : '') : (v.id || JSON.stringify(v));
    return String(v);
}
try {
    var p = q("SELECT Name FROM Project WHERE Name = '" + PROJECT.replace(/'/g, "''") + "'");
    if (p.error || !p.length) { gs.print('Project not found: ' + (p.error || PROJECT)); }
    else {
        var links = q("SELECT Resource.Name, TotalAssignment, Work FROM RegularResourceLink WHERE WorkItem = '" + p[0].id + "'");
        var link = null;
        (links.error ? [] : links).forEach(function (l) { if (!link && l.Resource && l.Resource.Name == PERSON) link = l; });
        if (!link) gs.print('No RegularResourceLink for ' + PERSON + ' on the project ' + (links.error || '(' + links.length + ' links)'));
        else {
            gs.print('1. link ' + link.id + ' | TotalAssignment ' + show(link.TotalAssignment) + ' | Work ' + show(link.Work));
            var all = call('GET', '/metadata/listEntities').typeNames || [];
            var tp = all.filter(function (n) { return /timephase/i.test(n); });
            gs.print('2. TimePhase entities: ' + tp.join(', '));
            tp.forEach(function (ent) {
                var d = call('GET', '/metadata/describeEntities?typeNames=' + ent);
                if (d.error || !d.entityDescriptions) { gs.print('   ' + ent + ': ' + (d.error || 'no description')); return; }
                var f = d.entityDescriptions[0].fields;
                var refs = f.filter(function (x) { return x.type == 'Entity' || (x.referencedEntities || []).length; });
                var nums = f.filter(function (x) { return /duration|double|integer|decimal|number|money|percent/i.test(x.type); }).map(function (x) { return x.name; });
                gs.print('\n   ' + ent + ' | refs: ' + refs.map(function (x) { return x.name + '->' + (x.referencedEntities || []).join('/'); }).join(', ') +
                    ' | number fields: ' + nums.join(', '));
                refs.forEach(function (r) {
                    var rows = q('SELECT Date, ' + nums.join(', ') + ' FROM ' + ent + ' WHERE ' + r.name + " = '" + link.id + "'");
                    if (rows.error) { if (/link/i.test(r.name + (r.referencedEntities || []).join(''))) gs.print('   ' + ent + '.' + r.name + ': ' + rows.error); return; }
                    gs.print('   ' + ent + ' WHERE ' + r.name + ' = link: ' + rows.length + ' rows');
                    rows.filter(function (x) { return (show(x.Date) || '').substring(0, 7) >= FROM_MONTH; })
                        .sort(function (a, b) { return show(a.Date) < show(b.Date) ? -1 : 1; }).slice(0, ROWS)
                        .forEach(function (x) {
                            gs.print('     ' + show(x.Date).substring(0, 10) + ' | ' + nums.map(function (n) { var v = show(x[n]); return v && v != '0' && v != '0 Hours' ? n + '=' + v : ''; })
                                .filter(function (s) { return s; }).join(' | '));
                        });
                });
            });
        }
    }
} catch (err) { gs.print('ERROR: ' + err); }
