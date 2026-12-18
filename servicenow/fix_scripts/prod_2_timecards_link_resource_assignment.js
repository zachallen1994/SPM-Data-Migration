// PROD FIX SCRIPT 2 of 2 (proven in DEV: bioMerieux 698, Sawmill 277 linked). Run AFTER fix script 1. Create TWO records:
//   "MIG 2a Link time cards to resource assignment - DRY RUN"  (DRY_RUN = true)
//   "MIG 2b Link time cards to resource assignment - RUN"      (DRY_RUN = false)
// Changes ONE field (time_card.resource_assignment) on migrated cards that have none (or a deleted one), rules OFF:
// no re-costing, no expense line changes, no roll-up of actual hours. Cards already linked are not touched.
// Undo: every change is logged to System Log ("MIGFIX-RA card <sys_id> from <old or empty> to <assignment>").
// Background / Fix Script (CHANGES DATA - DRY_RUN first): link migrated time cards to the person's PROJECT-LEVEL
// resource assignment (so reports can read the resource group from it).
// Why: the time card transform never set time_card.resource_assignment; ServiceNow filled it only when an assignment
// existed on the SAME task at the time. Task-level assignments were then deleted (project level only), so most cards
// have it empty (or pointing at a deleted assignment).
// Match: card.user = assignment.user_resource AND assignment.task = the card's PROJECT (the card's task itself when
// it is the project, else the task's top project). Business rules ON. Test on a few cards first (LIMIT).
var DRY_RUN = true;            // ✏️ false = update
var CREATOR_ID = 'ALLE0539';   // ✏️ migration user
var LIMIT = 200000;            // all cards in one run
var SHARD = '';                // ✏️ run several copies: '0-3', '4-7', '8-b', 'c-f'
var PROJECT = '';              // ✏️ ONE project: its number ('PRJ0013414') or its exact NAME (same in every instance); '' = all migrated cards
var MATCH_BY_EMAIL = true;      // ✏️ true = when the card's user has no assignment, use the assignment of another user record with the SAME email
var BYPASS_RULES = true;       // ✏️ true = set the link with business rules OFF for this one field: needed for Approved /
                               //    Processed cards (rule "Resource assignment cannot be changed for processed time cards").
                               //    Only time_card.resource_assignment changes - no re-costing, no roll-up of actual hours.
var RA = 'sn_plng_att_core_resource_assignment';
gs.print('Settings: DRY_RUN ' + DRY_RUN + ' | LIMIT ' + LIMIT + ' | PROJECT ' + (PROJECT || '(all)'));

var cache = {};
function projectOf(taskId) {
    if (cache.hasOwnProperty('p' + taskId)) return cache['p' + taskId];
    var t = new GlideRecord('planned_task'), p = '';
    if (t.get(taskId)) p = t.getValue('sys_class_name') == 'pm_project' ? taskId : (t.getValue('top_task') || '');
    return (cache['p' + taskId] = p);
}
function assignmentOf(user, project) {
    var k = user + project;
    if (cache.hasOwnProperty(k)) return cache[k];
    var a = new GlideRecord(RA); a.addQuery('task', project); a.addQuery('user_resource', user); a.setLimit(1); a.query();
    if (a.next()) return (cache[k] = a.getUniqueValue());
    // Duplicate users: the card and the assignment can sit on DIFFERENT user records of the same person (e.g. card on
    // inactive CHAP0026, assignment on active CHAP0199 - same email). Then match the assignment by the user's EMAIL.
    var u = new GlideRecord('sys_user'), email = u.get(user) ? (u.getValue('email') || '').toLowerCase().trim() : '';
    if (MATCH_BY_EMAIL && email) {
        var b = new GlideRecord(RA); b.addQuery('task', project); b.addQuery('user_resource.email', email); b.orderByDesc('user_resource.active'); b.setLimit(1); b.query();
        if (b.next()) { byEmail[k] = true; return (cache[k] = b.getUniqueValue()); }
    }
    return (cache[k] = '');
}
var byEmail = {};
function exists(id) { var a = new GlideRecord(RA); return id && a.get(id); }

var tc = new GlideRecord('time_card');
tc.addQuery('sys_created_by', CREATOR_ID);
if (PROJECT) {                 // number or exact name -> the project record
    var pj = new GlideRecord('pm_project');
    if (!pj.get('number', PROJECT) && !pj.get('short_description', PROJECT)) { gs.print('STOP: project "' + PROJECT + '" not found'); tc.addQuery('sys_id', 'none'); }
    else gs.print('Project: ' + pj.getValue('number') + ' ' + pj.getValue('short_description'));
    if (pj.isValidRecord()) tc.addEncodedQuery('task=' + pj.getUniqueValue() + '^ORtask.ref_pm_project_task.top_task=' + pj.getUniqueValue());
}
if (SHARD) {
    var hex = '0123456789abcdef', hi = hex.indexOf(SHARD.charAt(2)) + 1;
    tc.addQuery('sys_id', '>=', SHARD.charAt(0)); if (hi < 16) tc.addQuery('sys_id', '<', hex.charAt(hi));
}
tc.query();
var c = { checked: 0, alreadyOk: 0, linked: 0, wouldLink: 0, noAssignment: 0, failed: 0, left: 0 }, misses = {};
while (tc.next()) {
    var cur = tc.getValue('resource_assignment');
    if (cur && exists(cur)) { c.alreadyOk++; continue; }
    if (c.linked + c.wouldLink + c.noAssignment >= LIMIT) { c.left++; continue; }
    c.checked++;
    var proj = projectOf(tc.getValue('task')), ra = proj ? assignmentOf(tc.getValue('user'), proj) : '';
    if (!ra) {
        c.noAssignment++; var who = tc.getDisplayValue('user'); misses[who] = (misses[who] || 0) + 1;
        if (c.noAssignment <= 8) {          // why: which project did the card resolve to, and which users hold an assignment there
            var t = new GlideRecord('planned_task'); t.get(tc.getValue('task'));
            var same = [];
            if (proj) { var a2 = new GlideRecord(RA); a2.addQuery('task', proj); a2.addQuery('user_resource.name', who); a2.query();
                while (a2.next()) same.push(a2.getValue('number') + ' user ' + a2.user_resource.user_name + ' (' + a2.getValue('user_resource') + ')'); }
            gs.print('MISS | ' + who + ' user ' + tc.user.user_name + ' (' + tc.getValue('user') + ') | card task ' + t.getValue('number') + ' ' + t.getValue('sys_class_name') +
                ' | top task ' + (t.top_task.number || '(empty)') + ' | project found ' + (proj ? 'yes' : 'NO') + ' | same-name assignments there: ' + (same.join('; ') || 'none'));
        }
        continue;
    }
    if (byEmail[tc.getValue('user') + proj]) c.viaEmail = (c.viaEmail || 0) + 1;
    if (DRY_RUN) { c.wouldLink++; continue; }
    if (BYPASS_RULES) tc.setWorkflow(false);
    var oldRa = tc.getValue('resource_assignment') || 'empty';
    tc.setValue('resource_assignment', ra);
    if (tc.update()) { c.linked++; gs.info('MIGFIX-RA card ' + tc.getUniqueValue() + ' from ' + oldRa + ' to ' + ra); } else c.failed++;
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
var top = Object.keys(misses).sort(function (a, b) { return misses[b] - misses[a]; }).slice(0, 15);
if (top.length) gs.print('No project-level assignment for (person: cards): ' + top.map(function (k) { return k + ': ' + misses[k]; }).join(', '));
