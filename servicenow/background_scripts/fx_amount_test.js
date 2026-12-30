// Background Script (DEV, changes ONE test record): how can a script set the FX currency field
// sn_invst_pln_invst_budget.amount? Part 1 shows how a WORKING record (typed in the workspace) stores it.
// Part 2 tries 4 ways on one record with an empty amount and prints which one sticks.
// 1) a record WITH an amount (type one budget by hand in the workspace first if none is left)
var ok = new GlideRecord('sn_invst_pln_invst_budget'); ok.addNotNullQuery('amount'); ok.setLimit(1); ok.query();
if (ok.next()) {
    var fx = new GlideRecord('fx_currency2_instance');
    if (fx.get(ok.getValue('amount'))) {
        var els = fx.getElements(), out = [];
        for (var i = 0; i < els.size(); i++) { var e = els.get(i); if (e.getName().indexOf('sys_') != 0) out.push(e.getName() + '=' + fx.getValue(e.getName())); }
        gs.print('WORKING amount record: ' + out.join(' | '));
    }
} else gs.print('No budget record with an amount - type one budget in the workspace, then run again');
// 2) try 4 ways on one empty record
var ways = [
    function (r) { r.setValue('amount', 'USD;1.11'); },
    function (r) { r.setDisplayValue('amount', 'USD;2.22'); },
    function (r) { r.amount.setDisplayValue('3.33'); },
    function (r) { r.setValue('amount', '4.44'); }
];
for (var w = 0; w < ways.length; w++) {
    var b = new GlideRecord('sn_invst_pln_invst_budget'); b.addNullQuery('amount'); b.orderByDesc('sys_created_on'); b.setLimit(1); b.query();
    if (!b.next()) { gs.print('no empty record left'); break; }
    try { ways[w](b); b.update(); } catch (e) { gs.print('way ' + (w + 1) + ' error ' + e); }
    var c = new GlideRecord('sn_invst_pln_invst_budget'); c.get(b.getUniqueValue());
    gs.print('way ' + (w + 1) + ' -> amount ' + (c.getDisplayValue('amount') || '(empty)'));
    if (c.getValue('amount')) break;
}
