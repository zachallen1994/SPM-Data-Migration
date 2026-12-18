// PROD FIX SCRIPT 8 - set resource assignment EFFORT directly, business rules OFF (no date / actuals checks).
// List each assignment number and the effort it should have. Only the effort field changes.
// Note: rules off = the assignment's allocation records are not rebuilt (capacity views keep the old hours).
// Every change is logged: System Log, message starts "MIGFIX-EFFORT".
var EFFORTS = {                // ✏️ 'RA number': hours
    'RA0038924': 0
};
var RA = 'sn_plng_att_core_resource_assignment', c = { set: 0, notFound: 0 };
Object.keys(EFFORTS).forEach(function (num) {
    var a = new GlideRecord(RA);
    if (!a.get('number', num)) { c.notFound++; gs.print('NOT FOUND ' + num); return; }
    var old = a.getValue('effort');
    a.setWorkflow(false);
    a.setValue('effort', EFFORTS[num]);
    a.update();
    c.set++;
    gs.info('MIGFIX-EFFORT ' + num + ' ' + old + ' -> ' + EFFORTS[num]);
    gs.print(num + ': ' + old + ' -> ' + EFFORTS[num]);
});
gs.print(JSON.stringify(c));
