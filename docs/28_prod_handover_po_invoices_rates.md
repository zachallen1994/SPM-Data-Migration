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
