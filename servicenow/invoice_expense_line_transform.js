// OPTION B: Adaptive INVOICES (C_Requisitions, type Invoice) -> fm_expense_line, one expense line per invoice.
// Transform Map "Import Adaptive Invoices": source u_adaptive_invoices (label Adaptive Invoices) -> target fm_expense_line, Run business rules ON.
// Field maps (same pattern as the proven "Import Adaptive Actuals" map):
//   1. Use source script, Target task,              Coalesce = true  -> PART A
//   2. Use source script, Target short_description, Coalesce = true  -> PART B
//   3. Use source script, Target cost_plan                           -> PART C
//   4. Use source script, Target resource_type                       -> PART D
//   5. Use source script, Target expense_type                        -> PART E (TARGET = 'expense_type')
//   6. Use source script, Target state                               -> PART E (TARGET = 'state')
//   7. Source u_amount       -> Target amount
//   8. Source u_invoice_date -> Target date   (Date format yyyy-MM-dd)
// Transform scripts:
//   onStart  (Order 100) -> PART G   removes the monthly "Adaptive actual:" lines of these projects (no double count)
//   onBefore (Order 100) -> PART F   skips invoices of projects not migrated / zero amount

// ---------- PART A: field map -> task (the migrated project or demand) ----------
answer = (function transformEntry(source) {
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    return p ? p.getUniqueValue() : '';
})(source);

// ---------- PART B: field map -> short_description (unique per invoice; also the coalesce key) ----------
// e.g. "Adaptive invoice 9494583 (PO 35000003583) - Zones: Zones Quote"
answer = (function transformEntry(source) {
    function s(x) { x = (x + '').trim(); return x == 'undefined' || x == 'null' ? '' : x; }
    var po = s(source.u_po_number), v = s(source.u_vendor), ds = s(source.u_description);
    return ('Adaptive invoice ' + s(source.u_invoice_number) + (po ? ' (PO ' + po + ')' : '') + (v ? ' - ' + v : '') + (ds ? ': ' + ds : '')).substring(0, 160);
})(source);

// ---------- PART C: field map -> cost_plan ("<cost type> <yyyy-MM>" of the invoice month; blank if none) ----------
answer = (function transformEntry(source) {
    var ct = (source.u_cost_type + '').trim(), month = (source.u_invoice_date + '').substring(0, 7);
    if (!ct || ct == 'undefined') return '';
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    if (!p) return '';
    var c = new GlideRecord('cost_plan');
    c.addQuery('task', p.getUniqueValue()); c.addQuery('name', ct + ' ' + month); c.setLimit(1); c.query();
    return c.next() ? c.getUniqueValue() : '';
})(source);

// ---------- PART D: field map -> resource_type (cost type, by name) ----------
answer = (function transformEntry(source) {
    var t = new GlideRecord('resource_type_definition');
    return t.get('name', (source.u_cost_type + '').trim()) ? t.getUniqueValue() : '';
})(source);

// ---------- PART E: field maps -> expense_type and state (choice looked up by label) ----------
// expense_type map: TARGET = 'expense_type' (VALUE = funding type Capex / Opex)
// state map:        TARGET = 'state'        (VALUE = 'Processed' - processed lines roll up to actual cost)
answer = (function transformEntry(source) {
    var TARGET = 'expense_type';   // ✏️ 'expense_type' in map 5, 'state' in map 6
    var VALUE = TARGET == 'state' ? 'Processed' : (source.u_funding_type + '').trim();
    var c = new GlideRecord('sys_choice');
    c.addQuery('name', 'fm_expense_line'); c.addQuery('element', TARGET); c.addQuery('inactive', '!=', true); c.query();
    while (c.next()) {
        if ((c.getValue('label') || '').toLowerCase() == VALUE.toLowerCase() ||
            (c.getValue('value') || '').toLowerCase() == VALUE.toLowerCase()) return c.getValue('value');
    }
    log.warn('fm_expense_line.' + TARGET + ': no choice for "' + VALUE + '"');
    return '';
})(source);

// ---------- PART F: onBefore - only invoices of migrated projects, non-zero ----------
(function runTransformScript(source, map, log, target) {
    var ok = false;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!ok && g.get('correlation_id', source.u_project_correlation_id + '')) ok = true; });
    if (!ok || !parseFloat(source.u_amount)) ignore = true;
})(source, map, log, target);

// ---------- PART G: onStart - remove option A's monthly "Adaptive actual:" lines of the projects in this import set ----------
(function runTransformScript(source, map, log, target) {
    var set = (typeof import_set != 'undefined' && import_set) ? import_set.getUniqueValue() : '';
    if (!set) { log.warn('onStart: import set not found - monthly lines NOT removed'); return; }
    var projects = {};
    var table = import_set.getValue('table_name') || 'u_adaptive_invoices';   // staging table of this import set (DEV: u_adaptive_invoices)
    var r = new GlideRecord(table); r.addQuery('sys_import_set', set); r.query();
    while (r.next()) projects[r.getValue('u_project_correlation_id')] = true;
    var n = 0;
    Object.keys(projects).forEach(function (corr) {
        ['pm_project', 'dmn_demand'].forEach(function (t) {
            var p = new GlideRecord(t); if (!p.get('correlation_id', corr)) return;
            var e = new GlideRecord('fm_expense_line'); e.addQuery('task', p.getUniqueValue()); e.addQuery('short_description', 'STARTSWITH', 'Adaptive actual:'); e.query();
            while (e.next()) { e.deleteRecord(); n++; }
        });
    });
    log.info('Removed ' + n + ' monthly "Adaptive actual:" expense lines of ' + Object.keys(projects).length + ' projects');
})(source, map, log, target);
