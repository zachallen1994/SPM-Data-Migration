// Data Source: "Adaptive Invoices - API"   Type: Custom (Load by Script)          OPTION B (per-invoice actuals)
// Import set table: u_import_adaptive_invoices - create it with these columns (String, 100 unless noted):
//   Correlation ID, Project Correlation ID, Invoice Number, Invoice Date (Date), Amount (Decimal), Funding Type,
//   PO Number, Vendor, Description (String 1000)
// One row per Adaptive INVOICE requisition (requisition type = Invoice) of a migrated project. POs are commitments,
// not actuals - not loaded. Transform: invoice_expense_line_transform.js (-> fm_expense_line, Processed).
// Totals per month equal Adaptive's budget-line ActualRevenue (checked on Sawmill MOB: Jul 402,432.43, Aug 35,046.50).
// BEFORE USE: run background_scripts/requisition_discovery.js and fill the ✏️ field names below from its output.
// Option A (monthly lines from the budget data source) and option B must NOT both be loaded - B replaces A's lines
// (invoice_expense_line_transform.js PART F removes the monthly "Adaptive actual:" lines of each project it loads).
(function loadData(import_set_table, data_source, import_log, last_success_import_time) {

    // ======================= CONFIG ✏️ (from requisition_discovery.js) =======================
    var ENTITY = 'C_Requisition';            // ✏️ requisition entity name
    var PROJECT_FIELD = 'C_RelatedProject';  // ✏️ field pointing at the project ("Related Project")
    var TYPE_FIELD = 'C_RequisitionType';    // ✏️ "Requisition Type" (PO / Invoice)
    var TYPE_INVOICE = 'Invoice';            // ✏️ value meaning invoice
    var NUMBER_FIELD = 'Name';               // ✏️ "Name" = invoice number (e.g. 97132)
    var DATE_FIELD = 'C_InvoiceDate';        // ✏️ "Invoice Date"
    var AMOUNT_FIELDS = ['C_InvoiceTotal'];  // ✏️ amount; if no total field: ['C_InvoiceCapexAmount', 'C_InvoiceOpexAmount'] (summed)
    var FUNDING_FIELD = 'C_FundingType';     // ✏️ "Funding Type" (Capex / Opex); '' = none
    var PO_FIELD = '';                       // ✏️ field linking the invoice to its PO, if any; '' = none
    var VENDOR_FIELD = '';                   // ✏️ vendor / supplier, if any; '' = none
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

    var LABELS = ['Correlation ID', 'Project Correlation ID', 'Invoice Number', 'Invoice Date', 'Amount', 'Funding Type', 'PO Number', 'Vendor', 'Description'];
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
    var select = [PROJECT_FIELD, TYPE_FIELD, NUMBER_FIELD, DATE_FIELD].concat(AMOUNT_FIELDS)
        .concat([FUNDING_FIELD, PO_FIELD, PO_FIELD ? PO_FIELD + '.Name' : '', VENDOR_FIELD]).filter(function (x, i, a) { return x && a.indexOf(x) == i; });

    var rows = 0, skippedType = 0, zero = 0;
    for (var i = 0; i < projects.length; i += 20) {
        var where = '(' + projects.slice(i, i + 20).map(function (id) { return PROJECT_FIELD + " = '" + id + "'"; }).join(' OR ') + ')';
        var from = 0, page;
        do {
            page = post({ q: 'SELECT ' + select.join(', ') + ' FROM ' + ENTITY + ' WHERE ' + where, paging: { from: from, limit: 1000 } });
            (page.entities || []).forEach(function (e) {
                if (String(val(e[TYPE_FIELD])).toLowerCase() != TYPE_INVOICE.toLowerCase()) { skippedType++; return; }
                var amount = AMOUNT_FIELDS.reduce(function (s, f) { return s + money(e[f]); }, 0);
                if (!amount) { zero++; return; }
                var proj = e[PROJECT_FIELD] && e[PROJECT_FIELD].id ? e[PROJECT_FIELD].id : val(e[PROJECT_FIELD]);
                var row = {};
                row[col['correlation id']] = 'ADAPTIVE:' + e.id;
                row[col['project correlation id']] = 'ADAPTIVE:' + proj;
                row[col['invoice number']] = String(val(e[NUMBER_FIELD]));
                row[col['invoice date']] = String(val(e[DATE_FIELD])).substring(0, 10);
                row[col['amount']] = String(Math.round(amount * 100) / 100);
                row[col['funding type']] = FUNDING_FIELD ? String(val(e[FUNDING_FIELD])) : '';
                row[col['po number']] = PO_FIELD ? String(val(e[PO_FIELD])) : '';
                row[col['vendor']] = VENDOR_FIELD ? String(val(e[VENDOR_FIELD])) : '';
                row[col['description']] = 'Adaptive invoice ' + val(e[NUMBER_FIELD]);
                import_set_table.insert(row);
                rows++;
            });
            from += 1000;
        } while (page.paging && page.paging.hasMore);
    }
    import_log.info('Invoices loaded: ' + rows + ' | POs / other types skipped: ' + skippedType + ' | zero amount: ' + zero);
})(import_set_table, data_source, import_log, last_success_import_time);
