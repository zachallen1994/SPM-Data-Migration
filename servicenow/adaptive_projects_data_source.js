// Data Source: "Adaptive Projects - API"   Type: Custom (Load by Script)
// Import set table: u_import_adaptive_projects (built from the Adaptive CSV export)
// Fills the same columns the CSV did, so the existing transform map works unchanged.
(function loadData(import_set_table, data_source, import_log, last_success_import_time) {

    // ✏️ Pilot projects: exact Adaptive names. [] = every project (not yet!).
    var PILOT = ['LAB-LIMA-SIemens Chemstat Implementation',
                 '26137-00000-PAD X-ray Epic Department Build'];

    // Column LABEL in the import table  :  Adaptive API field
    var MAP = {
        'Correlation ID':       'id',
        'Name':                 'Name',
        'Project Description':  'C_ProjectDescription',
        'Manager':              'ProjectManager.DisplayName',
        'Manager Email':        'ProjectManager.Email',     // matches the ServiceNow user (names differ: Joe vs Joseph)
        'Business Sponsor':     'C_BusinessSponser',        // spelled "Sponser" in Adaptive
        'CN#':                  'C_CN',
        'Dept # for Expense':   'C_DeptforExpense',
        'Region':               'C_Region',
        'Next Go-Live Date':    'C_NextGoLiveDate',
        'Planned Finish':       'C_PlannedFinish',
        'Project Funding Type': 'C_ProjectFundingType',
        'Funding Type':         'ExpenseType',
        'State':                'State',
        'Phase':                'Phase',
        'Budget Health':        'C_BudgetHealth',
        'Health':               'C_Health',
        'Resource Health':      'C_ResourceHealth',
        'Risk Health':          'C_RiskHealth',
        'Schedule Health':      'C_ScheduleHealth',
        'Scope Health':         'C_ScopeHealth',
        'Update Notes':         'C_UpdateNotes',
        'Estimate Type':        'C_EstimateType',
        'Request Received':     'C_RequestReceived',
        'Request Assigned':     'C_RequestAssigned',
        'Estimate Complete':    'C_EstimateComplete',
        'Ready For Delivery':   'C_ReadyForDelivery',
        'Project Assigned':     'C_ProjectAssigned',    // -> pm_project.u_project_assigned
        'Schedule Start':       'StartDate',            // label "Schedule Start"  -> start_date (Planned start)
        'Schedule Finish':      'DueDate',              // label "Schedule Finish" -> end_date (Planned end)
        'Business Category':    'C_BusinessCategory',
        'Total Budget':         'C_TotalBudget',
        'Opex Budget':          'C_OpexBudgetNonLabor',
        'Capex Budget':         'C_CapexBudgetNonLabor',
        'Total Actual':         'C_TotalActual',
        'Operating Actuals':    'C_OperatingActuals',
        'Capital Actuals':      'C_CapitalActuals',
        'Schedule % Complete':  'PercentCompleted',         // project % complete -> percent_complete (project_percent_complete_field_map.js)
        'Actual Effort':        'ActualEffort',             // hours logged (Adaptive roll-up) -> demand_actual_effort
        'Portfolio Phase':      'C_PortfolioPhase',         // decides Demand vs Project (demand_project_split.js)
        'Project Pool':         'C_ProjectPool',            // Yes / No
        'Groups':               'C_Groups',                 // multi-pick list (C_WorkItemGroups), comma separated
        'Project Type':         'ProjectType',              // Construction -> always a project (demand_project_split.js)
        'Rate Model':           'RateCard.Name'             // 12-30: the staging column is labelled "Rate Model" (was 'Rate Card' -> never loaded). e.g. BSMH, Default Rate Card -> rate model (reference_by_name_field_map.js)
    };

    // Only these Adaptive Project Types (field ProjectType) are migrated. Values seen on active projects:
    // Project 307, Merger & Acquisition Work-stream 65, Security Investment 37, Internal IT Projects 30,
    // Security Investment Programs 24, Customer Projects 19, Non Project Work 11, Construction 7,
    // Operational Projects 7, Merger & Acquisitions Program 4, Nordic Clarity SOW's 1, blank 2.
    var PROJECT_TYPES = ['Project'];   // ✏️ add 'Construction' if that group says yes

    // Only these Adaptive States (field State) are migrated. Completed / Cancelled projects are out of scope.
    var STATES = ['Active'];           // ✏️ add 'On Hold' (or others) if the client wants them

    // Run settings without editing this script (DEV / TEST / PROD) - system properties override the lists above:
    //   x_mig.adaptive.pilot         project names separated by ;   ('all' = every project)
    //   x_mig.adaptive.states        e.g. Active;On Hold
    //   x_mig.adaptive.project_types e.g. Project
    //   x_mig.adaptive.batch         e.g. 2/7 = the 2nd of 7 equal batches of the projects in scope (blank = all)
    function listProp(name, fallback) {
        var v = (gs.getProperty(name, '') + '').trim();
        if (!v) return fallback;
        return /^all$/i.test(v) ? [] : v.split(/\s*;\s*/).filter(function (x) { return x; });
    }
    PILOT = listProp('x_mig.adaptive.pilot', PILOT);
    STATES = listProp('x_mig.adaptive.states', STATES);
    PROJECT_TYPES = listProp('x_mig.adaptive.project_types', PROJECT_TYPES);
    var BATCH = (gs.getProperty('x_mig.adaptive.batch', '') + '').match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
    import_log.info('Settings: PILOT ' + (PILOT.length ? PILOT.length + ' names' : 'all') + ' | STATES ' + STATES.join(',') +
        ' | TYPES ' + PROJECT_TYPES.join(',') + ' | BATCH ' + (BATCH ? BATCH[1] + ' of ' + BATCH[2] : 'none'));

    // ---------------- nothing to edit below ----------------

    // Column label -> column name, read from the import table itself
    var table = data_source.getValue('import_set_table_name');
    var colByLabel = {};
    var d = new GlideRecord('sys_dictionary');
    d.addQuery('name', table);
    d.addQuery('element', 'STARTSWITH', 'u_');
    d.query();
    var colNames = {};
    while (d.next()) {
        colByLabel[(d.getValue('column_label') || '').toLowerCase().trim()] = d.getValue('element');
        colNames[d.getValue('element')] = true;
    }
    function key(label) { return label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
    for (var lb in MAP) {                         // columns this script created itself: match on the name too
        if (!colByLabel[lb.toLowerCase()] && colNames['u_' + key(lb)]) colByLabel[lb.toLowerCase()] = 'u_' + key(lb);
    }
    for (var label in MAP) {
        if (Object.keys(colNames).length && !colByLabel[label.toLowerCase()]) import_log.warn('No column labelled "' + label + '" in ' + table + ' - skipped');
    }
    if (!Object.keys(colNames).length) {
        // New staging table: one SETUP row makes ServiceNow create the table with a column per MAP label.
        // Stop there - the id columns are created 40 long and must be 100 before the real load.
        var setup = {};
        for (var sl in MAP) setup[key(sl)] = 'SETUP ROW - DELETE ME';
        import_set_table.insert(setup);
        import_log.error('Created staging table ' + table + '. Before the real load: set Max length = 100 on the ' +
            'Correlation ID columns, delete the SETUP row, then run this data source again.');
        return;
    }
    // Adaptive ids are up to 47 characters ("/Project/{AA5A7EA6-...}"), 56 with "ADAPTIVE:". A shorter column
    // cuts them off and nothing can be matched afterwards, so stop here instead.
    d = new GlideRecord('sys_dictionary');
    d.addQuery('name', table);
    d.addQuery('element', 'IN', [colByLabel['correlation id'], colByLabel['parent correlation id'], colByLabel['project correlation id']].join(','));
    d.query();
    var tooShort = [];
    while (d.next()) if (parseInt(d.getValue('max_length'), 10) < 100) tooShort.push(d.getValue('column_label') + ' (' + d.getValue('max_length') + ')');
    if (tooShort.length) { import_log.error('Set Max length to 100 on ' + table + ': ' + tooShort.join(', ')); return; }

    function clean(v) {
        if (v === null || v === undefined) return '';
        if (Array.isArray(v)) return v.map(clean).filter(function (x) { return x; }).join(', ');
        if (typeof v == 'object') {
            if (v.value !== undefined && v.currency !== undefined) return String(v.value);   // Adaptive money -> number
            if (v.value !== undefined && v.unit) {                                          // Adaptive duration -> hours
                var n = parseFloat(v.value) || 0, u = String(v.unit).toLowerCase();
                return String(u.indexOf('day') == 0 ? n * 8 : u.indexOf('min') == 0 ? n / 60 : n);
            }
            if (v.DisplayName) return String(v.DisplayName);
            if (v.Name) return String(v.Name);
            return v.id ? decodeURIComponent(String(v.id).split('/').slice(2).join('/')) : '';   // "/State/Active" -> "Active"; keeps a "/" in the value
        }
        var s = String(v);
        if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.substring(0, 10);              // keep the date only
        // Multi-pick lists come back as "/C_WorkItemRegion/PAD (Paducah)" -> "PAD (Paducah)"
        return s.replace(/(^|[;,]\s*)\/C?_?[A-Za-z_]+\//g, '$1');
    }
    function val(rec, path) {
        var v = rec;
        path.split('.').forEach(function (p) { v = (v === null || v === undefined) ? null : v[p]; });
        return clean(v);
    }

    var select = ['StartDate', 'ProjectType', 'Parent'];
    for (var l in MAP) if (MAP[l] != 'id' && select.indexOf(MAP[l]) < 0) select.push(MAP[l]);
    var where = PILOT.map(function (n) { return "Name = '" + n.replace(/'/g, "''") + "'"; }).join(' OR ');
    var q = 'SELECT ' + select.join(', ') + ' FROM Project' + (where ? ' WHERE ' + where : '');

    var paging = { from: 0, limit: 100 };
    var count = 0, skippedType = 0, skippedState = {}, rows = [];
    while (true) {
        var r = new sn_ws.RESTMessageV2();
        r.setHttpMethod('POST');
        r.setEndpoint(gs.getProperty('x_mig.adaptive.url') + '/data/query');
        r.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
        r.setRequestHeader('Content-Type', 'application/json');
        r.setRequestBody(JSON.stringify({ q: q, paging: paging }));
        var res = r.execute();
        if (res.getStatusCode() != 200) {
            import_log.error('Adaptive error ' + res.getStatusCode() + ': ' + res.getBody());
            return;
        }
        var body = JSON.parse(res.getBody());
        body.entities.forEach(function (e) {
            var type = e.ProjectType && e.ProjectType.id ? decodeURIComponent(String(e.ProjectType.id).split('/').slice(2).join('/')) : '';
            if (PROJECT_TYPES.length && PROJECT_TYPES.indexOf(type) < 0) { skippedType++; return; }
            var state = val(e, 'State');
            if (STATES.length && STATES.indexOf(state) < 0) { skippedState[state || '(blank)'] = (skippedState[state || '(blank)'] || 0) + 1; return; }
            var row = {};
            for (var label in MAP) {
                var colName = colByLabel[label.toLowerCase()];
                if (!colName) continue;
                row[colName] = (MAP[label] == 'id') ? 'ADAPTIVE:' + e.id : val(e, MAP[label]);
            }
            // The project's program (Adaptive Parent = /Program/...). Column "Program Correlation ID", String 100.
            var progCol = colByLabel['program correlation id'];
            var parentId = e.Parent && e.Parent.id ? String(e.Parent.id) : '';
            if (progCol && parentId.indexOf('/Program/') == 0) row[progCol] = 'ADAPTIVE:' + parentId;
            rows.push({ id: e.id, row: row });
        });
        if (!body.paging || !body.paging.hasMore) break;
        paging = body.paging;
    }
    // Batches: same order every run (by Adaptive id), so batch 2 is always the same projects. Projects added in
    // Adaptive between runs can shift the split - a last run with no batch picks up anything missed (re-runs update).
    rows.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    var inScope = rows.length;
    if (BATCH) {
        var n = parseInt(BATCH[1], 10), of = parseInt(BATCH[2], 10), size = Math.ceil(rows.length / of);
        rows = rows.slice((n - 1) * size, n * size);
        import_log.info('Batch ' + n + ' of ' + of + ': ' + rows.length + ' of ' + inScope + ' projects in scope');
    }
    // Adaptive PROGRAMS that are really projects (BA: "Construction Program" = a project under the IT portfolio).
    // Loaded as a project row with Project Type "Program" (demand_project_split.js: always a project;
    // construction_portfolio_transform.js: Program -> IT portfolio). Only with no batch or batch 1, and when PILOT
    // is "all" or names it.
    var PROGRAMS_AS_PROJECTS = ['Construction Program'];   // ✏️ exact Adaptive program names
    if (!BATCH || parseInt(BATCH[1], 10) == 1) PROGRAMS_AS_PROJECTS.forEach(function (pname) {
        if (PILOT.length && PILOT.indexOf(pname) < 0) return;
        var pr = new sn_ws.RESTMessageV2();
        pr.setHttpMethod('POST');
        pr.setEndpoint(gs.getProperty('x_mig.adaptive.url') + '/data/query');
        pr.setRequestHeader('Authorization', 'ApiKey ' + gs.getProperty('x_mig.adaptive.key'));
        pr.setRequestHeader('Content-Type', 'application/json');
        pr.setRequestBody(JSON.stringify({ q: "SELECT Name, Description, StartDate, DueDate, State, Manager.Email, Manager.DisplayName FROM Program WHERE Name = '" +
            pname.replace(/'/g, "''") + "'", paging: { from: 0, limit: 5 } }));
        var pres = pr.execute();
        if (pres.getStatusCode() != 200) { import_log.error('Adaptive program "' + pname + '": ' + pres.getStatusCode() + ' ' + pres.getBody()); return; }
        (JSON.parse(pres.getBody()).entities || []).forEach(function (e) {
            var row = {}, set = function (label, v) { var c = colByLabel[label]; if (c && v) row[c] = v; };
            set('correlation id', 'ADAPTIVE:' + e.id);
            set('name', e.Name);
            set('project description', val(e, 'Description'));
            set('schedule start', val(e, 'StartDate'));
            set('schedule finish', val(e, 'DueDate'));
            set('state', val(e, 'State'));
            set('manager email', val(e, 'Manager.Email'));
            set('manager', val(e, 'Manager.DisplayName'));
            set('project type', 'Program');
            rows.push({ id: e.id, row: row });
            import_log.info('Adaptive program loaded as a project: ' + e.Name);
        });
    });
    rows.forEach(function (r) { import_set_table.insert(r.row); count++; });
    import_log.info('Adaptive projects loaded: ' + count + ' (skipped, other project type: ' + skippedType +
        '; skipped by State: ' + JSON.stringify(skippedState) + ')');
})(import_set_table, data_source, import_log, last_success_import_time);
