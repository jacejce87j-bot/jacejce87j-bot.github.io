BEGIN;

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Dashboard and reporting overview',
  'Use SupportDesk dashboards and reports to monitor ticket activity, service performance, and agent workload.',
  $kba_dashboard$
Purpose
The Dashboard and Reports areas help supervisors and support staff monitor queues and review service performance. Report results reflect the data and access available to your account.

Dashboard
1. Select Dashboard from the SupportDesk navigation.
2. Review the ticket and workload summaries, activity, assignment status, and SLA health shown on the page.
3. Use the dashboard as a triage overview; open the relevant ticket or report when you need to investigate an individual record.

Reports
1. Select Reports to search and review ticket records. Use the available search and status filters to narrow the results.
2. Use Report Builder to inspect ticket details or summarize results using the available pivot fields.
3. Use Agent KPIs for agent-level performance summaries. Treat the displayed period and filters as part of the result when comparing figures.
4. Where a report offers a drill-down, open the matching tickets to review the underlying records. Clear the report filters when returning to the general ticket list.

Tips
- If a result appears incomplete, check the selected period, filters, and your account permissions before assuming data is missing.
- Report data is operational guidance; confirm the individual ticket before taking action.
$kba_dashboard$,
  ARRAY['dashboard', 'reports', 'analytics', 'agent-kpis']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Dashboard and reporting overview'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Managing support tickets',
  'Create, triage, update, and resolve customer tickets, including comments, attachments, and stock used on a job.',
  $kba_tickets$
Purpose
Tickets are the central record for customer support work. Keep the requester, organisation, service location, owner, status, and work notes accurate so the next person can continue the case.

Find and create tickets
1. Select Tickets to search the ticket list or filter by status. Open a row to view its history and details.
2. Select New Ticket to enter the subject and description, choose the requester and (when applicable) organisation and site, set a booking date if needed, assign an agent, and set priority, type, or channel.
3. Add relevant files in Attachments, then select Create Ticket. Re-open the ticket to confirm its details.

Work a ticket
1. Open a ticket and review its description, customer details, attachments, and previous comments.
2. Update the assignee, priority, and status as the work progresses. Available statuses include Open, Pending, On Hold, Solved, and Closed.
3. Add a public reply when communicating with the requester. Use an internal note for staff-only context; check the comment mode before posting.
4. Add ticket attachments when they help explain or document the work. Use the protected attachment controls in SupportDesk.
5. If the work consumes tracked inventory, record the stock usage on the ticket so the movement is auditable. Correct an entry only when you have verified the actual usage.
6. Mark the ticket Solved when the work is complete. Merge only confirmed duplicate tickets; check the target ticket first because the merged ticket is closed.

Create a knowledge article
Use Create KBA on the ticket when a resolution is reusable. The prefilled draft contains the ticket description and public replies, not internal notes. Review and remove customer-specific information before saving.

Good practice
- Use clear, factual updates and avoid putting passwords or other secrets in ticket text.
- Confirm the selected organisation and site before dispatching work.
- Follow your team's priority and SLA procedures; do not change priority solely to bypass a target.
$kba_tickets$,
  ARRAY['tickets', 'support', 'triage', 'comments', 'attachments', 'stock-usage']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Managing support tickets'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Managing contacts, organisations, and service sites',
  'Maintain customer contacts and organisation records, including the correct job address for ticket work.',
  $kba_customers$
Purpose
Contacts identify people who request support. Organisations group customer accounts, and service sites hold the locations where work is performed.

Contacts
1. Open Contacts and search for the person before creating a new record.
2. Create or edit the contact with the person's name and email; add a phone number and notes when useful.
3. Link the contact to the correct organisation when known. Review the contact's associated tickets when investigating previous requests.

Organisations and sites
1. Open Organisations and search before adding an account to avoid duplicates.
2. Maintain the organisation's name and available account details. Its default service address is a fallback when no site is configured.
3. Add a named site for each distinct work location. Enter the full job address and, when available, the site's latitude and longitude.
4. Edit or archive records using the organisation controls. Check the linked tickets and contacts before changing or archiving a record.

When creating a ticket
Select the requester and organisation, then select the correct Site / location when sites are listed. The ticket form displays the selected site's job address; if the organisation has no sites, it can use the organisation's default address.

Good practice
- Keep one person per contact record and one customer account per organisation.
- Use a descriptive site name that technicians can recognise.
- Confirm the job address with the customer when it is missing or unclear; do not guess coordinates or location details.
$kba_customers$,
  ARRAY['contacts', 'organisations', 'customers', 'service-sites']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Managing contacts, organisations, and service sites'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Managing users, agents, and access',
  'Understand customer user records, support agent records, and the access controls used by SupportDesk and SalesDesk.',
  $kba_users$
