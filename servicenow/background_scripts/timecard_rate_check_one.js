// READ-ONLY. For ONE time card: what it was charged (its expense lines) and what the rate model would charge NOW.
// Paste the time card's sys_id (form header right-click > Copy sys_id). Changes nothing.
// rate_func_currency = the rate now. 50 with an empty rate_line = the $50 default (no rate line found, e.g. no group).
var CARD = '097faf3087c91b10c4364047cebb357a';   // ✏️ time card sys_id (Erick Moeller, 07-20-2025, 0.5 h)

var tc = new GlideRecord('time_card');
if (!tc.get(CARD)) gs.print('Time card not found: ' + CARD);
else {
    var hours = parseFloat(tc.getValue('total')) || 0;
    gs.print('Card: ' + tc.getDisplayValue('user') + ' | ' + tc.task.number + ' | week ' + tc.getValue('week_starts_on') +
        ' | ' + tc.getDisplayValue('state') + ' | hours ' + hours + ' | RA ' + (tc.getDisplayValue('resource_assignment') || '(none)') +
        ' | RA group ' + (tc.resource_assignment.group.getDisplayValue() || '(empty)'));

    var l = new GlideRecord('fm_expense_line'); l.addQuery('time_card', CARD); l.orderBy('sys_created_on'); l.query();
    while (l.next()) {
        gs.print('Charged: ' + l.getValue('number') + ' | ' + l.getDisplayValue('state') + ' | rate ' + l.getValue('rate') + ' | amount ' + l.getValue('amount') +
            ' | task ' + l.task.number + ' | created ' + l.getValue('sys_created_on') + ' by ' + l.getValue('sys_created_by'));
        var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', l.getUniqueValue()); cp.query();
        while (cp.next()) gs.print('   project copy: ' + cp.getValue('number') + ' | amount ' + cp.getValue('amount') + ' | task ' + cp.task.number);
    }

    var r = new TaskRateAPI(tc).getRateForTimecard();
    var line = r && r.rateRangeArray && r.rateRangeArray[0] ? r.rateRangeArray[0] : {};
    var rate = parseFloat(line.rate_func_currency) || 0;
    gs.print('Rate now: ' + rate + (line.rate_line ? ' (rate line ' + line.rate_line + ')' : ' (no rate line = default)') +
        ' | would charge ' + Math.round(hours * rate * 100) / 100);
    gs.print('Raw: ' + JSON.stringify(r));
}
