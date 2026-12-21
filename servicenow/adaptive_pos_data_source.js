// Data Source: "Adaptive POs - API"   Type: Custom (Load by Script)
// Business rule (BSMH, 12-16): an Adaptive PO = a ServiceNow COST PLAN; each invoice = an expense line ON its PO's
// cost plan. Budget in Adaptive is entered by hand by the team; Forecast = sum of the POs; Actual = sum of the invoices.
// Import set table: u_adaptive_pos (label Adaptive POs) - create it (System Definition > Tables > New, extends Import
// Set Row) with these String columns, max length 100 unless noted:
//   Correlation ID, Project Correlation ID, PO Number, PO Date (40), Amount (40), Funding Type (40), Cost Type,
//   Vendor, Description (1000)
// One row per Adaptive requisition of type PO on a migrated project. Transform: po_cost_plan_transform.js -> cost_plan.
// Same Adaptive entity and scope logic as adaptive_invoices_data_source.js (x_mig.adaptive.scope: all / latest / list).
// PO amount / received date fields are found by their Adaptive LABEL ("PO Capex Amount", "PO Opex Amount",
// "PO Received Date") - the import log prints the field names it used. Load POs BEFORE invoices.
(function loadData(import_set_table, data_source, import_log, last_success_import_time) {

    // ======================= CONFIG ✏️ =======================
    var ENTITY = 'C_Requisitions';
    var PROJECT_FIELD = 'C_RelatedProject';
    var TYPE_FIELD = 'C_RequisitionType';
    var TYPE_PO = 'PO';                       // ✏️ value meaning PO (/C_C_RequisitionsRequisitionType/PO)
    var NUMBER_FIELD = 'Name';                // PO number, e.g. 63150016081 -> cost_plan.u_po_number
    var FUNDING_FIELD = 'C_LaborFundingType';
    var VENDOR_FIELD = 'C_Vendor';
    var DESC_FIELD = 'Description';
    var COST_TYPE_FIELD = 'C_CategoryNLR';    // Non-Labor category, e.g. Vendor Services Capex
    var AMOUNT_LABELS = ['po capex amount', 'po opex amount'];   // summed = the PO's one-time cost
    var DATE_LABELS = ['po received date'];                      // fiscal month of the cost plan
    var ONLY = [];                            // test: project numbers or names; [] = use the scope property
    // ==========================================================

    var SCOPE = (gs.getProperty('x_mig.adaptive.scope', '') + '').trim(), LATEST = null;
    if (/^all$/i.test(SCOPE)) ONLY = [];
    else if (/^latest$/i.test(SCOPE)) {
        LATEST = {};
        var ls = new GlideRecord('sys_import_set'); ls.addQuery('table_name', 'u_import_adaptive_projects'); ls.orderByDesc('sys_created_on'); ls.setLimit(1); ls.query();
        if (ls.next()) { var lr = new GlideRecord('u_import_adaptive_projects'); lr.addQuery('sys_import_set', ls.getUniqueValue()); lr.query();
            while (lr.next()) if (lr.getValue('u_correlation_id')) LATEST[lr.getValue('u_correlation_id')] = true; }
    } else if (SCOPE) ONLY = SCOPE.split(/\s*;\s*/).filter(function (x) { return x; });

    var LABELS = ['Correlation ID', 'Project Correlation ID', 'PO Number', 'PO Date', 'Amount', 'Funding Type', 'Cost Type', 'Vendor', 'Description'];
    var table = data_source.getValue('import_set_table_name'), col = {};
    var d = new GlideRecord('sys_dictionary'); d.addQuery('name', table); d.addQuery('element', 'STARTSWITH', 'u_'); d.query();
    while (d.next()) col[(d.getValue('column_label') || '').toLowerCase().trim()] = d.getValue('element');
    var missing = LABELS.filter(function (l) { return !col[l.toLowerCase()]; });
    if (missing.length) { import_log.error('Missing columns in ' + table + ': ' + missing.join(', ')); return; }

    var projects = [];
    ['pm_project', 'dmn_demand'].forEach(function (t) {
        var p = new GlideRecord(t); p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:/'); p.query();
        while (p.next()) {
            if (LATEST && !LATEST[p.getValue('correlation_id')]) continue;
            if (ONLY.length && ONLY.indexOf(p.getValue('number')) < 0 && ONLY.indexOf(p.getValue('short_description')) < 0) continue;
            projects.push(p.getValue('correlation_id').replace('ADAPTIVE:', ''));
        }
    });
    import_log.info('POs: projects in scope ' + projects.length);

    function call(method, path, body) {
        var r = new sn_ws.RESTMessageV2(); r.setHttpMethod(method);
        r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + path);
        r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
        r.setRequestHeader('Content-Type', 'application/json'); if (body) r.setRequestBody(JSON.stringify(body));
        var res = r.execute();
        if (res.getStatusCode() != 200) throw res.getStatusCode() + ': ' + res.getBody().substring(0, 300);
        return JSON.parse(res.getBody());
    }
    function val(x) { return x && typeof x == 'object' ? (x.value !== undefined ? x.value : (x.Name || x.id || '')) : (x === null || x === undefined ? '' : x); }
    function money(x) { return parseFloat(val(x)) || 0; }
    function last(x) { return String(val(x)).split('/').pop(); }

    // fields found by label: PO amounts, PO received date, and the general "Category" (fallback cost type)
    var AMOUNT_FIELDS = [], DATE_FIELD = '', CATEGORY_FIELD = '', CATEGORY_REF = false;
    call('GET', '/metadata/describeEntities?typeNames=' + ENTITY).entityDescriptions[0].fields.forEach(function (x) {
        var l = (x.label || '').toLowerCase().trim();
        if (AMOUNT_LABELS.indexOf(l) > -1) AMOUNT_FIELDS.push(x.name);
        if (!DATE_FIELD && DATE_LABELS.indexOf(l) > -1) DATE_FIELD = x.name;
        if (!CATEGORY_FIELD && x.name != COST_TYPE_FIELD && l == 'category') { CATEGORY_FIELD = x.name; CATEGORY_REF = x.type == 'Entity' || (x.referencedEntities || []).length > 0; }
    });
    import_log.info('POs: amount fields ' + (AMOUNT_FIELDS.join(', ') || 'NOT FOUND') + ' | date field ' + (DATE_FIELD || 'NOT FOUND') + ' | category field ' + (CATEGORY_FIELD || 'NOT FOUND'));
    if (!AMOUNT_FIELDS.length) { import_log.error('POs: no PO amount field found - check AMOUNT_LABELS'); return; }

    var select = [PROJECT_FIELD, TYPE_FIELD, NUMBER_FIELD, DATE_FIELD, 'CreatedOn', FUNDING_FIELD, VENDOR_FIELD, DESC_FIELD, COST_TYPE_FIELD + '.Name',
                  CATEGORY_FIELD ? CATEGORY_FIELD + (CATEGORY_REF ? '.Name' : '') : ''].concat(AMOUNT_FIELDS).filter(function (x, i, a) { return x && a.indexOf(x) == i; });
    var rows = 0, other = 0, zero = 0, noDate = 0, noType = 0;
    for (var i = 0; i < projects.length; i += 20) {
        var where = '(' + projects.slice(i, i + 20).map(function (id) { return PROJECT_FIELD + " = '" + id + "'"; }).join(' OR ') + ')';
        var from = 0, page;
        do {
            page = call('POST', '/data/query', { q: 'SELECT ' + select.join(', ') + ' FROM ' + ENTITY + ' WHERE ' + where, paging: { from: from, limit: 1000 } });
            (page.entities || []).forEach(function (e) {
                if (last(e[TYPE_FIELD]).toLowerCase() != TYPE_PO.toLowerCase()) { other++; return; }
                var amount = AMOUNT_FIELDS.reduce(function (s, f) { return s + money(e[f]); }, 0);
                if (!amount) zero++;      // $0 POs are LOADED; the transform (PART F) keeps them only when an invoice uses them
                var date = String(val(DATE_FIELD ? e[DATE_FIELD] : '')).substring(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { noDate++; date = String(val(e.CreatedOn)).substring(0, 10); }   // no received date -> PO created on
                var ct = e[COST_TYPE_FIELD] && e[COST_TYPE_FIELD].Name ? String(e[COST_TYPE_FIELD].Name).trim() : '';
                var fund = FUNDING_FIELD ? last(e[FUNDING_FIELD]).trim() : '';
                if (!ct && CATEGORY_FIELD) {
                    var cat = CATEGORY_REF ? (e[CATEGORY_FIELD] && e[CATEGORY_FIELD].Name ? String(e[CATEGORY_FIELD].Name) : last(e[CATEGORY_FIELD])) : String(val(e[CATEGORY_FIELD]));
                    cat = cat.trim(); if (cat && fund && cat != 'undefined') ct = cat + ' ' + fund;
                }
                if (!ct) noType++;
                var proj = e[PROJECT_FIELD] && e[PROJECT_FIELD].id ? e[PROJECT_FIELD].id : val(e[PROJECT_FIELD]);
                var row = {};
                row[col['correlation id']] = 'ADAPTIVE:' + e.id;
                row[col['project correlation id']] = 'ADAPTIVE:' + proj;
                row[col['po number']] = String(val(e[NUMBER_FIELD])).trim();
                row[col['po date']] = date;
                row[col['amount']] = String(Math.round(amount * 100) / 100);
                row[col['funding type']] = fund;
                row[col['cost type']] = ct;
                row[col['vendor']] = VENDOR_FIELD ? String(val(e[VENDOR_FIELD])) : '';
                row[col['description']] = String(val(e[DESC_FIELD]) || '').substring(0, 1000);
                import_set_table.insert(row);
                rows++;
            });
            from += 1000;
        } while (page.paging && page.paging.hasMore);
    }
    import_log.info('POs loaded: ' + rows + ' | invoices / other types skipped: ' + other + ' | zero amount: ' + zero +
        ' | no received date (used created on): ' + noDate + ' | no cost type: ' + noType);
})(import_set_table, data_source, import_log, last_success_import_time);