Purpose
SupportDesk separates user records from agent records. Use the appropriate management area and grant only the access needed for a person's role.

Users
1. Open Users to review or manage user accounts.
2. When creating a user, provide the person's name, email, and an initial password according to your organisation's onboarding process.
3. Use the available role controls to assign the correct application role. Use the password-management controls only after verifying the account owner.

Agents
1. Open Agents to manage the staff roster used for ticket assignment.
2. Keep the agent's name and email current so assignments and reporting are understandable.
3. SalesDesk access is controlled by the salesperson setting on an agent. Enable it only for staff who should use the CRM.
4. Archive or unarchive an agent when their operational status changes. Review assignment and access implications before removing a record.

Access notes
- Admin-only actions are intentionally restricted. If a control is unavailable, contact a SupportDesk administrator rather than sharing credentials.
- A salesperson-enabled agent sees SalesDesk instead of the standard SupportDesk mobile tabs. Admins and supervisors can also access SalesDesk in the web application.
- Never send passwords in tickets, comments, or knowledge articles. Use the approved account recovery or password-change process.
$kba_users$,
  ARRAY['users', 'agents', 'roles', 'access', 'salesperson']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Managing users, agents, and access'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Configuring ticket workflows',
  'Administrator guidance for routing, service-level policies, reusable ticket templates, and response macros.',
  $kba_settings$
Purpose
Settings control common ticket workflows. Changes can affect how work is assigned and how staff communicate, so review them with the relevant team before saving.

Routing
1. In Settings, choose the on-call agent and optional backup agent.
2. Select Save routing. New unassigned tickets can be routed using this configuration.
3. Review the assignment outcome after changing the schedule or roster.

SLA policies
1. Add a clearly named policy and choose the priority it applies to.
2. Enter first-response and resolution targets in minutes, then save the policy.
3. Keep the policy active only while it is valid. Edit or deactivate it when service targets change.

Ticket templates
1. Add a descriptive template name and reusable description text.
2. Save the template, then keep it active for staff to select on ticket creation.
3. A template fills the ticket description only; it does not set the subject, priority, requester, or other ticket fields.

Ticket macros
1. Add a macro name and the reusable text.
2. Choose whether it is available everywhere, in ticket descriptions, public replies, or internal notes.
3. Review wording and scope before use. A macro is text assistance, so verify and personalise the content before sending it to a customer.

Permissions
Settings access varies by function. SLA and routing configuration is administrator-controlled; template and macro management is limited to authorised support roles. Ask an administrator if you need access.
$kba_settings$,
  ARRAY['settings', 'routing', 'sla', 'templates', 'macros', 'administration']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Configuring ticket workflows'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Managing device types',
  'Maintain the device-type options used to describe tracking and camera equipment in SupportDesk records.',
  $kba_devices$
Purpose
Device Types maintains the equipment-type options available to SupportDesk. Keeping these values consistent improves ticket entry and reporting.

Maintain device types
1. Select Device Types from the Fleet / Operations navigation.
2. Review the existing options before adding a new value. Search or visually check for spelling variations and duplicates.
3. Add the appropriate tracking-device or camera-device type using the matching section.
4. Remove an option only after checking whether it is still needed for existing work or reporting.

Good practice
- Use the approved product naming and spelling.
- Do not add a one-off customer description as a device type; record customer-specific details on the relevant ticket or account instead.
- If an expected option is missing and you cannot manage the catalogue, contact an administrator.
$kba_devices$,
  ARRAY['device-types', 'fleet', 'equipment', 'configuration']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Managing device types'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Using the Vehicle Health Monitor',
  'Import and review Orion vehicle-health PDF reports, validate unit data, and export the filtered results.',
  $kba_health$
Purpose
Vehicle Health Monitor stores validated unit data parsed from Orion PDF health reports. The current page is in upload-only validation mode: it does not create tickets automatically, and the ticket action is disabled.

Import a report
1. Open Vehicle Health from Fleet / Operations.
2. Select Upload Orion PDF or drag a PDF report into the upload area.
3. Wait for parsing to finish. Review the import result, including valid units and rejected rows.
4. Refresh the page or wait for its periodic refresh to see persisted units.

Review units
1. Search by organisation, registration, device ID, or address.
2. Use the organisation and severity filters and sort options to focus the list.
3. Check the registration, organisation mapping, offline duration, severity, last update/status, and available location details.
4. Investigate rejected rows or unlinked organisations before relying on the data. A report association is shown as exact when the unit is linked to an organisation.
5. Export the currently filtered results as CSV or PDF when a review copy is needed.

