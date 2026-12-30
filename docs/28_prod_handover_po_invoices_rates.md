# PROD handover - POs/invoices and labor rates (run by the BSMH team)
Status 12-21: our PROD access is removed. BSMH admins run these steps. Send this list once every item marked
"TO PREPARE" is ready. Run in the order shown.

## Fix A - Invoices on their PO cost plan (proven in DEV on Sawmill PRJ0010215)
Goal: each PO is a cost plan; each migrated invoice expense line sits on its PO's plan; the old migrated budget-line
cost plans are removed (BSMH confirmed 12-21: plans created by the migration can go, even if edited since).
The invoice lines already in PROD are KEPT and re-pointed (DEV: created 12-15, updated 12-16 onto the PO plans).

1. Commit the update set from DEV (configuration only):
   - Table u_adaptive_pos, data source "Adaptive POs - API", transform map "Import Adaptive POs"
   - Transform map "Import Adaptive Invoices" (PARTS B, C, D) and its data source (CATEGORY_FIELD)
   - Budget Lines map: cost_plan_transform.js PART F with CREATE_COST_PLANS = false
   - Fix scripts 3, 7, 9, 10 (all in servicenow/fix_scripts/)
   - Fix script 3 "Delete old budget cost plans" (servicenow/fix_scripts/prod_3_delete_old_budget_cost_plans.js)
   Check after commit: PO map coalesce = task + PO Number; u_adaptive_pos column lengths.
2. One project first: system property x_mig.adaptive.scope = Sawmill's PRJ number.
   a. POs: Load All Records -> Transform -> Transform again (2nd run: 0 inserted).
   b. Invoices: Load All Records -> Transform. EXPECT updated = number of invoices, inserted 0.
      STOP if inserted > 0 (stored short descriptions differ -> would duplicate invoices); send us one example.
   c. Fix script 3: DRY_RUN true, then false (Proceed in Background).
   d. Check: Cost Plans = PO plans + Resource_Internal_* ; each invoice line on its PO plan; Actual cost unchanged.
3. All projects: scope = all; repeat 2a-2c the same day (until fix script 3 runs, Planned cost counts old + PO plans).

DEV result 12-21 (all projects): POs 413 inserted (42 errors = existing PO plans with invoices, already correct);
invoices 0 inserted, moved onto PO plans; 6 invoices left on a cost-type plan (their PO was not created - no cost
type in Adaptive). Fix script 3: 65 projects with POs, 531 old plans deleted, 7 kept (still have lines).
Decision (BSMH 12-21): the 310 projects WITHOUT POs in Adaptive KEEP their migrated budget-line cost plans.
Invoice field maps cost_plan / resource_type must be the 12-21 version (PO match: as is, number, contains number).
PO data source loads $0 POs; PO map PART F keeps a $0 PO only when an invoice uses it (12-21).
DEV final 12-21: 4 invoices left on cost-type plans, all expected (PO PENDING, PO 1234 test project, travel
reimbursement, PO 91180000722 has no category in Adaptive - BSMH to set it, then reload POs + invoices + fix script 3).

## Fix B - Labor at the rate model instead of the $50 default
1. Rate lines (DATA - not in any update set): in PROD Rate Lines list, filter the rate models Chad confirms
   (BSMH, COV, CRH, NCH, UVA, WMH, HCPH ...). Check no group has two lines. Update All -> Start date = 01-01-2020.
   Nothing re-prices by itself; safe any time before step 3.
2. Duplicate time card expense lines (prerequisite: the re-price skips cards that still have 2 lines):
   Fix script 7 (servicenow/fix_scripts/prod_7_expense_line_duplicates.js): DRY_RUN false, PROJECTS [], SHARD '',
   TASK_ROLLUPS false, Proceed in Background. Status: NOT run in PROD (12-21) - BSMH team runs it.
3. Re-price migrated labor still at $50 (proven on Sawmill in DEV: 221 cards -> $49, 39 -> $0 non-billable).
   Fix script 9 (servicenow/fix_scripts/prod_9_expense_line_reprice.js): DRY_RUN true, then false. Background.
4. Open question (TO CHECK in DEV): resource assignment planned cost was also calculated at $50 - does it
   recalculate after step 1, or does each assignment need "Recalculate Resource Cost"?

