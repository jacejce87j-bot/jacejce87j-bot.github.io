# Simplified Ticket and Job Card Workflow Traceability

This matrix maps the approved workflow policy to API enforcement, web and mobile behavior, and available automated or manual evidence. The simplified-state migration has been applied to local development and the isolated workflow clone only. Production was not touched.

## Canonical states

| Record | Allowed states | Meaning |
|---|---|---|
| Ticket workflow | `triage`, `awaiting_scheduling`, `scheduled`, `visit_in_progress`, `software_verification`, `follow_up_required`, `accounts`, `ready_to_close`, `closed` | Customer-request lifecycle and current workstream |
| Job Card | `scheduled`, `in_progress`, `completed`, `visit_failed`, `cancelled` | One physical visit |

Hardware completion and client sign-off are visit evidence, not states: hardware completion is recorded in `hardware_completed_at` and an audit event; sign-off is recorded as a signature and audit event. A signed-off Job Card becomes `completed`, and its Ticket enters `software_verification`.

## Policy traceability

| Requirement | API enforcement | Web UI | Mobile UI | Test or manual evidence |
|---|---|---|---|---|
| Assignment alone does not create a service workflow or Job Card. Triage chooses Remote, Software Only, or Field Visit. | Ticket assignment is separate from `POST /api/service-workflow/:ticketId/triage`; triage outcome, department, scope, and reason are persisted. | Standard Ticket detail can start service triage; Service Tickets exposes the triage outcome. | Mobile is a technician Job Card surface, not a ticket-triage surface. | `Technical Support assignment does not create a workflow or Job Card`; `Remote triage enters Software verification without creating a Job Card`; `Software Only triage routes to Software without creating a Job Card`. |
| Field work must have customer/site, asset, scope, assigned Technician, and schedule before a Job Card exists. Scheduling creates the Job Card. | Triage validates customer/site/asset; scheduling validates required visit details, prepared/not-required Software status, active linked Technician, and schedule before inserting a card. | Triage and Schedule Visit forms collect the required details; prior visit/ticket details prefill scheduling and remain editable. | Mobile can view/update an existing assigned visit; it cannot create a scheduled Job Card. | Main transition test covers conversion and scheduling; 3 scheduling-prefill tests pass, including Ticket 61 prefilling Quinton. Premature scheduling is rejected. |
| Ticket stage and Job Card visit status are independent; assignment or scheduling does not mean work has started. | Workflow and card states have separate database checks. Starting a scheduled visit sets the card `in_progress` and Ticket `visit_in_progress`. | Queue/detail shows Ticket stage separately from visit status. | Job Card shows visit status; Start Visit is available only for a scheduled assigned card. | `conversion, scheduling, visit evidence, Software pass, Accounts, and closure gates`; migration checks and typechecks pass. |
| Only authorized roles may triage, schedule, perform Software actions, manage Accounts, accept risk, or close. Technicians may act only on their own visits. | Route role/department/ownership gates validate each transition. Ticket-level Software actions reject Technician role. | Actions/forms are role-aware; Ticket Software work is separate from Job Card controls. | Technician can act on assigned Job Cards only; Software and Accounts work are not exposed as technician visit actions. | `Technicians cannot schedule visits and Software users cannot update Accounts`; `Technicians cannot perform Ticket-level Software actions`; role and manager gates also covered by triage, exception, and Accounts tests. |
| Software preparation occurs before scheduling where required; an authorized Software user may mark it Not Required with a reason. | Preparation endpoint accepts only eligible field-work tickets; scheduling rejects incomplete preparation. Not Required requires Software authorization and reason. | Pre-Visit Software Preparation form records Prepared or Not Required and reason. | No Software preparation workflow is exposed in mobile. | `Software Not Required needs a reason and a Software-authorised actor`; main transition test covers scheduling gates. |
| Technician visit start and hardware work belong to the Job Card; completion requires hardware evidence and client sign-off. | Start requires a scheduled card. Hardware completion is timestamped/audited. Signature requires hardware completion; signature completes the card and moves the Ticket to `software_verification`. | Job Card controls collect hardware completion and client signature; the Ticket advances to the Software workstream after sign-off. | Assigned Job Card supports start, hardware completion, and client signature. Software actions are absent from Job Card detail. | Main transition test covers visit evidence and sign-off; previous clone mobile QA verified sign-in, assigned card, start, completion, and sign-off before this state simplification. No new mobile end-to-end pass has been run against the simplified model. |
| Software verification is a Ticket workstream. Software configuration failure remains on the Ticket; physical failure requires a follow-up visit. | Software pass advances to `accounts`. Software failure stays at `software_verification`. Physical visit failure sets the card `visit_failed` and Ticket `follow_up_required`; new scheduling creates another card. | Software decisions are on Ticket detail, not Job Card detail. Follow-Up Required routes back to scheduling with completed/failed visit history preserved. | Software actions are not present in the technician Job Card flow. Technicians can report a failed visit with a reason. | `Software failure stays on the Ticket and leaves the completed visit historical`; `failed visits stay historical and rescheduling creates a new Job Card`. |
| Software exceptions are audited and must be approved; a pending exception blocks closure. Risk acceptance is manager-only. | Exception requires approver, reason, named owner, and due time. Pending exception blocks closure; only a manager can accept risk with a reason. | Separate exception and risk-acceptance actions are available in the Ticket Software workstream. | Not available in mobile. | `post-visit exception records owner and due time; only a manager can accept risk`; `closure is blocked while a post-visit Software exception is pending`. |
| Accounts is a separate closure gate. Pending blocks closure; Cleared requires the checklist; No Charge/Waived require reasons and Waived is manager-only. | Accounts endpoint enforces stage, role, disposition, reason, and required checklist. Close rejects pending or incomplete dispositions. | Accounts form records disposition and checklist; closure is a separate action. | Not available in mobile. | Main transition test covers Accounts and closure; `Accounts No Charge requires a reason`; `Accounts Waived requires a reason and manager authorization`; unauthorized Software/Accounts action coverage. |
| Ticket closure requires all applicable workstreams and evidence to be complete. | Dedicated close endpoint validates Software outcome/exception, visit completion and sign-off, Accounts disposition, and manager authority; generic Ticket solve is rejected for workflow-managed Tickets. | Workflow Ticket detail does not show generic Mark as Solved; Ready to Close exposes the workflow close action. | Mobile manages visits, not Ticket closure. | Main transition test covers closure gates; generic solve rejection is covered in that test. |
| Conversion reversal is audited and cannot undo a started or completed visit. | Reversal checks stage, source, card status, and manager permission; scheduled cards are cancelled with audit history. Started/completed visits cannot be reversed. | Reversal appears only when eligible and requires a reason. | Not available in mobile. | `conversion reversal is audited and scheduled reversals cancel the visit for managers only`; `conversion reversal is rejected after a visit starts or completes`. |
| Workspace identification must reflect the configured API environment, not claim Production unconditionally. | No server-side state transition; the configured API host is the source for the display label. | Not applicable. | Home screen derives the workspace label from the configured API host. | Source/typecheck evidence only; no dedicated environment-label UI test yet. |
| All nine Ticket stage filters must remain reachable at 390px. | API provides the canonical nine stages and per-stage counts. | Stage filter group wraps rather than clipping horizontally; header actions also wrap on narrow screens. | Not applicable. | Browser QA against the isolated clone API at 1440×900 and 390×844: all nine stage buttons plus All were present and in the viewport. At 390px, the document client and scroll widths were both 390px; at 1440px, all filter button bounds were within the viewport. Screenshots captured with live clone data. |

