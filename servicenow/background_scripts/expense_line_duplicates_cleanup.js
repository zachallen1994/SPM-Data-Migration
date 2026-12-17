// Background / Fix Script (CHANGES DATA - DRY_RUN first): remove DUPLICATE time card expense lines.
// Cause (found 12-17): the processing step set Submitted (which auto-approves AND processes the card when approval
// is not required) and then Approved, which fired "Process time card" a second time -> every card got 2 identical
// originals (and, through "Process Top Task Parent", 2 copies on the project). Fixed in timecards_processed_sharded.js
// and timecard_transform.js PART E.
// Rule: per time card, Processed ORIGINAL lines (Base expense empty) with the same date + amount (amount != 0):
// keep the OLDEST, delete the others AND their project copies (Base expense = the deleted line). Recall pairs
// (positive + negative) differ in amount and are kept. Business rules ON on delete, so task / project actual cost
// roll down. Run on one project first and check the project's Actual cost against Adaptive / hours x rate.
var DRY_RUN = true;            // ✏️ false = delete
var PROJECT = 'PRJ0010360';    // ✏️ one project number; '' = all projects
var LIMIT = 500;               // ✏️ duplicate originals per run; run again until "left: 0"

var q = new GlideRecord('fm_expense_line');
q.addNotNullQuery('time_card'); q.addNullQuery('base_expense');
if (PROJECT) q.addQuery('time_card.top_task.number', PROJECT);
q.orderBy('time_card'); q.orderBy('sys_created_on');
q.query();
var seen = {}, c = { originals: 0, duplicates: 0, deletedOriginals: 0, deletedCopies: 0, amountRemoved: 0, left: 0 }, sample = [];
while (q.next()) {
    if (q.getDisplayValue('state') != 'Processed') continue;
    var amt = parseFloat(q.getValue('amount')) || 0;
    if (!amt) continue;
    c.originals++;
    var key = q.getValue('time_card') + '|' + q.getValue('date') + '|' + amt.toFixed(2);
    if (!seen[key]) { seen[key] = q.getValue('number'); continue; }
    c.duplicates++;
    if (c.deletedOriginals >= LIMIT || (DRY_RUN && c.duplicates > LIMIT)) { c.left++; continue; }
    if (sample.length < 15) sample.push(q.getValue('number') + ' (dup of ' + seen[key] + ') ' + q.getDisplayValue('time_card.user') + ' ' + q.getValue('date') + ' $' + amt);
    var cp = new GlideRecord('fm_expense_line'); cp.addQuery('base_expense', q.getUniqueValue()); cp.query();
    var copies = cp.getRowCount();
    c.amountRemoved += amt;
    if (DRY_RUN) { c.deletedCopies += copies; continue; }
    while (cp.next()) { cp.deleteRecord(); c.deletedCopies++; }
    var del = new GlideRecord('fm_expense_line'); if (del.get(q.getUniqueValue()) && del.deleteRecord()) c.deletedOriginals++;
}
c.amountRemoved = Math.round(c.amountRemoved * 100) / 100;
gs.print((DRY_RUN ? 'DRY RUN (deletedOriginals/Copies = would delete) ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
gs.print('Sample: ' + sample.join(' | '));
gs.print('amountRemoved = labor overstatement removed from the project actual cost (and the same again at task level).');
