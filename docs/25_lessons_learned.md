# Lessons learned (collected during the migration; finish at close)

1. **Check the target environment before every load, not after.** Differences between DEV / TEST / PROD (e.g. PART J,
   PARENT_TABLES, column lengths) were found only after a load created wrong data. Deletes and cleanup in SPM are slow
   (Delete Jobs, cross-scope blocks, cascades), so a wrong load costs far more than a 5-minute check. -> docs/24_simple_checklist.md section A.
2. **Design for the access we actually have.** Background scripts are not available in TEST / PROD; every script edit
   meant a new update set. Scripts that must run there are moved once and steered by properties (x_mig.fix.*).
3. **Check what REFERENCES a table before deleting from it.** Deleting task-level resource assignments cleared
   time_card.resource_assignment; Preview Cascade shows only what is deleted, not what points at it.
4. **Map every link reports use, not only the visible fields.** Time card -> resource assignment (resource group in
   labor reports) was never in the mapping.
5. **Business-rule side effects at load time need a dry run on real people.** "Validate Resource availability" set
   effort to 0 for people without an RM schedule (no pps_resource role) - not visible in the import set counts.
6. **Import set String columns default to 40 characters** - correlation ids (46) were cut and every row was ignored.
   Set lengths before the first load.
7. **Keep instructions small.** One step, one check, then the next.
8. **No silent fallbacks to a different measure.** Resource effort fell back to Adaptive "Work" when "Total Project
   Assignment" was blank. Work is not the planned assignment (2x-17x too high, e.g. Grant Saul 26,509 h, Hinna Patel
   8,608 h vs ~4,250 h). A blank source value should stay blank / be reported, not be replaced by another field.
9. **Import set rows are deleted after a few days** (import set cleanup). Keep a copy (export) of staging data needed
   for later checks, e.g. the go-live Resources load.
10. **Coalesce values must fit the target field.** Invoice short descriptions were built to 160 characters but the
    field holds 80; the stored (cut) value never matched again, so every re-run inserted a duplicate line.
11. **Fix resource assignment effort BEFORE linking time cards.** Once a card is linked, the assignment has actuals and
    the rule "Validate Resource Assignment on actuals" refuses effort changes ("Cannot update as there are actuals").
    PROD 12-17: cards were linked first, so part of the Work -> TPA correction (fix script 5) was refused.
12. **Adaptive "Work" is task scheduling, not a project plan.** Work = number of tasks x full time x task dates
    (REL26002: 2,232 h for nearly everyone = 3 tasks at 100%). Loading it fills people's capacity, and the
    availability rule then refuses their real assignments elsewhere ("... is not available"). Use Total Project
    Assignment only; blank = no project-level plan.
13. **Order of the labor / cost fixes (dependencies):** schedules -> assignment effort (Work -> TPA, restore 0s) ->
    reload missing assignments -> link time cards -> rate lines dated back -> POs then invoices -> duplicates,
    re-price and cost plan totals (project_cost_fix.js) LAST, because it recomputes totals from everything above.
14. **Foreground fix scripts stop after ~5 minutes** ("maximum execution time exceeded"); work done so far is kept.
    Use "Proceed in Background" for anything that updates more than a few hundred records.
