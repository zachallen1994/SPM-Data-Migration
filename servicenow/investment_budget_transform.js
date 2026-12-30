// Adaptive Financial Planning BUDGET per line -> the "Budget" column per cost type in the project financials
// (table sn_invst_pln_invst_budget "Investment budgets": one record per cost type per fiscal MONTH - found in DEV 12-30
// by typing 324.40 for Contingency Capex in the workspace: 10 monthly records of 32.44).
// Transform Map "Import Adaptive Budget Lines" (u_import_adaptive_budget_lines): Transform Scripts: onComplete
// (Order 200, after the Project Funding onComplete). Runs ONCE when the transform ends.
// Per project + Adaptive line (cost type) in this import set:
//   - SKIP when the project already has Investment budget records of that cost type (a PM entered them, or an earlier
//     load did) - BSMH 12-30: a filled budget is left as it is. To reload a line: delete its records first.
//   - else one record per month with a budget: amount = Adaptive's budget of that month (re-plan months can be negative,
//     kept so the line total matches Adaptive), fiscal_period = that fiscal month, cost type + expense type of the line.
// DEV 12-30: setting the amount directly left it EMPTY -> its fx_currency2_instance record is created here.
// Business rules ON. Fields confirmed in DEV: amount (currency2), expense_type (capex/opex), resource_type,
// investment (-> sn_invst_pln_invst_investment), fiscal_period (month).
(function runTransformScript(source, map, log, target) {
    var CREATOR = 'ALLE0539';
    function s(x) { x = (x + '').trim(); return x == 'undefined' || x == 'null' ? '' : x; }
    var months = {}, types = {}, invCache = {};
    function fiscalMonth(m) {
        if (!/^\d{4}-\d{2}$/.test(m)) return '';
        if (months.hasOwnProperty(m)) return months[m];
        var day = m + '-15';                                   // mid-month: periods are stored in UTC
        var f = new GlideRecord('fiscal_period');
        f.addQuery('fiscal_type', 'month');
        f.addQuery('fiscal_start_date_time', '<=', day + ' 23:59:59');
        f.addQuery('fiscal_end_date_time', '>=', day + ' 00:00:00');
        f.setLimit(1); f.query();
        return (months[m] = f.next() ? f.getUniqueValue() : '');
    }
    function costType(name) {
        if (types.hasOwnProperty(name)) return types[name];
        var t = new GlideRecord('resource_type_definition');
        return (types[name] = t.get('name', name) ? t.getUniqueValue() : '');
    }
    function investmentOf(taskId) {                            // the project's investment record
        if (invCache.hasOwnProperty(taskId)) return invCache[taskId];
        var cp = new GlideRecord('cost_plan');                 // its cost plans carry it (cost_plan.investment)
        if (cp.isValidField('investment')) { cp.addQuery('task', taskId); cp.addNotNullQuery('investment'); cp.setLimit(1); cp.query();
            if (cp.next()) return (invCache[taskId] = cp.getValue('investment')); }
        var inv = new GlideRecord('sn_invst_pln_invst_investment'), found = '';
        ['task', 'project', 'investment', 'investment_id', 'document_id', 'document'].forEach(function (f) {
            if (found || !inv.isValidField(f)) return;
            var g = new GlideRecord('sn_invst_pln_invst_investment'); g.addQuery(f, taskId); g.setLimit(1); g.query();
            if (g.next()) found = g.getUniqueValue();
        });
        return (invCache[taskId] = found);
    }
    // collect: project -> line -> month -> budget
    var lines = {};
    var r = new GlideRecord(map.source_table + '');
    r.addQuery('sys_import_set', import_set.sys_id + '');
    r.query();
    var seenRow = {};                                          // each Adaptive month once (rows can repeat)
    while (r.next()) {
        var key = r.getValue('u_correlation_id'); if (key && seenRow[key]) continue; seenRow[key] = true;
        var corr = r.getValue('u_project_correlation_id'), ct = s(r.getValue('u_cost_type')), m = (r.getValue('u_month') || '').substring(0, 7);
        var b = parseFloat(r.getValue('u_budget')) || 0;
        if (!corr || !ct || !b) continue;
        lines[corr] = lines[corr] || {}; lines[corr][ct] = lines[corr][ct] || {};
        lines[corr][ct][m] = (lines[corr][ct][m] || 0) + b;
    }
    var c = { lines: 0, created: 0, skippedFilled: 0, noProject: 0, noInvestment: 0, noCostType: 0, noMonth: 0 };
    Object.keys(lines).forEach(function (corr) {
        var p = null;
        ['pm_project', 'dmn_demand'].forEach(function (t) { var g = new GlideRecord(t); if (!p && g.get('correlation_id', corr)) p = g; });
        if (!p) { c.noProject++; return; }
        var inv = investmentOf(p.getUniqueValue());
        if (!inv) { c.noInvestment++; log.warn('Investment budget: no investment record for ' + p.getValue('number')); return; }
        Object.keys(lines[corr]).forEach(function (ct) {
            c.lines++;
            var type = costType(ct);
            if (!type) { c.noCostType++; log.warn('Investment budget: no cost type "' + ct + '" (' + p.getValue('number') + ')'); return; }
            var ex = new GlideRecord('sn_invst_pln_invst_budget');
            ex.addQuery('investment', inv); ex.addQuery('resource_type', type); ex.setLimit(1); ex.query();
            if (ex.hasNext()) { c.skippedFilled++; log.info('Investment budget: ' + p.getValue('number') + ' ' + ct + ' already filled - left as is'); return; }
            var exp = /opex$/i.test(ct) ? 'opex' : 'capex';
            Object.keys(lines[corr][ct]).forEach(function (m) {
                var fp = fiscalMonth(m);
                if (!fp) { c.noMonth++; return; }
                var n = new GlideRecord('sn_invst_pln_invst_budget'); n.initialize();
                n.setValue('investment', inv); n.setValue('resource_type', type); n.setValue('expense_type', exp);
                n.setValue('fiscal_period', fp);
                var amt = Math.round(lines[corr][ct][m] * 100) / 100;
                var id = n.insert();
                if (!id) return;
                c.created++;
                // The amount is an FX currency field: it points to an fx_currency2_instance record (DEV 12-30, from a
                // budget typed in the workspace: amount, currency, reference_amount, reference_currency, table, field,
                // parent_record). Scripts setting the value directly left it empty, so the record is built the same way.
                var fx = new GlideRecord('fx_currency2_instance'); fx.initialize();
                fx.setValue('amount', amt); fx.setValue('currency', 'USD');
                fx.setValue('reference_amount', amt); fx.setValue('reference_currency', 'USD');
                fx.setValue('table', 'sn_invst_pln_invst_budget'); fx.setValue('field', 'amount'); fx.setValue('parent_record', id);
                var fxId = fx.insert();
                var bud = new GlideRecord('sn_invst_pln_invst_budget');
                if (fxId && bud.get(id)) { bud.setValue('amount', fxId); bud.update(); }
                var chk = new GlideRecord('sn_invst_pln_invst_budget'); chk.get(id);
                if (!chk.getValue('amount')) c.amountEmpty = (c.amountEmpty || 0) + 1;
            });
        });
    });
    log.info('Investment budgets: ' + JSON.stringify(c));
})(source, map, log, target);
