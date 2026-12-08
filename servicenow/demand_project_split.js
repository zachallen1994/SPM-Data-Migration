// Demand vs Project split, by Adaptive Portfolio Phase (rule from the BA).
// One load (Adaptive Projects - API -> u_import_adaptive_projects), two transform maps:
//   Import Adaptive Projects Transform Map  -> pm_project   : onBefore = PART A
//   Import Adaptive Demands Transform Map   -> dmn_demand   : onBefore = PART B
// A phase not in either list (or blank) is skipped by BOTH maps and logged, for the BA to decide.
// The CURRENT phase decides: a record that moved from demand to project in Adaptive (or back) becomes the right
// type, and the record of the other type from an earlier load is removed (REMOVE_OTHER), with a log line.
// Its related records (tasks, risks, time...) are loaded again under the new record by the later steps.
// ALWAYS_PROJECT: Adaptive project types that are always a project, whatever the phase (BA: Construction; 'program' =
// an Adaptive program loaded as a project, e.g. Construction Program).
// Needs the staging column "Project Type" (projects data source).

// ---------- PART A: onBefore on the PROJECT map ----------
(function runTransformScript(source, map, log, target) {
    var DEMAND = ['pending portfolio assignment', 'in portfolio discovery', 'on hold pending requestor', 'on hold pending requester',
                  'on hold estimate complete - with ocio', 'on hold estimate complete - pending sow'];
    var PROJECT = ['ready for pm assignment', 'pm assigned', 'analyst run'];
    var ALWAYS_PROJECT = ['construction', 'program'];
    var FORCE_PROJECT = [];   // ✏️ exact Adaptive project NAMES (or ADAPTIVE: correlation ids) to load as a PROJECT whatever the phase
    var forced = FORCE_PROJECT.indexOf((source.u_name + '').trim()) > -1 || FORCE_PROJECT.indexOf(source.u_correlation_id + '') > -1;
    var type = (source.getValue('u_project_type') || '').toLowerCase().trim();
    var phase = (source.u_portfolio_phase + '').toLowerCase().replace(/[–—-]/g, '-').replace(/\s+/g, ' ').trim();
    if (forced || PROJECT.indexOf(phase) > -1 || ALWAYS_PROJECT.indexOf(type) > -1) {  // load as project
        var REMOVE_OTHER = true;                                              // ✏️ remove the demand from an earlier load
        var dm = new GlideRecord('dmn_demand');
        if (dm.get('correlation_id', source.u_correlation_id + '')) {
            var gone = REMOVE_OTHER && dm.deleteRecord();             // false when a rule / ACL blocks the delete
            log.warn('Now a project in Adaptive (phase "' + source.u_portfolio_phase + '"): ' + source.u_name + '. Old demand ' +
                dm.getValue('number') + (gone ? ' removed.' : REMOVE_OTHER ? ' could NOT be removed (blocked) - remove it by hand.' : ' kept - remove it by hand.'));
        }
        return;
    }
    if (DEMAND.indexOf(phase) < 0) log.warn('Unmapped Portfolio Phase "' + source.u_portfolio_phase + '" on ' + source.u_correlation_id);
    ignore = true;                                                            // demand or unmapped: not a project
})(source, map, log, target);

// ---------- PART B: onBefore on the DEMAND map ----------
(function runTransformScript(source, map, log, target) {
    var DEMAND = ['pending portfolio assignment', 'in portfolio discovery', 'on hold pending requestor', 'on hold pending requester',
                  'on hold estimate complete - with ocio', 'on hold estimate complete - pending sow'];
    var ALWAYS_PROJECT = ['construction', 'program'];                                    // same list as PART A
    var FORCE_PROJECT = [];   // ✏️ SAME list as PART A
    if (FORCE_PROJECT.indexOf((source.u_name + '').trim()) > -1 || FORCE_PROJECT.indexOf(source.u_correlation_id + '') > -1) { ignore = true; return; }
    if (ALWAYS_PROJECT.indexOf((source.getValue('u_project_type') || '').toLowerCase().trim()) > -1) { ignore = true; return; }
    var phase = (source.u_portfolio_phase + '').toLowerCase().replace(/[–—-]/g, '-').replace(/\s+/g, ' ').trim();
    if (DEMAND.indexOf(phase) > -1) {                                         // load as demand
        var REMOVE_OTHER = true;                                              // ✏️ remove the project from an earlier load
        var pr = new GlideRecord('pm_project');
        if (pr.get('correlation_id', source.u_correlation_id + '')) {
            var gone = REMOVE_OTHER && pr.deleteRecord();             // false when a rule / ACL blocks the delete
            log.warn('Now a demand in Adaptive (phase "' + source.u_portfolio_phase + '"): ' + source.u_name + '. Old project ' +
                pr.getValue('number') + (gone ? ' removed.' : REMOVE_OTHER ? ' could NOT be removed (blocked) - remove it by hand.' : ' kept - remove it by hand.'));
        }
        return;
    }
    ignore = true;                                                            // project or unmapped (logged by PART A)
})(source, map, log, target);
