# Free-tier deployment scaffold

The web frontend deploys to GitHub Pages through GitHub Actions, the API runs on Render, and PostgreSQL is hosted separately. Free-tier quotas, sleeping behavior, and availability can change; this configuration is for evaluation and does not provide production uptime guarantees.

## GitHub Pages frontend

The workflow at `.github/workflows/deploy.yml` builds and deploys the frontend to GitHub Pages whenever changes are pushed to `main`. In the repository's **Settings → Pages**, set the build and deployment source to **GitHub Actions**. The workflow builds from `artifacts/ticket-system` and currently sets both `VITE_API_URL` and `VITE_WS_URL` to `https://orion-supportdesk-api.onrender.com`.

If the Render API hostname changes, update both workflow environment values. REST requests go directly to the Render API, and authenticated WebSocket notifications connect to its `/ws` endpoint over `wss://`. For the current Pages site, allow `https://jacejce87j-bot.github.io` in the Render `CORS_ALLOWED_ORIGINS` setting.

## Render API

Create a Blueprint from `render.yaml`, or configure a Node web service with its commands. Set these secrets/environment values in Render:

- `DATABASE_URL`: the connection string for the hosted PostgreSQL database. Keep credentials out of the repository.
- `JWT_SECRET`: a unique randomly generated secret at least 32 characters long. For example, generate one locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"` and enter it in Render's secret manager. The API refuses to start in production with a missing or short secret.
- `CORS_ALLOWED_ORIGINS`: comma-separated exact origins for browser clients that call Render directly, including the GitHub Pages origin `https://jacejce87j-bot.github.io` and any other web origins in use.
- Ticket assignment email uses `SMTP_HOST=www526.jnb1.host-h.net`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=noreply@oriontracking.co.za`, and `EMAIL_FROM=noreply@oriontracking.co.za`. Set `SMTP_PASS` to this mailbox's password in Render's secret settings; never commit it. `APP_URL` is set to the web application's base URL so the email links to the ticket. Assignment notifications are sent by the API for ticket creation and reassignment from both web and mobile clients.
- CRM mail uses shared server endpoints and a separate mailbox credential for each SalesDesk Agent. Configure `CRM_SMTP_HOST`, `CRM_SMTP_PORT`, `CRM_SMTP_SECURE`, `CRM_IMAP_HOST`, `CRM_IMAP_PORT`, `CRM_IMAP_SECURE`, and `CRM_IMAP_MAILBOX` in Render; CRM SMTP host/port/security may fall back to `SMTP_HOST`, `SMTP_PORT`, and `SMTP_SECURE`, but CRM never uses the ticket system's SMTP username, password, or From address. Generate a 32-byte key locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` and save it as the Render secret `CRM_MAIL_CREDENTIALS_KEY`. Keep the same key across restarts and deployments; changing or losing it makes saved mailbox passwords undecryptable. Never commit this key or any mailbox password.

Ticket photos are converted to JPEG, resized to at most 1920 pixels on the longest edge, and compressed to 1.5 MiB or less before database storage. The API also accepts older mobile upload requests but stores only their compressed preview. Previously stored image pairs are not modified by this behavior.

