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
    // Cut to the field's REAL length (80 on fm_expense_line): a longer value is stored cut, then no longer equals the
    // coalesce value on the next run -> a duplicate line per run (seen 12-15 on Graybar invoices).
    var max = 80;
    try { max = new GlideRecord('fm_expense_line').getElement('short_description').getED().getLength() || 80; } catch (e) { }
    return ('Adaptive invoice ' + s(source.u_invoice_number) + (po ? ' (PO ' + po + ')' : '') + (v ? ' - ' + v : '') + (ds ? ': ' + ds : '')).substring(0, max);
})(source);

// ---------- PART C: field map -> cost_plan = the project's "<cost type> <yyyy-MM>" plan of the invoice month ----------
// Budget plans exist only for months with an Adaptive BUDGET line. With no plan, ServiceNow put the invoice on a
// "System generated CapEx costplan" (Other Capex) or on the labor plan (Resource_Internal_Capex / Labor Capex).
// So when the plan is missing it is CREATED here: same name / cost type / fiscal month as the budget plans
// (cost_plan_transform.js), planned cost 0 - the budget does not change, the actual lands on the right cost type.
answer = (function transformEntry(source) {
    var ct = (source.u_cost_type + '').trim(), month = (source.u_invoice_date + '').substring(0, 7);
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    if (!p) return '';
    // 12-16 (BSMH): PO = cost plan. The invoice goes on the plan of ITS PO (cost_plan.u_po_number = the invoice's
    // Related PO; po_cost_plan_transform.js loads them - run POs first). No PO plan -> the cost-type plan below.
    // Match order: the PO value as is; then its number (first run of 6+ digits) exactly; then a plan whose PO Number
    // CONTAINS that number. Adaptive PO values seen: "35000003709", "PO# 91040006345 - Enterprise Rx ...".
    var raw = (source.u_po_number + '').trim(), num = (raw.match(/\d{6,}/) || [''])[0];
    if (raw && raw != 'undefined') {
        var tries = [['=', raw]]; if (num) { tries.push(['=', num]); tries.push(['CONTAINS', num]); }
        for (var i = 0; i < tries.length; i++) {
            var pp = new GlideRecord('cost_plan');
            pp.addQuery('task', p.getUniqueValue()); pp.addQuery('u_po_number', tries[i][0], tries[i][1]); pp.setLimit(1); pp.query();
            if (pp.next()) return pp.getUniqueValue();
        }
    }
    if (!ct || ct == 'undefined' || !/^\d{4}-\d{2}$/.test(month)) return '';
    var name = ct;                                 // 12-30: the line's plan, named as in Adaptive (no month)
    var c = new GlideRecord('cost_plan');
    c.addQuery('task', p.getUniqueValue()); c.addQuery('name', name); c.setLimit(1); c.query();
    if (c.next()) return c.getUniqueValue();
    var type = new GlideRecord('resource_type_definition');
    if (!type.get('name', ct)) { log.warn('No ServiceNow cost type "' + ct + '" - invoice ' + source.u_invoice_number + ' has no cost plan'); return ''; }
    var day = month + '-15';                       // the 15th: fiscal periods are stored in UTC (see cost_plan_transform.js PART E)
    var f = new GlideRecord('fiscal_period');
    f.addQuery('fiscal_type', 'month');
    f.addQuery('fiscal_start_date_time', '<=', day + ' 23:59:59');
    f.addQuery('fiscal_end_date_time', '>=', day + ' 00:00:00');
    f.setLimit(1); f.query();
    if (!f.next()) { log.warn('No fiscal month for ' + month + ' - invoice ' + source.u_invoice_number + ' has no cost plan'); return ''; }
    var cur = new GlideRecord('fx_currency'); cur.get('code', 'USD');
    var n = new GlideRecord('cost_plan'); n.initialize();
    n.setValue('task', p.getUniqueValue()); n.setValue('name', name); n.setValue('resource_type', type.getUniqueValue());
    n.setValue('currency', cur.getUniqueValue()); n.setValue('start_fiscal_period', f.getUniqueValue()); n.setValue('end_fiscal_period', f.getUniqueValue());
    n.setValue('unit_cost', 0); n.setValue('quantity', 1); n.setValue('recurring', false);
    return n.insert() || '';
})(source);

// ---------- PART D: field map -> resource_type (cost type, by name) ----------
answer = (function transformEntry(source) {
    var raw = (source.u_po_number + '').trim(), num = (raw.match(/\d{6,}/) || [''])[0], p = null;   // same PO match as PART C
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    if (p && raw && raw != 'undefined') {
        var tries = [['=', raw]]; if (num) { tries.push(['=', num]); tries.push(['CONTAINS', num]); }
        for (var i = 0; i < tries.length; i++) {
            var pp = new GlideRecord('cost_plan'); pp.addQuery('task', p.getUniqueValue()); pp.addQuery('u_po_number', tries[i][0], tries[i][1]); pp.setLimit(1); pp.query();
            if (pp.next() && pp.getValue('resource_type')) return pp.getValue('resource_type');
        }
    }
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
    var r = new GlideRecord('u_adaptive_invoices'); r.addQuery('sys_import_set', set); r.query();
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
