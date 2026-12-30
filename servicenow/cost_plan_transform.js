// Adaptive Financial Planning lines -> cost_plan. 12-30 (BSMH): ONE cost plan per line, named as in Adaptive (the line's
// cost type, e.g. "Contingency Capex"), planned = the line's total BUDGET, dates = fiscal months of its first and last
// budget month. The staging rows are monthly, so every value below is computed over ALL rows of the same project + line
// in the import set (every row gives the same answer; the first inserts, the rest find nothing to change).
// Transform Map "Import Adaptive Budget Lines": u_import_adaptive_budget_lines -> cost_plan
//   Field map: Use source script, Target field = task,          Coalesce = true -> PART A
//   Field map: Use source script, Target field = name,          Coalesce = true -> PART B
//   Field map: Use source script, Target field = resource_type  (Cost type)     -> PART C
//   Field map: Use source script, Target field = currency                       -> PART D
//   Field map: Use source script, Target field = start_fiscal_period            -> PART E (FIELD = 'start')
//   Field map: Use source script, Target field = end_fiscal_period              -> PART E (FIELD = 'end')
//   Field map: Use source script, Target field = unit_cost                      -> PART G   (Total planned cost = unit cost x 1)
//   Field map: quantity = 1, recurring = false (Use source script: answer = 1; / answer = false;)
//   Transform Scripts: onBefore                                                 -> PART F
// Target field names from the cost_plan dictionary: task, name, resource_type, currency, start_fiscal_period,
// end_fiscal_period, quantity, recurring, unit_cost (confirmed in the dictionary).
// Supersedes the four project-total maps in financials_transform.js for budgets.

// ---------- PART A: field map -> task ----------
answer = (function transformEntry(source) {
    var p = null;                                          // the migrated project OR demand
    ['pm_project', 'dmn_demand'].forEach(function (t) {
        var g = new GlideRecord(t);
        if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g;
    });
    return p ? p.getUniqueValue() : '';
})(source);

// ---------- PART B: field map -> name = the Adaptive line name (its cost type), e.g. "Contingency Capex" ----------
answer = (function transformEntry(source) {
    return (source.u_cost_type + '').trim();
})(source);

// ---------- PART C: field map -> resource_type (cost type, same names in Adaptive and ServiceNow, or an alias) ----------
// COST_TYPE_ALIASES: Adaptive cost types with no ServiceNow cost type of the same name -> the one to use (finance /
// implementation team decide; keep the same list in PART F). Empty = names must match exactly.
answer = (function transformEntry(source) {
    var COST_TYPE_ALIASES = {};          // ✏️ e.g. { 'Other Opex': 'Contingency Opex', 'Other Capex': 'Contingency Capex' }
    var name = (source.u_cost_type + '').trim();
    var t = new GlideRecord('resource_type_definition');
    if (t.get('name', name)) return t.getUniqueValue();
    return COST_TYPE_ALIASES[name] && t.get('name', COST_TYPE_ALIASES[name]) ? t.getUniqueValue() : '';
})(source);

// ---------- PART D: field map -> currency ----------
answer = (function transformEntry(source) {
    var c = new GlideRecord('fx_currency');
    return c.get('code', (source.u_currency + '').trim() || 'USD') ? c.getUniqueValue() : '';
})(source);

// ---------- PART E: field maps -> start_fiscal_period (FIELD = 'start') / end_fiscal_period (FIELD = 'end') ----------
// The fiscal month of the line's FIRST / LAST month with a budget (all rows of this project + line in the import set).
answer = (function transformEntry(source) {
    var FIELD = 'start';                 // ✏️ 'start' in the start_fiscal_period map, 'end' in the end_fiscal_period map
    var r = new GlideRecord(source.getTableName());
    r.addQuery('sys_import_set', source.getValue('sys_import_set'));
    r.addQuery('u_project_correlation_id', source.getValue('u_project_correlation_id'));
    r.addQuery('u_cost_type', source.getValue('u_cost_type'));
    r.query();
    var m = '';
    while (r.next()) {
        var mm = (r.getValue('u_month') || '').substring(0, 7);
        if (!/^\d{4}-\d{2}$/.test(mm) || !parseFloat(r.getValue('u_budget'))) continue;
        if (!m || (FIELD == 'start' ? mm < m : mm > m)) m = mm;
    }
    if (!m) return '';
    var day = m + '-15';                 // the 15th: fiscal periods are stored in UTC (the 1st can fall in the previous month)
    var f = new GlideRecord('fiscal_period');
    f.addQuery('fiscal_type', 'month');
    f.addQuery('fiscal_start_date_time', '<=', day + ' 23:59:59');
    f.addQuery('fiscal_end_date_time', '>=', day + ' 00:00:00');
    f.setLimit(1);
    f.query();
    return f.next() ? f.getUniqueValue() : '';
})(source);