Render supplies `PORT`; do not pin it. The health check is `/api/healthz`. Configure the hosted database and apply the project's database schema/migrations before sending production traffic. For an existing database with ticket macros already installed, apply `lib/db/migrations/20260921_macro_usage.sql` to enable macro usage analytics. If ticket macros are not installed yet, apply `20260921_ticket_macros.sql` first. For stock tracking, apply `lib/db/migrations/20261011_ticket_stock_usage.sql` and `lib/db/migrations/20261012_stock_usage_immediate.sql` to create the stock tables, then `lib/db/migrations/20261019_seed_initial_stock_items.sql` to seed the supplied, unambiguous Orion Stock opening balances. Apply `lib/db/migrations/20261023_field_agent_stock.sql` for Field Agent balances/transfers and `lib/db/migrations/20261024_stock_returns.sql` for returns to Orion Stock. Apply `lib/db/migrations/20261027_job_card_address_schedule.sql` to add organization service addresses and ticket booking date/time, then `lib/db/migrations/20261028_ticket_template_values.sql` to persist all selected template fields on tickets, `lib/db/migrations/20261029_organization_sites.sql` to enable organization sites and ticket job-location snapshots, `lib/db/migrations/20261030_organization_site_coordinates.sql` to store optional site latitude and longitude, and `lib/db/migrations/20261030_attachment_preview_idempotency.sql` to link photo previews to retained originals and make photo-upload retries idempotent. Apply `lib/db/migrations/20261217_service_ticket_job_cards.sql` after the stock and Field Agent migrations; it adds isolated Service Ticket stages, multiple Job Cards, Technician login links, immutable signature history, and Job Card stock-movement references. Apply `lib/db/migrations/20261125_audit_events.sql` before deploying the security-hardened API: write requests fail closed if the audit table is unavailable. This migration also demotes `crawlerrobo@gmail.com` to `end_user` (if present) and records the change. Apply `lib/db/migrations/20261203_add_agent_push_tokens.sql` before deploying assignment push notifications. For Android push, configure Firebase Cloud Messaging v1 credentials for the existing EAS project, then build and install a new APK; the app asks each signed-in agent for notification permission and registers that installation's Expo push token. Public registration is disabled; administrators provision staff accounts, while `end_user` accounts cannot sign in to the staff application. The fleet quantity is excluded until its SKU (`OTFLEET130` or `OTFLEET150`) is confirmed. Do not point the hosted service at the laptop's local database.

Service Tickets use one ticket workflow and a separate Job Card visit lifecycle. Apply `lib/db/migrations/20261217_service_ticket_job_cards.sql`, then `lib/db/migrations/20261218_ticket_departments_linked_job_cards.sql`, then `lib/db/migrations/20261219_agent_profile_field_agent_link.sql`. Assign each Agent a department on the Agents page; tickets must be assigned to an Agent in the same department. Apply `lib/db/migrations/20261226_add_sales_accounts_departments.sql` before deploying the Sales and Accounts department options. A Technical Support Agent automatically receives a linked Field Agent stock profile. If an active Agent login exists with the same email, it is linked automatically; otherwise, create that login with the matching email and it will be linked. Assignment to Technical Support does not create a Service workflow or Job Card. Admins, Supervisors, and Scheduling Agents explicitly triage a standard ticket into remote support, software-only work, or field work. Field work remains Awaiting Scheduling until Software preparation is complete or explicitly not required and a Technician, site, required asset details, and visit time are confirmed; only then is a scheduled Job Card created. The Service Tickets workflow is isolated from generic SupportDesk tickets and SalesDesk CRM stock. Software users verify reporting during the visit wherever practical; Software verification and client sign-off are separate gates, and Accounts records an explicit disposition before closure.

Apply `lib/db/migrations/20261220_ticket_template_link.sql` after the existing ticket-template migrations. It stores the selected ticket template on each ticket so linked Job Cards can display and edit only that template's fields. Older tickets without a saved template link may need the correct template selected once in the parent ticket before its Job Card can edit those fields. `lib/db/migrations/20261227_service_job_card_support_status.sql` was used by the previous workflow release and must be present before the unified workflow migration.

### Unified Workflow Production Release

The unified and simplified workflow migrations have been applied to local development and the isolated workflow QA clone only. Production has not been migrated or preflighted. Before a production release, schedule a coordinated maintenance window, take and verify a restorable database snapshot, and run the preflight queries below. Do not proceed if any `UNMAPPED` state is returned or if the production schema is not at the expected prerequisite version.

