// Field map script for a REFERENCE field filled from a name in Adaptive (e.g. Rate Card -> the project / task rate
// model). Finds the referenced record by its display name (any case). No match -> blank + a log line; never "undefined".
// In the field map: Use source script = true, Choice action = ignore. Target field = the reference field.
// ✏️ Set the staging column, the referenced table and its name field (rate_card_check.js prints them):
answer = (function transformEntry(source) {
    var SOURCE_COLUMN = source.isValidField('u_rate_card') ? 'u_rate_card' : 'u_rate_model';   // staging column labelled "Rate Model" (12-30)
    var TABLE = 'rate_model';  // pm_project.rate_model -> rate_model (rate_card_check.js in DEV)
    var NAME_FIELD = 'name';   // ✏️ the field holding names like "BSMH"
    // Adaptive rate card -> ServiceNow rate model (confirmed by the BA, DFCT0010737).
    // HCPH = Hamilton County and Hampton Roads (the rate model is named "HCPH" in ServiceNow).
    var ALIASES = {
        'covenant (ghc)': 'COV', 'uva(ghc)': 'UVA', 'wyandot(ghc)': 'WMH', 'nationwide': 'NCH',
        'rsfh': 'RSFH', 'bsmh': 'BSMH', 'chesapeake(ghc)': 'CRH', 'hampton roads': 'HCPH'
    };
    var DEFAULT = 'BSMH';      // no rate card in Adaptive -> BSMH (BA); '' = leave blank

    // Adaptive Project Type -> rate model, whatever the rate card says (BA: Construction projects use "Construction")
    var BY_PROJECT_TYPE = { 'construction': 'Construction' };   // ✏️ project type (lower case) : rate model name

    var v = (source.getValue(SOURCE_COLUMN) || '').trim();
    if (v == 'undefined' || v == 'null') v = '';
    var ptype = source.isValidField('u_project_type') ? (source.getValue('u_project_type') || '').toLowerCase().trim() : '';
    if (BY_PROJECT_TYPE[ptype]) v = BY_PROJECT_TYPE[ptype];
    if (!v) v = DEFAULT;
    if (!v || !TABLE) return '';
    var name = ALIASES[v.toLowerCase()] || v;
    var g = new GlideRecord(TABLE);
    g.addQuery(NAME_FIELD, name);
    g.setLimit(1);
    g.query();
    if (g.next()) return g.getUniqueValue();
    log.warn(TABLE + ': no record named "' + name + '" (Adaptive "' + v + '") on ' + source.getValue('u_name'));
    return '';
})(source);