Important
- An imported health record is not a ticket. If follow-up is required, create and assign a ticket through the normal ticket workflow after confirming the unit and customer.
- Do not infer a fault solely from a severity label; review the last status and report details.
$kba_health$,
  ARRAY['vehicle-health', 'fleet', 'pdf-import', 'data-quality']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Using the Vehicle Health Monitor'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Managing stock in Orion Stock',
  'Track central stock, allocate items to field agents, record returns and counts, and review ticket stock usage.',
  $kba_stock$
Purpose
Orion Stock is the central stockroom. Transfers to a Field Agent reduce the Orion Stock balance and increase that agent's on-hand balance. Record movements promptly so the displayed balances remain useful.

Set up stock
1. Open Stock. Admins and supervisors can add stock items with a name, optional SKU, unit, and starting balance.
2. Add Field Agents to the stock module. These are stock holders in this inventory workflow.
3. Check item names, units, and opening counts before saving.

Allocate stock
1. In Allocate stock from Orion Stock, select a Field Agent and stock item.
2. Enter a positive whole-number quantity and select Transfer stock.
3. Confirm the success message and review both the Orion Stock and Field Agent balances.
4. If the available central balance is insufficient, correct the count or transfer a smaller quantity; do not create an off-system workaround.

Record returns and count corrections
1. In the Field Agents section, enter the quantity being returned and select Return to Orion Stock. The return cannot exceed the agent's displayed balance.
2. For a physical stock take, enter the counted Orion Stock balance and a clear reason, then save the count.
3. Use View history to inspect recent movements, including transfers, returns, ticket references, and count reasons.

Record job usage
On a ticket, use its stock-usage controls to record items actually consumed during the work. This updates inventory movement history. Correct or remove an entry only after checking the job record.

Permissions and mobile
Stock management actions are limited to administrators and supervisors. The agent mobile app provides stock views and allocation controls according to the signed-in user's access. Salesperson-enabled agents use SalesDesk mobile instead of the standard ticket-and-stock tabs.
$kba_stock$,
  ARRAY['stock', 'inventory', 'orion-stock', 'field-agents', 'ticket-usage']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Managing stock in Orion Stock'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Using SalesDesk CRM',
  'Capture prospects, manage deals and pipelines, log sales activity, schedule follow-ups, and understand SalesDesk access and record rules.',
  $kba_sales$
Purpose and access
SalesDesk is the internal CRM for authorised sales staff. In the web application, admins and supervisors can access the SalesDesk area; an agent must be enabled as a salesperson to use it. Salesperson access is managed on the agent record.

Leads
1. Open Leads and search before adding a prospect.
2. Add the lead's name and available company, email, phone, source, and owner details.
3. Open a lead to review its details and activity history. Log interactions as they happen.
4. Convert a qualified lead to a deal after selecting or confirming the organisation and opportunity details.

Deals and pipeline
1. Open Pipeline to review active deals by stage. Use the pipeline and stage filters to focus the view.
2. Create a deal against the correct organisation, enter a clear title and value, and set an owner and expected close date where applicable.
3. Move a deal through stages as its status changes. Use won/lost views to review closed outcomes; authorised leaders can reassign or archive deals.
4. Open deal details and history when you need to review custom fields or prior changes. Use the available import/export tools for controlled bulk work; validate imported rows before committing.

Activities and follow-ups
1. Log calls, meetings, emails, or other available activity types against the relevant organisation or deal.
2. Add a concise subject and useful notes. For an active deal, record a next step and due date so the follow-up appears in the calendar.
3. Review Activities and Calendar regularly and update follow-ups when dates or plans change.

Goals and Insights
- Goals are set by admins for a salesperson and a defined period. Review progress against activities, deals created/won, and value.
- Insights summarise sales performance and pipeline. Confirm the selected period and record ownership before comparing results.

SalesDesk rules
- Salesperson-enabled agents see only their own CRM records. Admins and Supervisors have broader access.
- Deal ownership is based on the salesperson owner; creator and owner are separate. Admins and Supervisors can assign deals to active salespeople.
- Moving a deal forward through stages does not require a note. Moving a deal backward requires a correction note.
- Reopening a Won or Lost deal is restricted to Admins or Supervisors and requires a reason. Reassignment also requires a reason and is recorded separately from stage history.
- Deals owned by archived salespeople are read-only until reassigned. Archive deals rather than deleting them; archived deals are excluded from normal pipeline results.
- Only Admins create goals. Goal periods are calculated using South Africa time.

Mobile Sales CRM
Salesperson-enabled agents see the Sales CRM mobile tab instead of the standard My Queue, Create Ticket, and Stock tabs. Mobile Sales CRM includes Pipeline, Leads, Follow-ups, and Insights. Refresh or pull down to refresh when you need current data.

