// FIX SCRIPT 12 - set each migrated project's rate model from its ADAPTIVE RATE CARD (same rules as the projects
// transform, reference_by_name_field_map.js, with the 12-30 fix "RSFH" -> RSFH instead of the typo "RFSH").
// The typo left every RSFH project with an EMPTY rate model. This script reads the rate card from the projects staging
// table (u_import_adaptive_projects, newest row per project) and applies the transform's mapping:
//   Project Type Construction -> Construction | rate card via the alias list | no rate card -> BSMH (BA default).
// Changes projects whose rate model is EMPTY or still the default BSMH (the rate card was never loaded - 12-30). A project whose rate model differs from what Adaptive says is listed,
// not changed (it may have been set by hand). A project with no staging row is listed: run "Load All Records" on the
// Adaptive Projects data source (NO transform) to refill the staging rows, then run this again.
// Every change is logged: System Log "MIGFIX-RATEMODEL <project> -> <model>". Proceed in Background.
var DRY_RUN = true;            // ✏️ false = update
var STAGING = 'u_import_adaptive_projects';
var ALIASES = { 'covenant (ghc)': 'COV', 'uva(ghc)': 'UVA', 'wyandot(ghc)': 'WMH', 'nationwide': 'NCH',
                'rsfh': 'RSFH', 'bsmh': 'BSMH', 'chesapeake(ghc)': 'CRH', 'hampton roads': 'HCPH' };   // same as the transform
var DEFAULT = 'BSMH', BY_PROJECT_TYPE = { 'construction': 'Construction' };

var models = {};
function modelId(name) {
    if (models.hasOwnProperty(name)) return models[name];
    var m = new GlideRecord('rate_model'); m.addQuery('name', name); m.setLimit(1); m.query();
    return (models[name] = m.next() ? m.getUniqueValue() : '');
}
var card = {};                                         // correlation ID -> { card, type } from the newest staging row
var st = new GlideRecord(STAGING);
st.orderBy('sys_created_on'); st.query();
var RC = st.isValidField('u_rate_card') ? 'u_rate_card' : 'u_rate_model';   // staging column labelled "Rate Model"
while (st.next()) { if (!(st.getValue(RC) || '').trim()) continue; card[st.getValue('u_correlation_id')] = {
    card: (st.getValue(RC) || '').trim(),
    type: st.isValidField('u_project_type') ? (st.getValue('u_project_type') || '').trim().toLowerCase() : '' }; }

var c = { projects: 0, set: 0, wouldSet: 0, alreadyRight: 0, different: 0, noStagingRow: 0, noRateModel: 0 }, byModel = {}, diff = [], none = [], missing = {};
var p = new GlideRecord('pm_project');
p.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:');
p.query();
while (p.next()) {
    c.projects++;
    var s = card[p.getValue('correlation_id')];
    if (!s) { c.noStagingRow++; if (none.length < 40) none.push(p.getValue('number')); continue; }
    var v = BY_PROJECT_TYPE[s.type] || s.card;
    if (!v || v == 'undefined' || v == 'null') v = DEFAULT;
    var name = ALIASES[v.toLowerCase()] || v, id = modelId(name);
    if (!id) { c.noRateModel++; missing[name] = (missing[name] || 0) + 1; continue; }
    var cur = p.getValue('rate_model');
    if (cur == id) { c.alreadyRight++; continue; }
    // 12-30: the rate card was never loaded, so the transform gave EVERY project the default BSMH. A project still on
    // BSMH where Adaptive says otherwise is corrected; any other model differing from Adaptive is listed only.
    if (cur && cur == modelId(DEFAULT)) cur = '';
    if (cur) { c.different++; if (diff.length < 40) diff.push(p.getValue('number') + ' has ' + p.getDisplayValue('rate_model') + ', Adaptive says ' + name); continue; }
    byModel[name] = (byModel[name] || 0) + 1;
    if (DRY_RUN) { c.wouldSet++; continue; }
    p.setValue('rate_model', id);
    if (p.update()) { c.set++; gs.info('MIGFIX-RATEMODEL ' + p.getValue('number') + ' -> ' + name); }
}
gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c));
gs.print('Empty rate model filled, by model: ' + JSON.stringify(byModel));
gs.print('Rate model differs from Adaptive - NOT changed (first 40): ' + (diff.join(' | ') || '(none)'));
gs.print('No staging row - load Adaptive Projects (no transform), then run again (first 40): ' + (none.join(', ') || '(none)'));
if (Object.keys(missing).length) gs.print('No ServiceNow rate model with this name: ' + JSON.stringify(missing));
