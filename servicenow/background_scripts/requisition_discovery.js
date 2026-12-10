// Background Script (read-only, reads ADAPTIVE only): find the Adaptive entity behind "Requisitions" (PO / Invoice rows
// on a project) and its field names, so adaptive_invoices_data_source.js can be configured.
// Prints: 1) entities whose name looks like requisition / invoice / PO / procurement
//         2) for each: every field (name | label | type -> reference)
//         3) the records for PROJECT with the fields that matter (type, number, amounts, dates, project link)
// DEV / TEST / PROD safe. Result also in System Logs, source "requisition_discovery".
var PROJECT = '25032-30789-RSFH Sawmill MOB Build';   // ✏️ exact Adaptive project name (has 18 requisitions)
var EXTRA = [];
var ONLY_ENTITIES = ['C_Requisitions', 'C_FAInvoices'];   // ✏️ just these (found in the first run); [] = every candidate                                       // ✏️ add entity names here if step 1 misses it, e.g. ['C_Requisition']
function out(m) { gs.print(m); }
function call(method, path, body) {
    var r = new sn_ws.RESTMessageV2();
    r.setHttpMethod(method);
    r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + path);
    r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
    r.setRequestHeader('Content-Type', 'application/json');
    if (body) r.setRequestBody(JSON.stringify(body));
    var res = r.execute();
    return res.getStatusCode() == 200 ? JSON.parse(res.getBody()) : { error: res.getStatusCode() + ' ' + res.getBody().substring(0, 200) };
}
function v(x) { return x && typeof x == 'object' ? (x.value !== undefined ? x.value : (x.Name || x.id || JSON.stringify(x))) : x; }
try {
    var proj = ((call('POST', '/data/query', { q: "SELECT Name FROM Project WHERE Name = '" + PROJECT.replace(/'/g, "''") + "'" }).entities) || [])[0];
    out('Project: ' + (proj ? proj.id : 'NOT FOUND'));
    var all = (call('GET', '/metadata/listEntities').typeNames || []);
    var names = ONLY_ENTITIES.length ? ONLY_ENTITIES : all.filter(function (n) { return /requisit|invoice|purchase|^c_po|procure|commit|spend/i.test(n); }).concat(EXTRA);
    out('1. candidate entities: ' + (names.join(', ') || '(none)') + '  | total entities: ' + all.length);
    names.forEach(function (ent) {
        var d = call('GET', '/metadata/describeEntities?typeNames=' + ent);
        if (d.error || !d.entityDescriptions) { out('2. ' + ent + ': ' + (d.error || 'no description')); return; }
        var f = d.entityDescriptions[0].fields;
        out('\n2. ' + ent + ' (' + f.length + ' fields)');
        f.forEach(function (x) { out('   ' + x.name + ' | ' + (x.label || '') + ' | ' + x.type + (x.referencedEntities ? ' -> ' + x.referencedEntities.join(',') : '')); });
        if (!proj) return;
        // fields that point at a project / work item
        var refs = f.filter(function (x) { return (x.referencedEntities || []).some(function (e) { return /project|workitem/i.test(e); }); }).map(function (x) { return x.name; });
        var want = f.filter(function (x) { return /type|name|number|amount|total|date|capex|opex|vendor|supplier|po|invoice|state|status|description/i.test(x.name + ' ' + (x.label || '')); })
                    .map(function (x) { return x.name; }).slice(0, 30);
        refs.forEach(function (r) {
            var res = call('POST', '/data/query', { q: 'SELECT ' + want.concat([r]).filter(function (x, i, a) { return a.indexOf(x) == i; }).join(', ') +
                ' FROM ' + ent + ' WHERE ' + r + " = '" + proj.id + "'", paging: { from: 0, limit: 25 } });
            if (res.error) { out('3. ' + ent + '.' + r + ': ' + res.error); return; }
            out('3. ' + ent + ' WHERE ' + r + ' = project: ' + (res.entities || []).length + ' records');
            (res.entities || []).slice(0, 6).forEach(function (e) {
                out('   ' + Object.keys(e).filter(function (k) { return k != 'id' && v(e[k]) !== null && v(e[k]) !== '' && v(e[k]) !== undefined; })
                    .map(function (k) { return k + '=' + v(e[k]); }).join(' | '));
            });
        });
    });
} catch (err) { out('ERROR: ' + err); }
