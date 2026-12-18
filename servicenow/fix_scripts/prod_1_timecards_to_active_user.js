// PROD FIX SCRIPT 1 of 2 (proven in DEV: bioMerieux 316 cards moved). Create TWO fix script records with this code:
//   "MIG 1a Time cards to active user - DRY RUN"  (DRY_RUN = true)   -> run first, read the output
//   "MIG 1b Time cards to active user - RUN"      (DRY_RUN = false)  -> run after the dry run looks right
// Changes ONE field (time_card.user) on migrated cards, business rules OFF: no re-costing, no expense line changes.
// Undo: every change is logged to System Log (Source/message starts with "MIGFIX-USER card <sys_id> from <old> to <new>").
// Background / Fix Script (CHANGES DATA - DRY_RUN first): move migrated time cards from an INACTIVE duplicate user record
// to the person's ACTIVE user record (same email). Example: April Bryant - cards on her inactive record are hidden from
// general users (sys_user query rule) and drop out of labor reports.
// Why: the time card load matched users by email; several people have more than one user record with the same email,
// and the record used was deactivated after go-live (e.g. Zachary Chapman: cards on inactive CHAP0026).
// Rule: card user is inactive AND exactly ONE active user has the same email -> card.user = that active user.
//       0 active users  -> "noActive"  (person left, or email differs) - listed, not changed
//       2+ active users -> "ambiguous" (BSMH must say which is real, e.g. Zachary Chapman CHAP0025 / CHAP0199) - listed
// Run this BEFORE timecards_link_resource_assignment.js (then the cards match the assignments by user directly).
// Only the card's user changes. Approved / Processed cards refuse field changes with rules on -> BYPASS_RULES.
var DRY_RUN = true;            // ✏️ false = update
var CREATOR_ID = 'ALLE0539';   // ✏️ migration user (only migrated cards)
var LIMIT = 200000;            // all cards in one run
var PROJECT = '';              // ✏️ one project: number or exact name; '' = all migrated cards
var BYPASS_RULES = true;       // ✏️ true = set the user with business rules OFF (needed for Approved / Processed cards)

var tc = new GlideRecord('time_card');
tc.addQuery('sys_created_by', CREATOR_ID);
tc.addQuery('user.active', false);
if (PROJECT) {
    var pj = new GlideRecord('pm_project');
    if (!pj.get('number', PROJECT) && !pj.get('short_description', PROJECT)) { gs.print('STOP: project "' + PROJECT + '" not found'); tc.addQuery('sys_id', 'none'); }
    else tc.addEncodedQuery('task=' + pj.getUniqueValue() + '^ORtask.ref_pm_project_task.top_task=' + pj.getUniqueValue());
}
tc.query();
var cache = {}, c = { inactiveCards: 0, moved: 0, wouldMove: 0, noActive: 0, ambiguous: 0, noEmail: 0, failed: 0, left: 0 };
var lists = { noActive: {}, ambiguous: {}, moves: {} };
function activeTwin(userId) {                     // '' = none, 'MANY' = more than one, else the active user's sys_id
    if (cache.hasOwnProperty(userId)) return cache[userId];
    var u = new GlideRecord('sys_user'), email = u.get(userId) ? (u.getValue('email') || '').toLowerCase().trim() : '';
    if (!email) return (cache[userId] = 'NOEMAIL');
    var a = new GlideRecord('sys_user'); a.addQuery('email', email); a.addQuery('active', true); a.query();
    var n = a.getRowCount();
    if (n == 1 && a.next()) return (cache[userId] = a.getUniqueValue() + '|' + a.getValue('user_name'));
    return (cache[userId] = n > 1 ? 'MANY' : '');
}
while (tc.next()) {
    c.inactiveCards++;
    var who = tc.getDisplayValue('user') + ' (' + tc.user.user_name + ')', t = activeTwin(tc.getValue('user'));
    if (t == 'NOEMAIL') { c.noEmail++; continue; }
    if (!t) { c.noActive++; lists.noActive[who] = (lists.noActive[who] || 0) + 1; continue; }
    if (t == 'MANY') { c.ambiguous++; lists.ambiguous[who] = (lists.ambiguous[who] || 0) + 1; continue; }
    if (c.moved + c.wouldMove >= LIMIT) { c.left++; continue; }
    var to = t.split('|'), key = who + ' -> ' + to[1];
    lists.moves[key] = (lists.moves[key] || 0) + 1;
    if (DRY_RUN) { c.wouldMove++; continue; }
    if (BYPASS_RULES) tc.setWorkflow(false);
    var oldUser = tc.getValue('user');
    tc.setValue('user', to[0]);
    if (tc.update()) { c.moved++; gs.info('MIGFIX-USER card ' + tc.getUniqueValue() + ' from ' + oldUser + ' to ' + to[0]); } else c.failed++;
}
function top(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, 25).map(function (k) { return k + ': ' + o[k]; }).join(', ') || '(none)'; }
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
gs.print('Moves (person: cards): ' + top(lists.moves));
gs.print('No active user with the same email (person left / email differs): ' + top(lists.noActive));
gs.print('Two or more active users with the same email (BSMH to decide): ' + top(lists.ambiguous));
