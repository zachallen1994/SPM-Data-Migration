// Background Script (READ-ONLY): WHY are cards still priced at the $50 default after the re-price?
// For each card that expense_line_reprice.js counts as "stillDefault", prints what the rate engine sees:
//   user (active?), week, resource assignment, its group, the rate line found (if any) and its rate.
// Then a summary by group: "no rate line" = the group has no rate line for that date (Chad adds one);
// "rate 0" = a rate line was found but its rate is 0 (e.g. RML0002242; Chad fixes or removes it);
// "no group" = the card's assignment has no group (BSMH sets the group / primary resource group).
var PROJECTS = ['PRJ0010215'];   // ✏️ project numbers
var DEFAULT_RATE = 50;
var MAX_LINES = 60;              // ✏️ detail lines to print

function choice(label) { var c = new GlideRecord('sys_choice'); c.addQuery('name', 'fm_expense_line'); c.addQuery('element', 'state'); c.addQuery('label', label); c.query(); return c.next() ? c.getValue('value') : ''; }
var PROCESSED = choice('Processed');
var summary = {}, printed = 0, total = 0;
var p = new GlideRecord('pm_project'); p.addQuery('number', 'IN', PROJECTS.join(',')); p.query();
while (p.next()) {
    var byCard = {};
    var o = new GlideRecord('fm_expense_line');
    o.addQuery('time_card.top_task', p.getUniqueValue()); o.addNotNullQuery('time_card'); o.addNullQuery('base_expense'); o.addQuery('state', PROCESSED);
    o.query();
    while (o.next()) { var a = parseFloat(o.getValue('amount')) || 0; if (!a) continue;
        (byCard[o.getValue('time_card')] = byCard[o.getValue('time_card')] || []).push(a); }
    Object.keys(byCard).forEach(function (cardId) {
        if (byCard[cardId].length != 1) return;
        var tc = new GlideRecord('time_card'); if (!tc.get(cardId)) return;
        var hours = parseFloat(tc.getValue('total')) || 0;
        if (!hours || Math.abs(byCard[cardId][0] - hours * DEFAULT_RATE) > 0.01) return;   // not at the default
        var res = new TaskRateAPI(tc).getRateForTimecard(), rl = res && res.rateRangeArray && res.rateRangeArray[0] ? res.rateRangeArray[0] : {};
        var rate = parseFloat(rl.rate_func_currency) || 0;
        if (rl.rate_line && rate && rate != DEFAULT_RATE) return;                           // would be re-priced
        total++;
        var grp = tc.resource_assignment.group.getDisplayValue() || '';
        var why = !tc.getValue('resource_assignment') ? 'no assignment linked' : !grp ? 'no group on assignment' : !rl.rate_line ? 'no rate line for group' : !rate ? 'rate line with rate 0' : 'rate line = 50';
        var k = (grp || '(no group)') + ' -> ' + why;
        summary[k] = (summary[k] || 0) + 1;
        if (printed++ < MAX_LINES) gs.print(tc.getDisplayValue('user') + (tc.user.active == true ? '' : ' (INACTIVE user)') +
            ' | week ' + tc.getValue('week_starts_on') + ' | ' + hours + ' h | RA ' + (tc.getDisplayValue('resource_assignment') || '(none)') +
            ' | group ' + (grp || '(empty)') + ' | rate line ' + (rl.rate_line || '(none)') + ' | rate ' + (rl.rate_func_currency || '-') + ' | ' + why);
    });
}
gs.print('---- ' + total + ' cards still at $' + DEFAULT_RATE + ' - by group and reason:');
Object.keys(summary).sort(function (a, b) { return summary[b] - summary[a]; }).forEach(function (k) { gs.print(summary[k] + '  ' + k); });
