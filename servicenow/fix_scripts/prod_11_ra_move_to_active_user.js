// PROD FIX SCRIPT 11 - move resource assignments from an INACTIVE duplicate user to the person's ACTIVE user record.
// Same rule as fix script 1 (time cards): the assignment's resource is inactive AND exactly ONE active user has the same
// email -> resource = that active user. Run DRY_RUN true first and read the lists. Proceed in Background.
//   ambiguous        2+ active users with that email (e.g. Zachary Chapman) - not changed, BSMH decides
//   noActive         no active user with that email (person left) - not changed
//   activeHasRA      the active user ALREADY has an assignment on the same task - not changed (moving would give the
//                    person two assignments on one project; BSMH decides which to keep)
//   hasActuals       time cards are linked to it: the rule "Validate Resource Assignment on actuals" refuses a resource
//                    change. With BYPASS_ACTUALS = true these are moved with business rules OFF, and the assignment's
//                    allocations are re-pointed to the same user (rules off) so capacity follows the person.
// Every change is logged: System Log message "MIGFIX-RAUSER <RA> from <old user> to <new user>".
var DRY_RUN = true;            // ✏️ false = change
var BYPASS_ACTUALS = false;    // ✏️ true = also move assignments that have actuals (rules off, see above)
var RA = 'sn_plng_att_core_resource_assignment';

var c = { inactiveRAs: 0, moved: 0, wouldMove: 0, movedBypass: 0, wouldMoveBypass: 0, hasActualsSkipped: 0, ambiguous: 0,
          noActive: 0, activeHasRA: 0, failed: 0 }, lists = { ambiguous: {}, noActive: {}, activeHasRA: [], failed: [] };
var cache = {};
function activeTwin(uid) {
    if (cache.hasOwnProperty(uid)) return cache[uid];
    var u = new GlideRecord('sys_user'), email = u.get(uid) ? (u.getValue('email') || '').toLowerCase().trim() : '';
    if (!email) return (cache[uid] = '');
    var a = new GlideRecord('sys_user'); a.addQuery('email', email); a.addQuery('active', true); a.query();
    if (a.getRowCount() > 1) return (cache[uid] = 'MANY');
    return (cache[uid] = a.next() ? a.getUniqueValue() : '');
}
var ra = new GlideRecord(RA);
ra.addQuery('user_resource.active', false);
ra.query();
while (ra.next()) {
    c.inactiveRAs++;
    var who = ra.getDisplayValue('user_resource'), old = ra.getValue('user_resource'), to = activeTwin(old);
    if (to == 'MANY') { c.ambiguous++; lists.ambiguous[who] = (lists.ambiguous[who] || 0) + 1; continue; }
    if (!to) { c.noActive++; lists.noActive[who] = (lists.noActive[who] || 0) + 1; continue; }
    var dup = new GlideRecord(RA); dup.addQuery('task', ra.getValue('task')); dup.addQuery('user_resource', to); dup.setLimit(1); dup.query();
    if (dup.next()) { c.activeHasRA++; if (lists.activeHasRA.length < 40) lists.activeHasRA.push(ra.getValue('number') + ' ' + who + ' on ' + ra.getDisplayValue('task') + ' (active user already has ' + dup.getValue('number') + ')'); continue; }
    var tc = new GlideRecord('time_card'); tc.addQuery('resource_assignment', ra.getUniqueValue()); tc.setLimit(1); tc.query();
    var actuals = tc.hasNext();
    if (actuals && !BYPASS_ACTUALS) { c.hasActualsSkipped++; continue; }
    if (DRY_RUN) { if (actuals) c.wouldMoveBypass++; else c.wouldMove++; continue; }
    if (actuals) ra.setWorkflow(false);
    ra.setValue('user_resource', to);
    ra.update();
    var chk = new GlideRecord(RA); chk.get(ra.getUniqueValue());
    if (chk.getValue('user_resource') != to) { c.failed++; if (lists.failed.length < 40) lists.failed.push(ra.getValue('number') + ' ' + who); continue; }
    if (actuals) {                                   // rules off: re-point the allocations to the same user
        var al = new GlideRecord('resource_allocation'); al.addQuery('resource_assignment', ra.getUniqueValue()); al.query();
        while (al.next()) { if (al.isValidField('user') && al.getValue('user') == old) { al.setWorkflow(false); al.setValue('user', to); al.update(); } }
        c.movedBypass++;
    } else c.moved++;
    gs.info('MIGFIX-RAUSER ' + ra.getValue('number') + ' from ' + old + ' to ' + to);
}
function top(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, 30).map(function (k) { return k + ': ' + o[k]; }).join(', ') || '(none)'; }
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
gs.print('Two or more active users (BSMH decides): ' + top(lists.ambiguous));
gs.print('No active user (person left): ' + top(lists.noActive));
gs.print('Active user already on the task (BSMH decides): ' + (lists.activeHasRA.join(' | ') || '(none)'));
if (lists.failed.length) gs.print('Refused by a rule: ' + lists.failed.join(' | '));