## Last - once, after Fix A and Fix B
Cost plan totals and monthly breakdowns are running sums; moving invoices (A) and re-pricing (B) make them drift.
Recompute once at the end: fix script 10 (servicenow/fix_scripts/prod_10_cost_plan_actuals_recompute.js),
DRY_RUN true, then false. Background.
Project Actual cost is correct throughout (it sums the lines).

## 12-30 model change (BSMH): every Adaptive Financial Planning line is budgeted AND planned
Proven in DEV on Change Healthcare Cardiology (PRJ0010337): Budget 371,549.99 = Planned 371,549.99 = Adaptive.
- Cost plans: a line WITH POs = its PO plans (PO transform); a line WITHOUT POs = one plan named as in Adaptive
  (e.g. "Contingency Capex"), planned = the line's total budget, dates = fiscal months of its first/last budget month
  (cost_plan_transform.js PARTS B, E (FIELD start/end), F, G). A plan a PM changed (updated by someone else) is left.
- Budget column per cost type = Investment budgets (sn_invst_pln_invst_budget), one record per line per month from
  Adaptive (investment_budget_transform.js, onComplete Order 200). The amount is an FX currency field: the script
  creates its fx_currency2_instance. A cost type that already has budget records is skipped (PM entered it).
- Project Funding onComplete (project_funding_transform.js) is TURNED OFF: Total Budget = Project Funding +
  Investment budgets, so both would double the budget. Existing migration Project Funding records are deleted.
- Budget data source loads each Adaptive month once (each month came in twice).
- Invoices without a PO go on the line's plan ("<cost type>", no month).
Order (per instance): budget-lines map + data source + invoice map + fix script 3 updated -> funding onComplete
inactive -> Delete Job: project_funding, Created by = ALLE0539 AND Updated by = ALLE0539 AND Task.Correlation ID
starts with ADAPTIVE -> POs load+transform -> fix script 14 (duplicate PO plans, dry run, real) -> Budget Lines load+transform -> Invoices load+transform ->
fix script 13 (invoice_lines_rollup: flips each moved invoice line Pending -> Processed so its PO / line plan gets the
actual - DEV 12-30 confirmed by hand on PRJ0010115) -> Delete Old Cost Plans (dry run, real) -> at the very end fix script 10 (cost plan actuals).

- Budget Lines: run ONLY the "Import Adaptive Budget Lines" map. Do NOT run "Import Adaptive Actuals" (old model: it
  adds monthly "Adaptive actual:" lines that double count invoices / time cards).

## 12-30 Duplicate PO cost plans (all instances)
PO Number (cost_plan.u_po_number) holds 35 characters. Longer Adaptive PO values were stored cut and never matched on
the next load, so every POs load added another plan (DEV Lorain 26082-35074-LOR: PO 60100156458 x5, PO 60100157034 x5;
Planned overstated 20,281.60; actuals fine - each invoice is on one copy). Fix:
- PO transform field map u_po_number -> "Use source script" PART G of po_cost_plan_transform.js (cuts to the field
  length), Coalesce stays true.
- Fix script 14 (prod_14_duplicate_po_cost_plans.js): per project + PO Number keeps the copy with expense lines (else
  the oldest) and deletes the other copies that have no lines and were created by ALLE0539. DRY_RUN true -> false.
  Run right after the POs load.

## 12-30 Rate model from the Adaptive rate card (all instances)
The staging column is labelled "Rate Model"; the data source looked for "Rate Card", so the rate card was never loaded
and every migrated project got the default BSMH. Fixed: projects data source MAP 'Rate Model': 'RateCard.Name';
rate_model field map reads u_rate_model; alias RSFH (was "RFSH").
Correct existing projects: Projects data source "Load All Records" (NO transform), then fix script 12
(prod_12_rate_model_rsfh.js) DRY_RUN true -> false. DEV 12-30: 55 corrected (RSFH 31, COV 12, CRH 7, UVA 2, WMH 1,
NCH 1, HCPH 1), 193 already right, 19 without a staging row (not in the current Adaptive load - left as is).
Run BEFORE the re-price (fix script 9): pricing uses the project's rate model.
