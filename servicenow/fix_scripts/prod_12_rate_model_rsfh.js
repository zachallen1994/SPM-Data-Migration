// FIX SCRIPT 12 - set rate model RSFH on migrated projects whose Adaptive rate card is RSFH.
// Why: the projects transform mapped the Adaptive rate card "RSFH" to a rate model named "RFSH" (typo, fixed 12-30).
// No rate model has that name, so those projects were loaded with an EMPTY rate model -> labor priced at the $50
// default. Which projects are RSFH: the rate card on the project's staging row (u_import_adaptive_projects, newest
// row per project); when no staging row is left (import sets are cleaned up after a few days), the project NAME
// contains "-RSFH " (Adaptive naming "26071-35522-RSFH ...").
// Changes ONLY an EMPTY rate model. A project that has another rate model (e.g. set by hand) is listed, not changed.
// Construction projects keep "Construction" (transform rule) - they are skipped.
// Every change is logged: System Log "MIGFIX-RATEMODEL <project> -> RSFH". Proceed in Background.
var DRY_RUN = true;            // ✏️ false = update
var STAGING = 'u_import_adaptive_projects';

var rsfh = new GlideRecord('rate_model');
if (!rsfh.get('name', 'RSFH')) gs.print('STOP: no rate model named RSFH');
else {
    var cardOf = {};                                   // correlation ID -> newest rate card / project type in staging
    var st = new GlideRecord(STAGING);
    if (st.isValid() && st.isValidField('u_rate_card')) {
        st.orderBy('sys_created_on'); st.query();
        while (st.next()) cardOf[st.getValue('u_correlation_id')] = {
            card: (st.getValue('u_rate_card') || '').trim().toLowerCase(),
            type: st.isValidField('u_project_type') ? (st.getValue('u_project_type') || '').trim().toLowerCase() : '' };
    }
    var c = { checked: 0, rsfh: 0, set: 0, wouldSet: 0, alreadyRSFH: 0, otherModel: 0, byName: 0, construction: 0 }, other = [], sample = [];
    var p = new GlideRecord('pm_project');
    p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
    p.query();
    while (p.next()) {
        c.checked++;
        var s = cardOf[p.getValue('correlation_id')], isRsfh;
        if (s) { if (s.type == 'construction') { c.construction++; continue; } isRsfh = s.card == 'rsfh'; }
        else { isRsfh = / ?-RSFH /i.test(' ' + (p.getValue('short_description') || '') + ' '); if (isRsfh) c.byName++; }
        if (!isRsfh) continue;
        c.rsfh++;
        var cur = p.getValue('rate_model');
        if (cur == rsfh.getUniqueValue()) { c.alreadyRSFH++; continue; }
        if (cur) { c.otherModel++; if (other.length < 40) other.push(p.getValue('number') + ' (' + p.getDisplayValue('rate_model') + ')'); continue; }
        if (sample.length < 15) sample.push(p.getValue('number') + ' ' + p.getValue('short_description'));
        if (DRY_RUN) { c.wouldSet++; continue; }
        p.setValue('rate_model', rsfh.getUniqueValue());
        if (p.update()) { c.set++; gs.info('MIGFIX-RATEMODEL ' + p.getValue('number') + ' -> RSFH'); }
    }
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
    gs.print('Set (first 15): ' + (sample.join(' | ') || '(none)'));
    gs.print('RSFH in Adaptive but another rate model in ServiceNow - not changed (first 40): ' + (other.join(', ') || '(none)'));
    gs.print('byName = no staging row left; decided by "-RSFH " in the project name.');
}