1. The existing stock and Field Agent prerequisites, `20261217_service_ticket_job_cards.sql`, `20261218_ticket_departments_linked_job_cards.sql`, `20261219_agent_profile_field_agent_link.sql`, and the ticket-template migrations including `20261220_ticket_template_link.sql`.
2. `20261226_add_sales_accounts_departments.sql` before deploying or enabling Sales and Accounts department options.
3. `20261227_service_job_card_support_status.sql` if it is not already applied.
4. `20261227_sales_crm_stock_price_history.sql` after the CRM stock-catalog migration `20261211_sales_crm_stock_catalog.sql` and before deploying any API or web/mobile selling-price change. It adds append-only price-history/audit rows for fixed, on-request, and not-listed state changes.
5. `20261228_unified_ticket_visit_workflow.sql`. Apply this after the Service Ticket/Job Card, support-status, and ticket-template migrations. It adds triage, Software preparation/verification, Accounts disposition, conversion audit, and unified visit-status fields; removes the redundant Job Card support-status columns; updates permitted workflow sources; and migrates legacy stages/statuses.
6. `20261228_unified_workflow_audit_followup.sql` immediately after the unified migration. It idempotently adds history events for legacy unscheduled Job Cards cancelled by the unified migration where no cancellation event exists.
7. `20261229_simplified_ticket_visit_states.sql` immediately after the audit follow-up. It preserves visit evidence, maps the Ticket request stages and Job Card visit statuses to the simplified vocabularies, backfills missing audit events, and installs the final stage/status constraints. It rejects unsupported source states rather than converting unknown values to `Triage` or `Cancelled`.

Do not skip the department prerequisite or either workflow migration. Run each workflow migration transactionally, in order, and do not send application traffic during the schema transition.

#### Legacy-to-simplified mapping

The final migration first checks that each source value is recognized. Its supported Ticket inputs are `open`, `assigned`, `in_software`, `intake`, `triage`, `awaiting_scheduling`, `scheduled`, `in_hardware`, `hardware_complete`, `software_verification`, `software_verification_pending`, `client_signoff`, `accounts`, `ready_to_close`, `closed`, `visit_in_progress`, and `follow_up_required`. Its supported Job Card inputs include the unified values plus older aliases: `awaiting_scheduling`, `assigned`, `scheduled`, `in_progress`, `in_hardware`, `hardware_complete`, `client_signed_off`, `completed`, `signed_off`, `solved`, `visit_failed`, `follow_up_required`, `failed`, and `cancelled`. Anything else aborts the transaction and must be investigated before retrying.

Ticket mapping considers the latest Job Card before the prior Ticket stage, except that `closed` remains `closed`. A latest `in_progress`, `visit_failed`, or `scheduled` card sets the Ticket to `visit_in_progress`, `follow_up_required`, or `scheduled`, respectively. A latest `completed` card sets it to `software_verification`, unless the Ticket is already at `accounts` or `ready_to_close`. Otherwise, legacy `open`, `assigned`, and `intake` become `triage`; `in_software`, `hardware_complete`, `client_signoff`, and `software_verification_pending` become `software_verification`; and `in_hardware` becomes `visit_in_progress`. `accounts` becomes `ready_to_close` only when its Accounts disposition is non-null and not `pending`. The canonical `triage`, `awaiting_scheduling`, `scheduled`, `visit_in_progress`, `software_verification`, `follow_up_required`, `ready_to_close`, and `closed` stages remain unchanged. A `scheduled` Ticket with no scheduled Job Card is returned to `awaiting_scheduling`.

| Legacy Job Card value | Final value and conditions |
|---|---|
| `awaiting_scheduling`, `assigned`, `scheduled` | `scheduled` only when both `scheduled_at` and `field_agent_id` exist; otherwise `cancelled`, with an idempotent `workflow_migration_cancelled_unscheduled` event. The historical card row and its Technician, template, vehicle, site, and other visit fields are retained. |
| `in_hardware` | `in_progress`. |
| `hardware_complete` | `completed` only when a client signature exists; otherwise `in_progress`. |
| `client_signed_off`, `completed`, `signed_off`, `solved`, `in_progress` | `completed` only when hardware-completion evidence and a signature both exist; otherwise `in_progress`. |
| `visit_failed`, `follow_up_required`, `failed` | `visit_failed`; the parent Ticket is mapped to `follow_up_required` when this is its latest visit. |
| `cancelled` | `cancelled`. |