## Automated and manual evidence

The workflow API integration suite has **15 passing tests** in `artifacts/api-server/tests/workflow-transitions.test.ts`:

1. `conversion, scheduling, visit evidence, Software pass, Accounts, and closure gates`
2. `Software failure stays on the Ticket and leaves the completed visit historical`
3. `post-visit exception records owner and due time; only a manager can accept risk`
4. `failed visits stay historical and rescheduling creates a new Job Card`
5. `conversion reversal is audited and scheduled reversals cancel the visit for managers only`
6. `Remote triage enters Software verification without creating a Job Card`
7. `Technical Support assignment does not create a workflow or Job Card`
8. `Software Only triage routes to Software without creating a Job Card`
9. `Software Not Required needs a reason and a Software-authorised actor`
10. `closure is blocked while a post-visit Software exception is pending`
11. `Accounts No Charge requires a reason`
12. `Accounts Waived requires a reason and manager authorization`
13. `Technicians cannot schedule visits and Software users cannot update Accounts`
14. `Technicians cannot perform Ticket-level Software actions`
15. `conversion reversal is rejected after a visit starts or completes`

Tests 1, 2, 4, and 14 respectively prove visit completion before Software pass, Software failure does not reopen a completed card, physical follow-up creates a separate Job Card, and Technician rejection on Ticket-level Software actions. The scheduling-prefill helper has **3 passing focused tests**, including the prior-Technician case for Ticket 61 (Quinton).

