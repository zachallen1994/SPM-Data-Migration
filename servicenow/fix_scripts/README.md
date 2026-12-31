# Fix scripts (change data)

Run as **System Definition > Fix Scripts**. Each starts with `DRY_RUN = true`: run it once like that, read the
log, then set `DRY_RUN = false` and run again.

| Script | What it does |
|---|---|
| attachments_fix_script.js | Copies Asana / Adaptive files onto the migrated records (run last). `ONLY` = test on a few records. |
| fix_truncated_adaptive_ids.js | Repairs Adaptive correlation ids cut off at 40 characters (lists duplicates, never deletes). |
| timecards_set_processed.js | Moves migrated time cards Pending -> Submitted -> Approved so hours roll up. Test with ONLY_TASK + LIMIT = 1 first. |
| out_of_scope_cleanup.js | Dev clean-up: deletes migrated projects / demands no longer in scope in Adaptive (State, Type) and the records under them, MAX per run. |
| tasks_fast_load_finish.js | After a FAST_LOAD task load: turns the planning rules back on for migrated tasks and recalculates each project. |
| status_history_before_cutoff.js | Removes migrated status reports dated before the cut-off (2025-01-01) - for loads done before the cut-off existed. |
| dev_duplicate_test.js | DEV only: creates / removes one fake project with a demand's Correlation ID to test the duplicate guard. |
| dev_dates_test.js | DEV only: adds a test copy of a staging row (fake id) so a transform INSERTS a test project; 'remove' cleans up. |
| prod_14_duplicate_po_cost_plans.js | Deletes duplicate PO cost plans (same project + PO Number) that have no expense lines; keeps the copy with lines. Run after the POs load. |
| prod_15_duplicate_invoice_lines.js | "MIG Delete duplicate invoice lines": deletes only the extra copies of migrated invoice lines (same project + description + amount), rules off, then rolls the plans up. DRY_RUN = check (PROD: expect groups 0). Run after the invoice transform. |
