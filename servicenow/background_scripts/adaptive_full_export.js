// Background Script (READ-ONLY on Adaptive, writes ATTACHMENTS only): full export of Adaptive entities BEFORE access ends.
// For each entity in ENTITIES: reads every field the API describes (scalars as values, references as their id),
// pages through ALL records (or WHERE), and saves them as CSV attachments on the data source record "ATTACH_TO"
// (one file per entity per PART_ROWS rows, e.g. "adaptive_Project_part1.csv"). Attachments are not cleaned up like
// import sets. Download them afterwards (record -> paperclip) and keep them somewhere safe.
// Run one or a few entities per run (big ones alone: Timesheet, RegularResourceLink, NonLaborResourceTimePhase).
// If an entity fails with "too many fields", lower FIELDS_PER_QUERY: the fields are then read in several queries
// and joined by record id.
var ENTITIES = ['Project', 'Program', 'Task', 'Milestone'];      // ✏️ see the list at the bottom
var WHERE = {};                       // ✏️ optional filter per entity, e.g. { 'Timesheet': "ReportedDate >= 2020-01-01" }
var ATTACH_TO = 'Adaptive Projects - API';   // ✏️ name of a sys_data_source record to hold the files
var PART_ROWS = 20000;                // rows per CSV file
var FIELDS_PER_QUERY = 200;           // ✏️ lower (e.g. 60) if the API refuses very wide queries
var PAGE = 500;                       // records per API page

function call(method, path, body) {
    var r = new sn_ws.RESTMessageV2();
    r.setHttpMethod(method); r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + path);
    r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
    r.setRequestHeader('Content-Type', 'application/json'); r.setHttpTimeout(120000);
    if (body) r.setRequestBody(JSON.stringify(body));
    var res = r.execute();
    if (res.getStatusCode() != 200) throw res.getStatusCode() + ': ' + String(res.getBody()).substring(0, 400);
    return JSON.parse(res.getBody());
}
function cell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v == 'object') v = v.value !== undefined ? v.value + (v.unit ? ' ' + v.unit : '') : (v.id || v.Name || JSON.stringify(v));
    v = String(v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
var ds = new GlideRecord('sys_data_source');
if (!ds.get('name', ATTACH_TO)) { gs.print('STOP: no data source named "' + ATTACH_TO + '"'); }
else {
    var att = new GlideSysAttachment();
    ENTITIES.forEach(function (ent) {
        var t0 = new Date().getTime();
        try {
            var fields = call('GET', '/metadata/describeEntities?typeNames=' + ent).entityDescriptions[0].fields
                .map(function (f) { return f.name; }).filter(function (n) { return n && n != 'id'; });
            var groups = [];
            for (var g = 0; g < fields.length; g += FIELDS_PER_QUERY) groups.push(fields.slice(g, g + FIELDS_PER_QUERY));
            var rows = {}, order = [];
            groups.forEach(function (grp) {
                var paging = { from: 0, limit: PAGE };
                var q = 'SELECT ' + grp.join(', ') + ' FROM ' + ent + (WHERE[ent] ? ' WHERE ' + WHERE[ent] : '');
                while (true) {
                    var b = call('POST', '/data/query', { q: q, paging: paging });
                    (b.entities || []).forEach(function (e) {
                        if (!rows[e.id]) { rows[e.id] = { id: e.id }; order.push(e.id); }
                        grp.forEach(function (f) { rows[e.id][f] = e[f]; });
                    });
                    if (!b.paging || !b.paging.hasMore) break;
                    paging = b.paging;
                }
            });
            var header = ['id'].concat(fields).map(cell).join(','), part = 0;
            for (var i = 0; i < order.length || (i == 0 && part == 0); i += PART_ROWS) {
                part++;
                var lines = [header];
                order.slice(i, i + PART_ROWS).forEach(function (id) {
                    var r = rows[id]; lines.push(['id'].concat(fields).map(function (f) { return cell(r[f]); }).join(','));
                });
                att.write(ds, 'adaptive_' + ent + '_part' + part + '.csv', 'text/csv', lines.join('\n'));
                if (!order.length) break;
            }
            gs.print(ent + ': ' + order.length + ' records, ' + fields.length + ' fields, ' + part + ' file(s), ' +
                Math.round((new Date().getTime() - t0) / 1000) + ' s');
        } catch (e) { gs.print(ent + ': FAILED ' + e); }
    });
}
// Entities used by the migration (all seen in this repo): Project, Program, Task, Milestone, RegularResourceLink,
// Timesheet, NonLaborResourceLink, NonLaborResourceLinkDirect, NonLaborResourceTimePhase, C_Requisitions (POs +
// invoices), C_StatusHistory, Risk, Issue, C_PMOLessonsLearned, AttachmentLink, User,
// StaffTimePhasedDataMonthly (monthly project assignment hours), RLTimePhaseMonthly.