API, web, mobile, and API test-source typechecks passed after rebuilding the DB declaration types.

### Migration fixture evidence

The disposable migration fixture test `artifacts/api-server/tests/migration-20261229.test.ts` runs `20261229_simplified_ticket_visit_states.sql` inside a rolled-back transaction on `supportdesk_workflow_verify_20261228`. It covers every legacy Ticket stage and Job Card status, unknown-stage/status rejection, Software-cleared completed visits, pending Software with completed Accounts, invalid Ready to Close gates, scheduled/in-progress follow-up visits, signature-only completion, `hardware_complete` with signature but no completion timestamp, unscheduled cards, and rework-reason-only failures.

The post-simplification mobile sign-off evidence was rerun through the Expo Web UI. A dedicated clone-only technician account signed in against `127.0.0.1:5005`, started and physically completed Ticket 496 / JC-304, drew a real signature in the on-screen signature pad, and saved it through `uploadTicketData` plus the normal signature endpoint. The prior synthetic-object-path API-only check is not used as mobile UI evidence. Final clone state was Ticket `software_verification`, Job Card `completed`, with `started`, `hardware_completed`, and `client_signed_off` events plus one signature; the signature object path was `/objects/23651167-fdb2-4973-a7b5-91b40f6d9f06`.

### Live clone UI QA

The web app was run against `supportdesk_workflow_verify_20261228`; PostgreSQL identity was verified as host `::1`, port `5432`, database `supportdesk_workflow_verify_20261228`. Before adding a temporary UI fixture, the live queue showed **4 tickets**: 3 Awaiting Scheduling, 1 Accounts, and 0 in each other stage. Ticket TKT-164 was in Accounts with JC-001 `completed`; the card retained `hardware_completed_at`, `completed_at`, one signature, and the `scheduled`, `started`, `hardware_completed`, and `client_signed_off` events. Ticket detail showed its Software Record on the Ticket. Job Card detail showed visit completion, signature, and physical visit history, with no Software controls.

Because the migrated clone had no active Software Verification ticket, a temporary clone-only Software Only ticket (TKT-203) was inserted for a UI ownership check. Its Ticket detail displayed the `Ticket Software Workstream` and `Save Verification` action, while the Job Cards section said no visit had been scheduled. The temporary ticket was deleted after the check; baseline queue and status counts returned to 4 tickets (3 Awaiting Scheduling, 1 Accounts) and 3 Cancelled / 1 Completed Job Cards.

At 390px, the live queue showed all stage tabs and counts without document overflow. Desktop QA at 1440px confirmed every tab button remained within the viewport. Expo Web was configured with `EXPO_PUBLIC_PRIMARY_API_URL=http://127.0.0.1:5003`; the home screen displayed **Local development workspace** and `127.0.0.1:5003`, not Production. Screenshots captured the live narrow queue, Ticket-level Software workstream, and mobile workspace label. The clone-only API and web/mobile servers were stopped after QA.

### Migration results

The idempotent migration `20261229_simplified_ticket_visit_states.sql` was applied to local `supportdesk` and `supportdesk_workflow_verify_20261228` only. It normalizes legacy visit statuses, maps each Ticket to the stage implied by the latest visit, preserves hardware/signature evidence, backfills missing audit events only when absent, adds the simplified database checks, and synchronizes generic Ticket status. Reapplying it to the clone did not duplicate audit events. Production was not touched.

| Database | Ticket stages before → after | Job Card statuses before → after |
|---|---|---|
| Local `supportdesk` | 4 Awaiting Scheduling → 4 Awaiting Scheduling | 3 Cancelled → 3 Cancelled |
| Clone `supportdesk_workflow_verify_20261228` | 3 Awaiting Scheduling, 1 Accounts → unchanged | 3 Cancelled, 1 legacy `client_signed_off` → 3 Cancelled, 1 Completed |

The clone's completed historical visit retained its hardware-completion timestamp/evidence, signature, and `scheduled`, `started`, `hardware_completed`, and `client_signed_off` events. Legacy unscheduled cards for Tickets 59, 60, and 61 remain Cancelled with their technician/template/vehicle/visit details retained. The earlier idempotent audit follow-up created one migration-cancellation event for each and zero duplicates on rerun.

Verified pre-migration PostgreSQL snapshots were kept in the session-state directory:

