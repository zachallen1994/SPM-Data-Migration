// Background / Fix Script (CHANGES DATA - DRY_RUN first): set the APPROVED start / end dates of migrated projects
// to their PLANNED start / end dates (Adaptive's dates). Business rules ON. Planned dates are not touched.
// Why: the projects map has no approved-date field maps; ServiceNow fills them at insert (TEST: end = start;
// PROD: the default "tomorrow 08:00"). Run ONCE after the last Adaptive projects load (after batch 7/7 + catch-up),
// or now on the batches already loaded - re-running is safe (only differing records are updated).
// Decision needed first (BA): approved = planned (this script) or blank (set CLEAR = true).
var DRY_RUN = true;          // ✏️ false = update
var CLEAR = false;           // ✏️ true = blank the approved dates instead
var PREFIX = 'ADAPTIVE:';    // ✏️ 'ASANA:' for Asana projects, '' = both
var PROJECTS = [];           // ✏️ test: project numbers, e.g. ['PRJ0010117']; [] = all migrated
var MAX = 1000;              // per run - run again until left: 0
var AS = 'approved_start_date', AE = 'approved_end_date';

var gr = new GlideRecord('pm_project');
if (!gr.isValidField(AS) || !gr.isValidField(AE)) gs.print('STOP: field ' + AS + ' / ' + AE + ' not on pm_project - send me the field names');
else {
    if (PREFIX) gr.addQuery('correlation_id', 'STARTSWITH', PREFIX);
    else gr.addQuery('correlation_id', 'STARTSWITH', 'ADAPTIVE:').addOrCondition('correlation_id', 'STARTSWITH', 'ASANA:');
    if (PROJECTS.length) gr.addQuery('number', 'IN', PROJECTS.join(','));
    gr.query();
    var c = { checked: 0, alreadyRight: 0, noPlannedDates: 0, updated: 0, wouldUpdate: 0, refused: 0, left: 0 };
    while (gr.next()) {
        c.checked++;
        var s = CLEAR ? '' : gr.getValue('start_date'), e = CLEAR ? '' : gr.getValue('end_date');
        if (!CLEAR && (!s || !e)) { c.noPlannedDates++; continue; }
        if ((gr.getValue(AS) || '') == (s || '') && (gr.getValue(AE) || '') == (e || '')) { c.alreadyRight++; continue; }
        if (c.updated + c.wouldUpdate >= MAX) { c.left++; continue; }
        if (DRY_RUN) {
            c.wouldUpdate++;
            if (c.wouldUpdate <= 15) gs.print('would set ' + gr.getValue('number') + ' approved ' + gr.getDisplayValue(AS) + ' / ' + gr.getDisplayValue(AE) +
                ' -> ' + (CLEAR ? '(blank)' : gr.getDisplayValue('start_date') + ' / ' + gr.getDisplayValue('end_date')));
            continue;
        }
        gr.setValue(AS, s); gr.setValue(AE, e);
        if (gr.update()) c.updated++; else c.refused++;
    }
    gs.print((DRY_RUN ? 'DRY RUN ' : '') + JSON.stringify(c) + (c.left ? ' -> run again' : ''));
}