`hardware_completed_at` keeps its current value; if absent for a legacy completion state, it is backfilled from `completed_at`, then the latest signature timestamp. Signature rows are not changed or removed. Missing `hardware_completed` and `client_signed_off` audit events are inserted only when no matching event exists. For a fully evidenced completed visit, `completed_at` is set from the latest signature timestamp, then its prior value, `started_at`, `updated_at`, or `created_at`; incomplete and failed visit states clear `completed_at` because the visit did not complete. Existing `failure_reason` is kept; when empty, a failed/follow-up card takes its reason from `rework_reason`, then a clearly marked legacy fallback. `rework_reason` itself is retained, and `failed_at` keeps its value or falls back to `updated_at`/`created_at`.

Post-migration mapping is gate-aware. A legacy completed visit with Software status `verified`, `not_required`, or `risk_accepted` is mapped to `accounts`; it becomes `ready_to_close` only when Accounts is also complete and valid. A completed visit with pending or failed Software remains `software_verification`. Accounts disposition alone does not clear Software, and an invalid `ready_to_close` stage is remapped to `software_verification` or `accounts` according to the failed gate. A scheduled or in-progress follow-up card takes precedence over a legacy Accounts or Follow-Up Ticket stage. A legacy `completed` card with only a signature and no hardware evidence remains `in_progress`; a `hardware_complete` card with a signature can use the signature timestamp to backfill hardware completion.

#### Production preflight

Run these read-only counts against the production database before the window. The expected-value lists include prior unified states and older aliases; an `UNMAPPED` row is a stop condition. Capture the full output with the maintenance record.

```sql
WITH expected(state) AS (
  VALUES
    ('open'), ('assigned'), ('in_software'), ('intake'), ('triage'),
    ('awaiting_scheduling'), ('scheduled'), ('in_hardware'),
    ('hardware_complete'), ('software_verification'),
    ('software_verification_pending'), ('client_signoff'), ('accounts'),
    ('ready_to_close'), ('closed'), ('visit_in_progress'), ('follow_up_required')
)
SELECT expected.state, count(workflow.ticket_id)::int AS count
FROM expected
LEFT JOIN service_ticket_workflows AS workflow ON workflow.stage = expected.state
GROUP BY expected.state
UNION ALL
SELECT 'UNMAPPED: ' || workflow.stage, count(*)::int
FROM service_ticket_workflows AS workflow
WHERE workflow.stage NOT IN (
  'open', 'assigned', 'in_software', 'intake', 'triage', 'awaiting_scheduling',
  'scheduled', 'in_hardware', 'hardware_complete', 'software_verification',
  'software_verification_pending', 'client_signoff', 'accounts', 'ready_to_close',
  'closed', 'visit_in_progress', 'follow_up_required'
)
GROUP BY workflow.stage
ORDER BY 1;

WITH expected(state) AS (
  VALUES
    ('awaiting_scheduling'), ('assigned'), ('in_progress'), ('completed'),
    ('signed_off'), ('solved'), ('failed'), ('scheduled'), ('in_hardware'),
    ('hardware_complete'), ('client_signed_off'), ('visit_failed'),
    ('follow_up_required'), ('cancelled')
)
SELECT expected.state, count(card.id)::int AS count
FROM expected
LEFT JOIN service_job_cards AS card ON card.status = expected.state
GROUP BY expected.state
UNION ALL
SELECT 'UNMAPPED: ' || card.status, count(*)::int
FROM service_job_cards AS card
WHERE card.status NOT IN (
  'awaiting_scheduling', 'assigned', 'in_progress', 'completed', 'signed_off',
  'solved', 'failed', 'scheduled', 'in_hardware', 'hardware_complete',
  'client_signed_off', 'visit_failed', 'follow_up_required', 'cancelled'
)
GROUP BY card.status
ORDER BY 1;

SELECT
  card.id,
  card.ticket_id,
  card.card_number,
  card.status,
  card.scheduled_at,
  card.field_agent_id,
  card.hardware_completed_at,
  card.completed_at,
  card.failure_reason,
  card.rework_reason,
  (SELECT count(*)::int FROM service_job_card_signatures AS signature
   WHERE signature.job_card_id = card.id) AS signature_count
FROM service_job_cards AS card
WHERE card.status IN (
  'awaiting_scheduling', 'scheduled', 'hardware_complete', 'client_signed_off',
  'visit_failed', 'follow_up_required'
)
ORDER BY card.ticket_id, card.card_number;
```