- `supportdesk-before-simplified-workflow-20261229.dump` — SHA256 `1702D23F9AB75FB368A4B54AE82667CC27F6D0DF3020E437C68A61BFD0F998F8`.
- `supportdesk_workflow_verify_20261228-before-simplified-workflow-20261229.dump` — SHA256 `7F4DE734E0DA2CF832E85CD6859A9333A6A85D90421A4A82497AA435AF0B130B`.

The clone was restored from a verified backup and used for workflow integration tests. Earlier department prerequisite and unified-workflow migrations were applied locally and to the clone for test compatibility; no production migration was run.

## Remaining evidence gaps

- Photo PDF download was not conclusively verified in Playwright; the photo report showed a correct empty-photo state and no UI crash, but a real browser download needs a repeat QA pass with a populated photo fixture.
- The mobile static build script reached Metro but the Windows build process returned `spawn EINVAL`; mobile TypeScript typecheck passed.
- No production deployment or production database migration has been performed.
- Dirty [main](C:\Users\lance\Documents\ReplitExport-jacejce87j\Zendesk-Salesforce) remains the source reference for unported legacy work and retains exactly 65 dirty status entries; archive `.tar.gz` files are excluded.

## Integration batch evidence

The isolated `integration/supportdesk-release` branch has covered the legacy dirty-main features through these local commits:

| Batch | Commit | Integrated coverage |
|---|---|---|
| 1 | `bb6610d862f4ed141f9d7541ef8a2ad3b0d15c10` | Sales CRM stock migration, Sales schema, deployment migration sequence |
| 2A | `79ef047f9c4bd2ce6f3c26efb9c4cfb2ffcb727b` | `resolvedToday` API, Johannesburg date filtering, dashboard contract |
| 3 | `f7cecaebf74eddaa02db355f5625716e54a2c5c3` | Integrated web shell |
| 3 follow-up | `504596917b26b44861a5b275cbc6109deae77da6` | Mobile 390px sidebar and layout behavior |
| 4 | `191e9dee1d9d99dee71c3f13ee17f35988d66dd3` | Dashboard and report-builder UI/API |
| 5A | `e2d60c4f28d04081db09c527fc41db2b82c66e49` | Sales API, authorization and price history |
| 5B | `9ad415d1d91b5c55cccaa7bcb13eab0f09637f` | Sales, stock and settings UI |
| 6 | `4ae834eafdb88d94abc8d139a57915f34376aa6a` | Login, password-change, users and auth contracts |
| 7A | `5c4ed822fb9c27b3038f5ada9162431f81519801` | Ticket list/new UI and resolvedToday filters |
| 7B | `645b6a840d134fb32a107f92e776b05baa495240` | Ticket detail and department-scoped authorization |
| 8A | `754af9b3be6bc3cd5986f85dfb8edc42382f62d7` | Ticket-detail photo report, PDF helper and report storage authorization |
| 8B | `3c87bcd7e755d8539e55da90c0b88d9295378880` | Mobile unified Job Card Software handoff display |
| 8C | `df1b1b79e3900f981a907402bf0ac281587c8869` | Copy-only agents, contacts, organisations and report wording reconciliation |

### Unified workflow coverage

The integrated API preserves separate Ticket and Job Card state machines:

- Ticket stages: `triage`, `awaiting_scheduling`, `scheduled`, `visit_in_progress`, `software_verification`, `follow_up_required`, `accounts`, `ready_to_close`, `closed`.
- Job Card states: `scheduled`, `in_progress`, `completed`, `visit_failed`, `cancelled`.
- Hardware completion and client signature are separate evidence fields/events; signature completes the visit and advances the Ticket to Software verification.
- Software and Accounts remain separate closure gates.
- Department, role, assignment and manager authorization is enforced by the API and mirrored by web/mobile behavior.
- The SalesDesk, stock, settings, photo reports and mobile surfaces remain isolated from Ticket workflow authorization weaknesses.

### Batch 7B and 8A authorization fixes

Batch 7B added department-scoped detail/comment/update guards; cross-department agents receive `403` for detail, comments and mutations. Internal comments remain visible only to authorized staff and matching-department agents.

Batch 8A added photo-report storage enforcement: report access requires Admin or Supervisor role, and `?report=true` object retrieval only allows a ticket attachment or public-comment attachment. Internal-comment photos are excluded.

### Verification summary

- Workflow integration suite: **15/15 passing**
- Migration fixture suite: **2/2 passing**
- API typecheck: passed across integrated batches
- Web typecheck and production build: passed
- Mobile TypeScript typecheck: passed
- `git diff --check`: passed
- Dirty main remains 65 status entries; no production deployment or merge was performed
