// Background / Fix Script (CHANGES DATA - DRY_RUN first): migrated time cards Pending -> Submitted -> Approved
// (= Processed, hours roll up to actual effort), the same steps a person clicks. Business rules ON.
// Same logic as "Time Card Migration - Processed" (VERSION 7: cards created by the migration user), plus SHARD so
// SEVERAL COPIES RUN AT THE SAME TIME without touching the same cards. One copy per shard, each its own fix script /
// background job ("Proceed in Background"). Run each again until "left: 0".
//   2 copies: '0-7', '8-f'     4 copies: '0-3', '4-7', '8-b', 'c-f'
//   8 copies: '0-1', '2-3', '4-5', '6-7', '8-9', 'a-b', 'c-d', 'e-f'
var DRY_RUN = true;                    // ✏️ false = update
var CREATOR_ID = 'ALLE0539';           // ✏️ the migration user (Created by)
var SHARD = '';                        // ✏️ e.g. '0-3'; '' = all
var LIMIT = 2000;                      // ✏️ cards per run
var STEPS = ['Submitted', 'Approved'];

function value(label) {
    var c = new GlideRecord('sys_choice');
    c.addQuery('name', 'time_card'); c.addQuery('element', 'state'); c.addQuery('label', label); c.setLimit(1); c.query();
    return c.next() ? c.getValue('value') : null;
}
var steps = STEPS.map(value), PENDING = value('Pending');
if (steps.indexOf(null) >= 0 || !PENDING) gs.print('STOP: state labels not found ' + JSON.stringify(STEPS));
else {
    var tc = new GlideRecord('time_card');
    tc.addQuery('sys_created_by', CREATOR_ID);
    tc.addQuery('state', PENDING);
    if (SHARD) {
        var hex = '0123456789abcdef', lo = SHARD.charAt(0), hiIdx = hex.indexOf(SHARD.charAt(2)) + 1;
        tc.addQuery('sys_id', '>=', lo);
        if (hiIdx < 16) tc.addQuery('sys_id', '<', hex.charAt(hiIdx));
    }
    tc.query();
    var total = tc.getRowCount(), n = 0, end = {}, start = new Date().getTime();
    while (tc.next() && n < LIMIT) {
        n++;
        if (DRY_RUN) continue;
        var id = tc.getUniqueValue(), c = new GlideRecord('time_card');
        // 12-17: Submitted can auto-approve AND process the card in the same save (approval not required). Setting
        // Approved afterwards fired "Process time card" (State changes to Approved) a SECOND time -> duplicate
        // expense lines. So stop as soon as the card is Approved / Processed.
        steps.forEach(function (v) { c.get(id); var st = c.getDisplayValue('state'); if (st == 'Approved' || st == 'Processed') return;
            c.setValue('state', v); c.update(); });
        c.get(id); var s = c.getDisplayValue('state'); end[s] = (end[s] || 0) + 1;
    }
    var sec = Math.round((new Date().getTime() - start) / 1000);
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + 'shard ' + (SHARD || 'all') + ' | pending ' + total + ' | ' + (DRY_RUN ? 'would move ' : 'moved ') + n +
        ' | left ' + (total - n) + ' | ' + sec + ' s' + (n && !DRY_RUN ? ' (' + (sec / n).toFixed(2) + ' s/card)' : '') + ' | final states ' + JSON.stringify(end));
}