The last query is the preservation review: confirm every unscheduled card to be cancelled has its expected Technician/template/vehicle/site data and that follow-up reasons, completion timestamps, and signatures are accounted for. The migration guard is an additional stop, not a substitute for reviewing the production counts.

#### Post-migration verification

After step 6 and before deployment, capture these results. Expected stage/status values are the nine Ticket stages and five Job Card statuses described above; every unexpected-state count must be zero.

```sql
SELECT stage, count(*)::int AS count
FROM service_ticket_workflows
GROUP BY stage ORDER BY stage;

SELECT status, count(*)::int AS count
FROM service_job_cards
GROUP BY status ORDER BY status;

SELECT
  count(*) FILTER (WHERE status = 'scheduled'
    AND (scheduled_at IS NULL OR field_agent_id IS NULL))::int AS invalid_scheduled,
  count(*) FILTER (WHERE status = 'completed'
    AND (hardware_completed_at IS NULL OR NOT EXISTS (
      SELECT 1 FROM service_job_card_signatures AS signature
      WHERE signature.job_card_id = service_job_cards.id
    )))::int AS completed_missing_evidence,
  count(*) FILTER (WHERE status = 'visit_failed'
    AND (failed_at IS NULL OR NULLIF(failure_reason, '') IS NULL))::int AS failed_missing_reason,
  count(*) FILTER (WHERE status NOT IN (
    'scheduled', 'in_progress', 'completed', 'visit_failed', 'cancelled'
  ))::int AS unexpected_status
FROM service_job_cards;

SELECT count(*)::int AS unexpected_stage
FROM service_ticket_workflows
WHERE stage NOT IN (
  'triage', 'awaiting_scheduling', 'scheduled', 'visit_in_progress',
  'software_verification', 'follow_up_required', 'accounts', 'ready_to_close', 'closed'
);

SELECT event_type, count(*)::int AS count
FROM service_job_card_events
WHERE event_type IN (
  'workflow_migration_cancelled_unscheduled', 'hardware_completed', 'client_signed_off'
)
GROUP BY event_type ORDER BY event_type;
```

Reconcile the grouped totals with the captured preflight counts and inspect the event/card detail for migrated failures and cancellations before resuming traffic.

Drain the API and place web/mobile workflow actions in maintenance before step 4. Keep them there through steps 5 and 6. The prior API and mobile builds use older status vocabularies; do not run them against the final simplified schema. Apply the API that understands the new Ticket stages and Job Card statuses first, start it only after all migrations complete, and smoke-test its authenticated queue/detail reads. Deploy the web client after the API. The GitHub Pages workflow automatically builds and deploys the web app on pushes to `main`, so hold that push/deploy until the database and API steps have completed. Require technicians to install the compatible new mobile build before cutover; older installed builds are not guaranteed to work and must be upgraded or blocked from the workflow.

There is no safe down migration for either workflow state migration. Step 6 changes status data, adds hardware-completion evidence, backfills reasons/events, and installs final constraints; step 4 also removes legacy support-status columns. If rollback is necessary, keep the application in maintenance, restore the verified pre-step-4 database snapshot, then redeploy the matching pre-workflow API and clients. Snapshot restore discards writes made after its capture unless separately replayed. Never point an older API/mobile build at the migrated database, and do not attempt an in-place reverse mapping.

## SalesDesk CRM

