// READ-ONLY. Why does a multi-day time card get TWO expense lines? Shows what the processing code sees for one card.
// Process time card (after, State changes to Approved) -> TimeCardProcessHandler.process:
//   dailyRates = new TaskRateAPI(timeCard).getRateForTimecard();
//   new TaskRateProcessor().processTaskTimeCardWithDailyRate(timeCard, dailyRates);   <- creates the expense lines
// This prints dailyRates for a multi-day card and a single-day card. Creates nothing.
// DEV (12-11 clone of PROD) - Erick Moeller, week 12-06-2026.
var CARDS = ['PRJTASK0035792', 'PRJTASK0034628'];   // ✏️ multi-day card (3 days, 2 lines) / single-day card (1 line)
var USER = 'Erick Moeller', WEEK = '2026-12-06';

function show(x, depth) {
    try { return JSON.stringify(x, null, 1).substring(0, 3000); } catch (e) { return String(x); }
}
CARDS.forEach(function (task) {
    var tc = new GlideRecord('time_card');
    tc.addQuery('user.name', USER); tc.addQuery('week_starts_on', WEEK); tc.addQuery('task.number', task);
    tc.query();
    if (!tc.next()) { gs.print(task + ': time card not found'); return; }
    gs.print('=== ' + task + ' | state ' + tc.getDisplayValue('state') + ' | total ' + tc.getValue('total') +
        ' | RA ' + tc.getDisplayValue('resource_assignment') + ' | rate type ' + tc.getDisplayValue('rate_type'));
    var d = new GlideRecord('time_card_daily'); d.addQuery('time_card', tc.getUniqueValue()); d.orderBy('date'); d.query();
    var days = [];
    while (d.next()) if (parseFloat(d.getValue('time_worked'))) days.push(d.getValue('date') + '=' + d.getValue('time_worked'));
    gs.print('dailies with hours: ' + days.join(', ') + ' (' + days.length + ')');
    try {
        var rates = new TaskRateAPI(tc).getRateForTimecard();
        var n = rates && rates.length !== undefined ? rates.length : (rates ? Object.keys(rates).length : 0);
        gs.print('getRateForTimecard returned ' + n + ' entries:');
        gs.print(show(rates));
    } catch (e) { gs.print('getRateForTimecard error: ' + e); }
    var e2 = new GlideRecord('fm_expense_line'); e2.addQuery('time_card', tc.getUniqueValue()); e2.query();
    var lines = [];
    while (e2.next()) lines.push(e2.getValue('number') + ' ' + e2.getValue('date') + ' $' + e2.getValue('amount') + ' created ' + e2.getValue('sys_created_on'));
    gs.print('expense lines: ' + (lines.join(' | ') || 'none (field time_card may differ)'));
});