// ---------- PART G: field map -> unit_cost = the line's total BUDGET (sum of its months; re-plan months can be negative) ----------
answer = (function transformEntry(source) {
    var r = new GlideRecord(source.getTableName());
    r.addQuery('sys_import_set', source.getValue('sys_import_set'));
    r.addQuery('u_project_correlation_id', source.getValue('u_project_correlation_id'));
    r.addQuery('u_cost_type', source.getValue('u_cost_type'));
    r.query();
    var sum = 0;
    var seen = {};
    while (r.next()) { var k = r.getValue('u_correlation_id'); if (k && seen[k]) continue; seen[k] = true; sum += parseFloat(r.getValue('u_budget')) || 0; }
    return Math.round(sum * 100) / 100;
})(source);

// ---------- PART F: onBefore - skip what cannot be a cost plan ----------
(function runTransformScript(source, map, log, target) {
    // 12-30 (BSMH): every Adaptive Financial Planning line is a cost plan, planned = its BUDGET. A line whose cost type
    // has PO cost plans on the project is represented by those POs (po_cost_plan_transform.js) -> skipped here.
    // Lines without a PO (e.g. Contingency Capex) -> one cost plan per month, cost type of the same name.
    // The Project Funding records (Total Budget) are still built by the onComplete script (project_funding_transform.js).
    var CREATE_COST_PLANS = true;                          // ✏️ false = no budget-line cost plans at all
    var p = null;                                          // the migrated project OR demand
    ['pm_project', 'dmn_demand'].forEach(function (t) {
        var g = new GlideRecord(t);
        if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g;
    });
    if (!p) { ignore = true; return; }   // not migrated
    // The line's total budget over all its months (re-plan months can be negative): 0 -> no cost plan.
    var r = new GlideRecord(source.getTableName()), sum = 0;
    r.addQuery('sys_import_set', source.getValue('sys_import_set'));
    r.addQuery('u_project_correlation_id', source.getValue('u_project_correlation_id'));
    r.addQuery('u_cost_type', source.getValue('u_cost_type'));
    r.query();
    var seen = {};
    while (r.next()) { var k = r.getValue('u_correlation_id'); if (k && seen[k]) continue; seen[k] = true; sum += parseFloat(r.getValue('u_budget')) || 0; }
    if (Math.abs(sum) < 0.005) { ignore = true; return; }
    // A PM already changed this line's cost plan in ServiceNow -> leave it as it is (BSMH 12-30).
    var ex = new GlideRecord('cost_plan');
    ex.addQuery('task', p.getUniqueValue()); ex.addQuery('name', (source.u_cost_type + '').trim()); ex.setLimit(1); ex.query();
    if (ex.next() && ex.getValue('sys_updated_by') != 'ALLE0539') {
        log.info('Cost plan "' + ex.getValue('name') + '" on ' + p.getValue('number') + ' changed by ' + ex.getValue('sys_updated_by') + ' - left as is');
        ignore = true; return;
    }
    var COST_TYPE_ALIASES = {};          // ✏️ same list as in PART C
    var name = (source.u_cost_type + '').trim();
    var t = new GlideRecord('resource_type_definition');
    if (!t.get('name', name) && !(COST_TYPE_ALIASES[name] && t.get('name', COST_TYPE_ALIASES[name]))) {
        log.warn('No ServiceNow cost type "' + source.u_cost_type + '" - budget line skipped (' + p.getValue('number') + ')');
        ignore = true; return;
    }
    var po = new GlideRecord('cost_plan');                 // POs of this cost type on the project -> the POs are the plan
    po.addQuery('task', p.getUniqueValue()); po.addQuery('resource_type', t.getUniqueValue()); po.addNotNullQuery('u_po_number');
    po.setLimit(1); po.query();
    if (po.hasNext()) ignore = true;
})(source, map, log, target);