Before deploying the CRM, apply `lib/db/migrations/20261207_sales_tracking.sql` and `lib/db/migrations/20261208_sales_workflows.sql` to a disposable non-production database and verify the schema and SalesDesk flows there. Then apply `lib/db/migrations/20261209_sales_customer_lead_companies.sql`, followed by `lib/db/migrations/20261210_sales_vehicle_stock_requirements.sql`, `lib/db/migrations/20261210_salesdesk_workflow_corrections.sql`, `lib/db/migrations/20261210_salesdesk_invoice_stock_rules.sql`, `lib/db/migrations/20261211_sales_mail.sql`, `lib/db/migrations/20261211_sales_mailbox_isolation.sql`, and `lib/db/migrations/20261211_sales_crm_stock_catalog.sql`. The Customer Lead migration backfills prospect companies from leads not already linked to an organization, then lets deals reference an existing organization or a Customer Lead company. The vehicle/stock migration adds Lead phone fields, vehicle counts, and deal stock requirements. The workflow correction migration adds Lead estimates/notes and Deal labels, fixes the default pipeline stages, and updates the SalesDesk help article. The invoice-stock-rules migration documents that only a formal customer invoice is the business stock-deduction trigger; SalesDesk does not yet post invoice stock deductions. Deal stock quantities are requirements only and do not deduct on-hand stock. The first mail migration creates CRM Inbox, Sent, Draft and template storage; the mailbox-isolation migration adds encrypted per-Agent credentials and mailbox ownership on CRM messages. The CRM stock-catalog migration creates a separate SalesDesk catalog, imports all 58 coded rows from the Orion 2026 price list, stores prices excluding VAT and “on request”/unlisted price states, and starts physical stock quantities at zero. CRM stock balances and deal requirements use this catalog and are separate from SupportDesk/Field Agent stock. Salespeople, Admins, and Supervisors with SalesDesk access can view the CRM catalog; physical stock adjustments are recorded with a reason and do not affect SupportDesk stock. Apply the stock-table prerequisites above before the vehicle/stock migration. Do not deploy the updated SalesDesk API or web/mobile clients before applying the migrations in order. Set the shared CRM server endpoints and `CRM_MAIL_CREDENTIALS_KEY` in Render, then each Agent connects their own Orion mailbox in CRM Mail; credentials are encrypted and not returned by the API. CRM Mail messages are visible only to the Agent profile that connected that mailbox, including for Admins and Supervisors. Inbox sync copies messages without moving or deleting them in Orion webmail/Outlook; CRM Sent and Drafts are stored locally and are not synced to provider Sent/Drafts folders. To enable SalesDesk, link a user's email to an agent profile and enable that profile's **SalesDesk** flag from Agents. A normal Salesperson Agent sees only records owned by that Agent profile; record visibility follows owner, not creator. Admins and Supervisors retain full workspace access and can view CRM data across salespeople. An Admin who also has an enabled SalesDesk Agent profile can own CRM records; those Admin-owned records are not visible to normal Salesperson Agents. Agent and organization records are archived rather than deleted.

Immediately after `20261211_sales_crm_stock_catalog.sql`, apply `lib/db/migrations/20261227_sales_crm_stock_price_history.sql`. This migration is append-only and requires the existing `sales_crm_stock_items` catalog and `users` tables. It stores the previous/new unit price excluding VAT or null, previous/new fixed/on-request/not-listed status, a required reason, the acting user, and its creation timestamp. Fixed prices require a non-negative unit price; on-request and not-listed prices must have no unit price. Deploy the selling-price API and web/mobile controls only after this migration succeeds.

For Wix website lead intake, apply `lib/db/migrations/20261223_wix_website_lead_submissions.sql` before deploying the integration endpoint. Configure `WIX_WEBSITE_LEAD_SECRET` in Render and store the same generated secret in Wix Secrets Manager. The endpoint is `POST /api/integrations/wix/website-leads`; it accepts `submissionId`, `name`, and `company` (required), plus optional `email`, `phone`, and `message`. It sets the source to `Orion website` and assigns the lead to the active SalesDesk Agent profile matching `WIX_WEBSITE_LEAD_OWNER_EMAIL` (defaults to `leads@oriontracking.co.za`). The endpoint uses the Wix submission ID for idempotency and returns the original lead on repeat delivery. Confirm the Wix Forms V2 backend event and the actual stable submission-ID property before enabling Wix calls; this code does not assume `onAfterSave` is valid for that form.

## Local production-build preview

Copy the relevant example values to local, ignored environment files and use provider-issued test credentials. Never commit `.env` files or production secrets. Set both `VITE_API_URL` and `VITE_WS_URL` before building to test the frontend against the hosted API.

The repository currently tracks `artifacts/api-server/.env` and `artifacts/ticket-system/.env`. The new ignore rules do not untrack files already in Git. Review and remove those files from version control before pushing; if either contains a real credential, rotate it and remove it from repository history as well.
