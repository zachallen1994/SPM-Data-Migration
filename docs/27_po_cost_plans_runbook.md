# POs as cost plans, invoices on their PO - TEST / PROD runbook
Proven in DEV 12-17 on bioMerieux PRJ0010360:
planned 133,030.79 = Adaptive Forecast (26 POs) | Total Budget 253,618.64 unchanged |
actual 176,747.79 = invoices 60,735.79 + labor 114,712 + 1,300 (Resource_Internal_Capex / _Opex).

Rules: POs before invoices. Every transform runs twice; the 2nd run must show 0 inserted.

## 1. Build (update sets from DEV)
- Adaptive Invoices (+ fixes): data source with CATEGORY_FIELD; map with PART B (getLength), PART C (u_po_number), PART D (u_po_number).
- Adaptive POs: table u_adaptive_pos (IDs / PO Number / Cost Type / Vendor 100, Description 1000), data source
  "Adaptive POs - API", map "Import Adaptive POs" (9 field maps, coalesce task + u_po_number, onBefore PART F).
- Budget Lines map: cost_plan_transform.js PART F with CREATE_COST_PLANS = false (Project Funding unchanged).
Check after commit: column lengths; both coalesce fields; date format yyyy-MM-dd on invoice date.

## 2. Clean up (Delete Jobs, Run business rules on)
1. Invoice lines: fm_expense_line, Short description starts with "Adaptive invoice" AND Created by = ALLE0539.
2. Budget-line cost plans: cost_plan, PO Number is empty AND Name does not contain "Resource_"
   AND Task.Correlation ID starts with ADAPTIVE. Preview first.
   (Run 2 after 1. Do NOT filter on Total actual cost = 0: moved lines leave stale actuals on old plans
   (DEV: Sawmill Hardware Capex 2026-07 showed 402,432.43 with no lines). Spot-check a few have no expense lines.)
3. Check in TEST first: after 1, do Resource_Internal_Capex plans drop by the invoice amounts that once sat on
   them (first invoice load put some invoices on the labor plan)? If not, the plan figure stays stale (project total
   is still right - it sums the lines).

## 3. Load (x_mig.adaptive.scope = one project first, then all)
1. Adaptive POs - API -> Load All Records -> Transform -> Transform again (0 inserted).
2. Adaptive Invoices - API -> Load All Records -> Transform -> Transform again (0 inserted).

## 4. Check one project
- Cost plans = PO plans + Resource_Internal_* only.
- Planned cost = Adaptive Forecast; Total Budget unchanged; invoice lines sum = Adaptive Actual.
- No invoice on a labor or "System generated" plan.
Then reset x_mig.adaptive.scope.

## 5. Scale notes (PROD)
- Fresh load (delete lines first, then POs, then invoices) = roll-up on insert, so invoice_lines_rollup_fix.js is
  not needed. Keep it as a fix script only if a check finds a plan whose actual differs from its lines.
- Expect ~20 min per transform with scope = all (TEST invoices: 17 min). POs are fewer.
- Check 3 projects after: bioMerieux, Sawmill, Lourdes (Financials + cost plans + invoice sum).
- Lourdes-type gap (Adaptive actual entered without invoices, 300,984.53 on Lourdes) is a BSMH decision (option A/B).
