// Adaptive PO -> ServiceNow COST PLAN (one per PO). BSMH 12-16: PO = cost plan, invoice = expense line on it.
// Transform Map "Import Adaptive POs": source u_adaptive_pos (data source adaptive_pos_data_source.js) -> cost_plan,
// Run business rules ON. Field maps:
//   1. Use source script, Target task,                 Coalesce = true -> PART A
//   2. Use source script, Target u_po_number,          Coalesce = true -> PART G  (custom field "PO Number" on cost_plan)
//      12-30: was a direct map. PO Number holds 35 characters; longer Adaptive values ("PO# 60100156458 - Zones IT
//      Equipment (Monitors ...)") were stored cut, never matched the full value again -> one NEW plan per load
//      (Lorain 26082-35074-LOR: 5 copies). PART G cuts the value to the field length so a re-load updates the plan.
//      Existing copies: fix_scripts/prod_14_duplicate_po_cost_plans.js
//   3. Use source script, Target name                                 -> PART B   e.g. "PO 63150016081 - Vendor Services Capex"
//   4. Use source script, Target resource_type (Cost type)            -> PART C
//   5. Use source script, Target currency                             -> PART D
//   6. Use source script, Target start_fiscal_period                  -> PART E
//   7. Use source script, Target end_fiscal_period                    -> PART E (same script: same month)
//   8. Source u_amount -> Target unit_cost  (one-time cost; total planned cost = unit cost x quantity)
//   9. Use source script, Target quantity   -> answer = 1;
//  10. Use source script, Target recurring  -> answer = false;
// Transform script: onBefore (Order 100) -> PART F
// Coalesce = project + PO number (cut to the field length, PART G): a re-run updates the same plan.
// Load POs BEFORE invoices: invoice_expense_line_transform.js PART C puts each invoice on the plan of its PO.

// ---------- PART A: field map -> task (the migrated project or demand) ----------
answer = (function transformEntry(source) {
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    return p ? p.getUniqueValue() : '';
})(source);

// ---------- PART B: field map -> name ----------
answer = (function transformEntry(source) {
    function s(x) { x = (x + '').trim(); return x == 'undefined' || x == 'null' ? '' : x; }
    var max = 100;
    try { max = new GlideRecord('cost_plan').getElement('name').getED().getLength() || 100; } catch (e) { }
    var ct = s(source.u_cost_type);
    return ('PO ' + s(source.u_po_number) + (ct ? ' - ' + ct : '')).substring(0, max);
})(source);

// ---------- PART C: field map -> resource_type (cost type, by name; same alias list as PART F) ----------
answer = (function transformEntry(source) {
    var COST_TYPE_ALIASES = {};          // ✏️ e.g. { 'Travel Capex': 'Other Capex' } - finance decides
    var name = (source.u_cost_type + '').trim();
    var t = new GlideRecord('resource_type_definition');
    if (t.get('name', name)) return t.getUniqueValue();
    return COST_TYPE_ALIASES[name] && t.get('name', COST_TYPE_ALIASES[name]) ? t.getUniqueValue() : '';
})(source);

// ---------- PART D: field map -> currency ----------
answer = (function transformEntry(source) {
    var c = new GlideRecord('fx_currency');
    return c.get('code', 'USD') ? c.getUniqueValue() : '';
})(source);

// ---------- PART E: field maps -> start_fiscal_period AND end_fiscal_period (fiscal month of the PO received date) ----------
answer = (function transformEntry(source) {
    var m = (source.u_po_date + '').substring(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return '';
    var day = m + '-15';                 // the 15th: fiscal periods are stored in UTC (see cost_plan_transform.js PART E)
    var f = new GlideRecord('fiscal_period');
    f.addQuery('fiscal_type', 'month');
    f.addQuery('fiscal_start_date_time', '<=', day + ' 23:59:59');
    f.addQuery('fiscal_end_date_time', '>=', day + ' 00:00:00');
    f.setLimit(1); f.query();
    return f.next() ? f.getUniqueValue() : '';
})(source);

// ---------- PART F: onBefore - skip what cannot be a cost plan (logged) ----------
(function runTransformScript(source, map, log, target) {
    var COST_TYPE_ALIASES = {};          // ✏️ same list as PART C
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    if (!p) { ignore = true; return; }                                             // project not migrated
    // $0 PO: keep it ONLY when an invoice uses it (BSMH 12-21: every invoice on its PO plan; e.g. Boeing PRJ0010232
    // PO 35150014662 = $0 in Adaptive, invoice INV 0001 $778.26). Invoices = staging rows of the Adaptive Invoices load.
    if (!parseFloat(source.u_amount)) {
        var num = ((source.u_po_number + '').match(/\d{6,}/) || [(source.u_po_number + '').trim()])[0];
        var inv = new GlideRecord('u_adaptive_invoices');
        inv.addQuery('u_project_correlation_id', source.u_project_correlation_id + ''); inv.addQuery('u_po_number', 'CONTAINS', num);
        inv.setLimit(1); inv.query();
        if (!num || !inv.hasNext()) { ignore = true; return; }
        log.info('PO ' + source.u_po_number + ' on ' + p.getValue('number') + ': $0 PO kept - an invoice uses it');
    }
    var name = (source.u_cost_type + '').trim(), t = new GlideRecord('resource_type_definition');
    if (!t.get('name', name) && !(COST_TYPE_ALIASES[name] && t.get('name', COST_TYPE_ALIASES[name]))) {
        log.warn('PO ' + source.u_po_number + ' on ' + p.getValue('number') + ': no ServiceNow cost type "' + name + '" - skipped (' + source.u_amount + ')');
        ignore = true; return;
    }
    if (!/^\d{4}-\d{2}/.test(source.u_po_date + '')) {
        log.warn('PO ' + source.u_po_number + ' on ' + p.getValue('number') + ': no PO date - skipped');
        ignore = true;
    }
})(source, map, log, target);

// ---------- PART G: field map -> u_po_number (Coalesce = true), cut to the field's real length ----------
answer = (function transformEntry(source) {
    var max = 35;
    try { max = new GlideRecord('cost_plan').getElement('u_po_number').getED().getLength() || 35; } catch (e) { }
    var v = (source.u_po_number + '').trim();
    return (v == 'undefined' || v == 'null' ? '' : v).substring(0, max);
})(source);
