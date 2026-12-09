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

Ticket photos are converted to JPEG, resized to at most 1920 pixels on the longest edge, and compressed to 1.5 MiB or less before database storage. The API also accepts older mobile upload requests but stores only their compressed preview. Previously stored image pairs are not modified by this behavior.

Render supplies `PORT`; do not pin it. The health check is `/api/healthz`. Configure the hosted database and apply the project's database schema/migrations before sending production traffic. For an existing database with ticket macros already installed, apply `lib/db/migrations/20260921_macro_usage.sql` to enable macro usage analytics. If ticket macros are not installed yet, apply `20260921_ticket_macros.sql` first. For stock tracking, apply `lib/db/migrations/20261019_seed_initial_stock_items.sql` followed by `lib/db/migrations/20261023_field_agent_stock.sql`; the first seeds the supplied, unambiguous Orion Stock opening balances and the second enables Field Agent balances and transfers. Apply `lib/db/migrations/20261024_stock_returns.sql` afterward to enable returning Field Agent stock to Orion Stock. Apply `lib/db/migrations/20261027_job_card_address_schedule.sql` to add organization service addresses and ticket booking date/time, then `lib/db/migrations/20261028_ticket_template_values.sql` to persist all selected template fields on tickets, `lib/db/migrations/20261029_organization_sites.sql` to enable organization sites and ticket job-location snapshots, `lib/db/migrations/20261030_organization_site_coordinates.sql` to store optional site latitude and longitude, and `lib/db/migrations/20261030_attachment_preview_idempotency.sql` to link photo previews to retained originals and make photo-upload retries idempotent. Apply `lib/db/migrations/20261125_audit_events.sql` before deploying the security-hardened API: write requests fail closed if the audit table is unavailable. This migration also demotes `crawlerrobo@gmail.com` to `end_user` (if present) and records the change. Apply `lib/db/migrations/20261203_add_agent_push_tokens.sql` before deploying assignment push notifications. For Android push, configure Firebase Cloud Messaging v1 credentials for the existing EAS project, then build and install a new APK; the app asks each signed-in agent for notification permission and registers that installation's Expo push token. Public registration is disabled; administrators provision staff accounts, while `end_user` accounts cannot sign in to the staff application. The fleet quantity is excluded until its SKU (`OTFLEET130` or `OTFLEET150`) is confirmed. Do not point the hosted service at the laptop's local database.

## SalesDesk CRM

Before deploying the CRM, apply `lib/db/migrations/20261207_sales_tracking.sql` to a disposable non-production database and verify the schema and SalesDesk flows there. This migration has not been run as part of the code change; do not deploy the CRM API before the target database is migrated. To enable a Sales account, keep the user role as `agent`, link its email to an agent profile, and enable that profile's **SalesDesk** flag from Agents. Such accounts are limited to CRM pages and their own sales records; Admins and Supervisors retain their existing workspace access and gain SalesDesk. Agent and organization records are archived rather than deleted.

## Local production-build preview

Copy the relevant example values to local, ignored environment files and use provider-issued test credentials. Never commit `.env` files or production secrets. Set both `VITE_API_URL` and `VITE_WS_URL` before building to test the frontend against the hosted API.

The repository currently tracks `artifacts/api-server/.env` and `artifacts/ticket-system/.env`. The new ignore rules do not untrack files already in Git. Review and remove those files from version control before pushing; if either contains a real credential, rotate it and remove it from repository history as well.
