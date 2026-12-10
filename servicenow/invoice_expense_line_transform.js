// OPTION B: Adaptive INVOICES -> fm_expense_line, one expense line per invoice (instead of one per cost type per month).
// Transform Map "Import Adaptive Invoices": u_import_adaptive_invoices -> fm_expense_line
//   Field map: Use source script, Target field = task,              -> PART A
//   Field map: u_correlation_id -> correlation_id   Coalesce = true (if fm_expense_line has no correlation_id field,
//              coalesce on task + short_description instead: PART A and PART B both Coalesce = true)
//   Field map: Use source script, Target field = short_description  -> PART B
//   Field map: u_amount       -> amount (direct)
//   Field map: u_invoice_date -> date   (direct, Date format yyyy-MM-dd)
//   Field map: Use source script, Target field = cost_plan          -> PART C
//   Field map: Use source script, Target field = expense_type       -> PART D (TARGET = 'expense_type')
//   Field map: Use source script, Target field = state              -> PART D (TARGET = 'state', VALUE 'Processed')
//   Transform Scripts: onBefore                                     -> PART E
//   Transform Scripts: onStart                                      -> PART F (removes option A's monthly lines)
// Test on ONE project first (x_mig.adaptive.scope = its PRJ number): Expense Lines = Adaptive invoice list, total = Actual.

// ---------- PART A: field map -> task (the project) ----------
answer = (function transformEntry(source) {
    var p = null;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', source.u_project_correlation_id + '')) p = g; });
    return p ? p.getUniqueValue() : '';
})(source);

// ---------- PART B: field map -> short_description, e.g. "Adaptive invoice 97132 (PO 35000003592)" ----------
answer = (function transformEntry(source) {
    var po = (source.u_po_number + '').trim();
    var v = (source.u_vendor + '').trim(), ds = (source.u_description + '').trim();
    return 'Adaptive invoice ' + (source.u_invoice_number + '').trim() + (po && po != 'undefined' ? ' (PO ' + po + ')' : '') +
        (v && v != 'undefined' ? ' - ' + v : '') + (ds && ds != 'undefined' ? ': ' + ds : '');
})(source);

// ---------- PART C: field map -> cost_plan (the project's cost plan for that month, same funding type) ----------
// Matches option A: cost plans are named "<cost type> <yyyy-MM>". Picks a cost plan of the project whose name ends with
// the invoice month and whose expense type matches the funding type; else leaves it empty (amount still rolls up).
answer = (function transformEntry(source) {
    var month = (source.u_invoice_date + '').substring(0, 7);
    var proj = new GlideRecord('pm_project');
    if (!proj.get('correlation_id', source.u_project_correlation_id + '')) return '';
    var cp = new GlideRecord('cost_plan');
    cp.addQuery('task', proj.getUniqueValue());
    cp.addQuery('name', 'ENDSWITH', month);
    var ft = (source.u_funding_type + '').toLowerCase();
    if (ft == 'capex' || ft == 'opex') cp.addQuery('expense_type', ft);
    cp.setLimit(1); cp.query();
    return cp.next() ? cp.getUniqueValue() : '';
})(source);

// ---------- PART D: field map -> expense_type / state ----------
answer = (function transformEntry(source) {
    var TARGET = 'expense_type';   // ✏️ 'expense_type' or 'state'
    if (TARGET == 'state') return 'processed';                         // ✏️ check the choice VALUE of "Processed"
    var ft = (source.u_funding_type + '').toLowerCase();
    return ft == 'capex' || ft == 'opex' ? ft : '';
})(source);

// ---------- PART E: onBefore - only invoices of migrated projects ----------
(function runTransformScript(source, map, log, target) {
    var ok = false;
    ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!ok && g.get('correlation_id', source.u_project_correlation_id + '')) ok = true; });
    if (!ok || !parseFloat(source.u_amount)) ignore = true;
})(source, map, log, target);

// ---------- PART F: onStart - remove option A's monthly "Adaptive actual:" lines of the projects in this load ----------
// Otherwise the same money is counted twice (monthly line + invoice lines). Business rules ON so actual cost updates.
(function runTransformScript(source, map, log, target) {
    var REMOVE_MONTHLY = true;   // ✏️ false = keep them (only if option A was never loaded)
    if (!REMOVE_MONTHLY) return;
    var projects = {};
    var r = new GlideRecord(source.getTableName()); r.addQuery('sys_import_set', source.getValue('sys_import_set')); r.query();
    while (r.next()) projects[r.getValue('u_project_correlation_id')] = true;
    var n = 0;
    Object.keys(projects).forEach(function (corr) {
        var p = new GlideRecord('pm_project'); if (!p.get('correlation_id', corr)) return;
        var e = new GlideRecord('fm_expense_line'); e.addQuery('task', p.getUniqueValue()); e.addQuery('short_description', 'STARTSWITH', 'Adaptive actual:'); e.query();
        while (e.next()) { e.deleteRecord(); n++; }
    });
    log.info('Option B: removed ' + n + ' monthly "Adaptive actual:" expense lines of ' + Object.keys(projects).length + ' projects');
})(source, map, log, target);
