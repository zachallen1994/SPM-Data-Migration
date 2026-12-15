// Data Source: "Adaptive Invoices - API"   Type: Custom (Load by Script)          OPTION B (per-invoice actuals)
// Import set table: u_adaptive_invoices (label Adaptive Invoices) - create it with these columns (String, 100 unless noted):
//   Correlation ID, Project Correlation ID, Invoice Number, Invoice Date, Amount, Funding Type, Cost Type,
//   PO Number, Vendor, Description   (all String; Description length 1000)
// One row per Adaptive INVOICE requisition (requisition type = Invoice) of a migrated project. POs are commitments,
// not actuals - not loaded. Transform: invoice_expense_line_transform.js (-> fm_expense_line, Processed).
// Totals per month equal Adaptive's budget-line ActualRevenue (checked on Sawmill MOB: Jul 402,432.43, Aug 35,046.50).
// Field names confirmed on DEV with background_scripts/requisition_discovery.js (12-10).
// Option A (monthly lines from the budget data source) and option B must NOT both be loaded - B replaces A's lines
// (invoice_expense_line_transform.js PART F removes the monthly "Adaptive actual:" lines of each project it loads).
(function loadData(import_set_table, data_source, import_log, last_success_import_time) {

    // ======================= CONFIG ✏️ (from requisition_discovery.js) =======================
    var ENTITY = 'C_Requisitions';           // confirmed (requisition_discovery.js, Sawmill: 18 records)
    var PROJECT_FIELD = 'C_RelatedProject';  // confirmed: Related Project -> Project
    var TYPE_FIELD = 'C_RequisitionType';    // confirmed: /C_C_RequisitionsRequisitionType/PO | /Invoice
    var TYPE_INVOICE = 'Invoice';            // ✏️ value meaning invoice
    var NUMBER_FIELD = 'Name';               // confirmed: invoice number (e.g. 9494583)
    var DATE_FIELD = 'C_InvoiceDate';        // confirmed
    var AMOUNT_FIELDS = ['C_InvoiceTotalAmount'];   // confirmed: Invoice Total Amount (= Capex + Opex)
    var FUNDING_FIELD = 'C_LaborFundingType'; // confirmed: Funding Type -> /C_C_RequisitionsLaborFundingType/Capex
    var PO_FIELD = 'C_RelatedPO1';           // confirmed: Related PO number (String, e.g. 35000003583)
    var VENDOR_FIELD = 'C_Vendor';           // confirmed: Vendor (String)
    var DESC_FIELD = 'Description';          // e.g. 'Zones Quote'
    var COST_TYPE_FIELD = 'C_CategoryNLR';   // Category -> NonLaborResource (the cost type, e.g. Hardware Capex)
    var ONLY = [];                           // test: project numbers or names; [] = use the scope property
    // ==========================================================================================

    var SCOPE = (gs.getProperty('x_mig.adaptive.scope', '') + '').trim(), LATEST = null;
    if (/^all$/i.test(SCOPE)) ONLY = [];
    else if (/^latest$/i.test(SCOPE)) {
        LATEST = {};
        var ls = new GlideRecord('sys_import_set'); ls.addQuery('table_name', 'u_import_adaptive_projects'); ls.orderByDesc('sys_created_on'); ls.setLimit(1); ls.query();
        if (ls.next()) { var lr = new GlideRecord('u_import_adaptive_projects'); lr.addQuery('sys_import_set', ls.getUniqueValue()); lr.query();
            while (lr.next()) if (lr.getValue('u_correlation_id')) LATEST[lr.getValue('u_correlation_id')] = true; }
    } else if (SCOPE) ONLY = SCOPE.split(/\s*;\s*/).filter(function (x) { return x; });

    var LABELS = ['Correlation ID', 'Project Correlation ID', 'Invoice Number', 'Invoice Date', 'Amount', 'Funding Type', 'Cost Type', 'PO Number', 'Vendor', 'Description'];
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
    import_log.info('Invoices: projects in scope ' + projects.length);

    function post(body) {
        var r = new sn_ws.RESTMessageV2(); r.setHttpMethod('POST');
        r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + '/data/query');
        r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
        r.setRequestHeader('Content-Type', 'application/json'); r.setRequestBody(JSON.stringify(body));
        var res = r.execute();
        if (res.getStatusCode() != 200) throw res.getStatusCode() + ': ' + res.getBody().substring(0, 300);
        return JSON.parse(res.getBody());
    }
    function val(x) { return x && typeof x == 'object' ? (x.value !== undefined ? x.value : (x.Name || x.id || '')) : (x === null || x === undefined ? '' : x); }
    function money(x) { return parseFloat(val(x)) || 0; }
    function last(x) { return String(val(x)).split('/').pop(); }   // reference ids like /C_C_RequisitionsRequisitionType/Invoice
    // Cost type: the requisition's Non-Labor "Category" (COST_TYPE_FIELD, e.g. Hardware Capex) is often BLANK. Then it
    // is built from the OTHER "Category" field (Hardware / Travel / Vendor Services / Other) + the funding type (Capex /
    // Opex) -> "Hardware Capex", the ServiceNow cost type names. That field is found by its label "Category".
    var CATEGORY_FIELD = '', CATEGORY_REF = false;
    (function () {
        var r = new sn_ws.RESTMessageV2(); r.setHttpMethod('GET');
        r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + '/metadata/describeEntities?typeNames=' + ENTITY);
        r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
        var res = r.execute(); if (res.getStatusCode() != 200) return;
        JSON.parse(res.getBody()).entityDescriptions[0].fields.forEach(function (x) {
            if (!CATEGORY_FIELD && x.name != COST_TYPE_FIELD && (x.label || '').toLowerCase().trim() == 'category') {
                CATEGORY_FIELD = x.name; CATEGORY_REF = x.type == 'Entity' || (x.referencedEntities || []).length > 0;
            }
        });
    })();
    import_log.info('Invoices: category field ' + (CATEGORY_FIELD || 'NOT FOUND') + (CATEGORY_REF ? ' (reference)' : ''));
    var select = [PROJECT_FIELD, TYPE_FIELD, NUMBER_FIELD, DATE_FIELD].concat(AMOUNT_FIELDS)
        .concat([FUNDING_FIELD, PO_FIELD, VENDOR_FIELD, DESC_FIELD, COST_TYPE_FIELD + '.Name',
                 CATEGORY_FIELD ? CATEGORY_FIELD + (CATEGORY_REF ? '.Name' : '') : '']).filter(function (x, i, a) { return x && a.indexOf(x) == i; });
    var fromNlr = 0, derived = 0, noType = 0;

    var rows = 0, skippedType = 0, zero = 0;
    for (var i = 0; i < projects.length; i += 20) {
        var where = '(' + projects.slice(i, i + 20).map(function (id) { return PROJECT_FIELD + " = '" + id + "'"; }).join(' OR ') + ')';
        var from = 0, page;
        do {
            page = post({ q: 'SELECT ' + select.join(', ') + ' FROM ' + ENTITY + ' WHERE ' + where, paging: { from: from, limit: 1000 } });
            (page.entities || []).forEach(function (e) {
                if (last(e[TYPE_FIELD]).toLowerCase() != TYPE_INVOICE.toLowerCase()) { skippedType++; return; }
                var amount = AMOUNT_FIELDS.reduce(function (s, f) { return s + money(e[f]); }, 0);
                if (!amount) { zero++; return; }
                var proj = e[PROJECT_FIELD] && e[PROJECT_FIELD].id ? e[PROJECT_FIELD].id : val(e[PROJECT_FIELD]);
                var row = {};
                row[col['correlation id']] = 'ADAPTIVE:' + e.id;
                row[col['project correlation id']] = 'ADAPTIVE:' + proj;
                row[col['invoice number']] = String(val(e[NUMBER_FIELD]));
                row[col['invoice date']] = String(val(e[DATE_FIELD])).substring(0, 10);
                row[col['amount']] = String(Math.round(amount * 100) / 100);
                row[col['funding type']] = FUNDING_FIELD ? last(e[FUNDING_FIELD]) : '';
                var ct = e[COST_TYPE_FIELD] && e[COST_TYPE_FIELD].Name ? String(e[COST_TYPE_FIELD].Name).trim() : '';
                if (ct) fromNlr++;
                else {
                    var cat = !CATEGORY_FIELD ? '' : CATEGORY_REF ? (e[CATEGORY_FIELD] && e[CATEGORY_FIELD].Name ? String(e[CATEGORY_FIELD].Name) : last(e[CATEGORY_FIELD])) : String(val(e[CATEGORY_FIELD]));
                    cat = cat.trim(); var fund = FUNDING_FIELD ? last(e[FUNDING_FIELD]).trim() : '';
                    if (cat && fund && cat != 'undefined') { ct = cat + ' ' + fund; derived++; } else noType++;
                }
                row[col['cost type']] = ct;
                row[col['po number']] = PO_FIELD ? String(val(e[PO_FIELD])) : '';
                row[col['vendor']] = VENDOR_FIELD ? String(val(e[VENDOR_FIELD])) : '';
                row[col['description']] = String(val(e[DESC_FIELD]) || '').substring(0, 1000);
                import_set_table.insert(row);
                rows++;
            });
            from += 1000;
        } while (page.paging && page.paging.hasMore);
    }
    import_log.info('Invoices loaded: ' + rows + ' | POs / other types skipped: ' + skippedType + ' | zero amount: ' + zero +
        ' | cost type from Non-Labor category: ' + fromNlr + ' | built from Category + funding: ' + derived + ' | no cost type: ' + noType);
})(import_set_table, data_source, import_log, last_success_import_time);
