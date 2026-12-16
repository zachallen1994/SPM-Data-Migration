# Priority fixes (PROD) - captured 12-15, work from 12-16

Rule for every item: build and prove in DEV/TEST first. Any reload must be **idempotent**: run the transform twice in
TEST, the second run must show **0 inserted**, before it goes to PROD. No more coalesce / duplicate surprises.

## 1. Every resource from Adaptive gets a resource assignment (schedules)
- Problem: the rule "Validate Resource availability" refuses or zeroes an assignment when the person has no working
  time for Resource Management (personal schedule that does not cover the dates, no schedule, no employee profile).
  Example: 18 people on REL26002; Kristen Hicks.
- Idea to confirm: clear the personal schedules on the user records.
  - Earlier decision (go-live week): changing user records' schedules was a no-go; we used `user_has_schedule`
    records (context resource_management, Resource Management Schedule) instead - no user record change.
  - Those records were created only for users with role pps_resource. People without the role were missed.
  - To confirm before clearing schedules: what else reads `sys_user.schedule` (on-call, SLAs, task/assignment
    schedules, the implementation team's config). If nothing important -> clearing is an option; otherwise extend
    the `user_has_schedule` records to every Adaptive resource (no user change).
- Then: reload the refused assignments (Resources transform, coalesce creates only the missing ones).
- Open: people with NO employee profile (rule message "Generate employee profile") - BSMH list.

## 2. Every time card linked to the person's resource assignment on its project
- Cause A: duplicate user records - cards on an inactive record, assignment on the active one (Zachary Chapman,
  April Bryant, Angela Rapetti...). Fix: `timecards_move_to_active_user.js` (exactly one active user with the
  same email), then the link.
- Cause B: link never mapped; task-level links lost. Fix: `timecards_link_resource_assignment.js`
  (BYPASS_RULES for Processed cards, MATCH_BY_EMAIL fallback).
- Left over: people with 2+ active records (BSMH decides), people with no assignment (item 1 first).
- bioMerieux PRJ0010360 (DEV): 718 cards, 250 linkable directly, 468 blocked by duplicate users.

## 3. Time cards priced at the right rate
- Cause: card processed without a resource assignment -> rate model falls back to the $50 default.
- Linking afterwards (item 2) does NOT re-cost existing expense lines.
- To test in DEV on one project after item 2: "Recalculate Resource Cost" on an assignment - do the expense lines
  move from $50 to the rate card rate? If not, find the re-cost path (reprocess card / regenerate expense lines).
- Separate (implementation team): live cards create TWO expense lines with the full cost each (Erick Moeller
  EXP1753554/555) - open items #12.

## 4. Invoices as expense lines with the correct cost type
- Can we skip cost plans and only set the cost type? **No - observed:** with no cost plan, ServiceNow put the
  line on a default plan (labor `Resource_Internal_Capex` or a "System generated CapEx costplan") and the cost type
  followed that plan (Labor Capex / Other Capex), whatever the transform set.
- So PART C creates the missing `<cost type> <yyyy-MM>` plan with $0 planned (budget unchanged). Proven in TEST.
- Cost type = Adaptive Non-Labor category, else Category + Funding type (Hardware + Capex = Hardware Capex).
- Duplicates: PART B cut to the field length (80) - DEV re-run 401 inserted / 415 rows; 14 rows share an identical
  description with another invoice (check: true duplicate in Adaptive or split lines - amounts).
- PROD: delete all `Adaptive invoice` lines (created by ALLE0539), reload once, transform twice (2nd = 0 inserted).

## 5. Resource effort = Adaptive Total Project Assignment, no fallback to Work
- Done in repo: `resource_assignment_transform.js` PART G no longer falls back to Work (12-15).
- Still to fix: assignments already loaded from Work (42 over 4,000 h, e.g. Grant Saul 26,509 h, Hinna Patel 8,608 h).
- Total Project Assignment is often blank in Adaptive while the Resource Planning View shows monthly hours
  (Hinna ~170 h/month). Discovery round 2 (`resource_assignment_timephase_discovery2.js`) looks for that monthly
  source (StaffTimePhasedDataMonthly.ProjectAssignment). Decision: blank -> 0, or sum of the monthly hours.