Good practice
- Keep lead, organisation, owner, value, stage, and next-step data current.
- Do not create a duplicate organisation just to convert a lead; search and select the existing customer when appropriate.
- SalesDesk access and record visibility are enforced by the API; use the supported account and reassignment workflows.
$kba_sales$,
  ARRAY['salesdesk', 'crm', 'leads', 'deals', 'activities', 'pipeline', 'mobile-sales']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Using SalesDesk CRM'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Using the SupportDesk mobile agent app',
  'Work assigned tickets, create new tickets, add updates and attachments, and review stock from a mobile device.',
  $kba_mobile$
Sign in and tabs
Sign in with your SupportDesk account. The app checks account access before displaying its tabs.
- Standard support agents see My Queue, Create Ticket, and Stock.
- Agents enabled as Salespeople see Sales CRM instead of the standard support tabs. This is intentional; ask an administrator if the wrong workspace appears.

My Queue
1. Open My Queue to review tickets assigned to you.
2. Select a ticket to read its details and history.
3. Add a public reply or internal note using the correct comment mode, update the ticket status, and attach relevant files as needed.
4. If an attachment upload fails, use the displayed retry action and confirm that the attachment is listed before leaving the ticket.

Create Ticket
1. Open Create Ticket and enter the customer request clearly.
2. Select the appropriate requester, organisation, and available job details; set the assignment and other ticket fields shown in the form.
3. Add attachments when useful and submit the ticket. Confirm the success message before navigating away.

Stock
Open Stock to review Orion Stock and, where permitted, allocate stock or inspect a Field Agent's balance. Transfers reduce the central balance. Only allocate items that are physically being issued.

Troubleshooting
- If the app cannot verify access or load data, check the network and sign-in, then use the retry control.
- If the available tabs do not match your role, ask an administrator to verify the salesperson setting rather than using another person's account.
- The mobile app's data environment may differ from the web application's environment. Confirm which environment you are signed into before comparing records.
$kba_mobile$,
  ARRAY['mobile', 'agent-app', 'tickets', 'stock', 'salesdesk']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Using the SupportDesk mobile agent app'
);

INSERT INTO public.knowledge_base_articles (title, summary, content, tags, status, created_by)
SELECT
  'Creating and maintaining Knowledge Base articles',
  'Search internal reference articles, create drafts, publish reviewed guidance, and turn reusable ticket resolutions into articles.',
  $kba_knowledge$
Purpose
The SupportDesk Knowledge Base is a staff reference area. Articles can be Draft, Published, or Archived; publishing makes an article available in the internal knowledge list, not a public customer portal.

Find and create an article
1. Open Knowledge Base and search by title, summary, or article content before creating a new entry.
2. Select Create article and enter a specific title, a short summary, the procedure or explanation, and useful comma-separated tags.
3. Save as a draft for review. Drafts are appropriate for new content until an owner checks the steps and permissions.

Create an article from a ticket
1. Open a resolved ticket with a reusable solution and select Create KBA.
2. Review the prefilled title and content. The draft includes the ticket description and public replies; internal notes are excluded.
3. Remove customer-specific details, credentials, personal information, and any statements that should not be reused. Rewrite the steps so they apply generally.
4. Save the draft, then review it in Knowledge Base.

Review and maintain
1. Open an article to edit its title, summary, content, tags, or status.
2. Publish only after checking that the procedure matches the current product, access requirements, and terminology.
3. Update or archive outdated guidance rather than leaving conflicting instructions published.
4. Search the Knowledge Base after editing to confirm that the article is discoverable by its key terms.

Content standard
Write for the intended internal audience. Use ordered steps for workflows, explain role restrictions, state important limitations, and avoid secrets or unnecessary customer data.
$kba_knowledge$,
  ARRAY['knowledge-base', 'articles', 'documentation', 'drafts', 'publishing']::text[],
  'draft',
  'SupportDesk documentation'
WHERE NOT EXISTS (
  SELECT 1 FROM public.knowledge_base_articles WHERE title = 'Creating and maintaining Knowledge Base articles'
);

COMMIT;

SELECT id, title, status
FROM public.knowledge_base_articles
WHERE title IN (
  'Dashboard and reporting overview',
  'Managing support tickets',
  'Managing contacts, organisations, and service sites',
  'Managing users, agents, and access',
  'Configuring ticket workflows',
  'Managing device types',
  'Using the Vehicle Health Monitor',
  'Managing stock in Orion Stock',
  'Using SalesDesk CRM',
  'Using the SupportDesk mobile agent app',
  'Creating and maintaining Knowledge Base articles'
)
ORDER BY title;
