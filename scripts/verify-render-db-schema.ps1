param(
    [string]$DatabaseUrl = $env:DATABASE_URL
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($DatabaseUrl)) {
    throw 'Set DATABASE_URL to the Render external PostgreSQL URL before running this script.'
}

$DatabaseUrl = $DatabaseUrl.Trim()
if (
    $DatabaseUrl.Length -ge 2 -and
    (($DatabaseUrl[0] -eq '"' -and $DatabaseUrl[$DatabaseUrl.Length - 1] -eq '"') -or
     ($DatabaseUrl[0] -eq "'" -and $DatabaseUrl[$DatabaseUrl.Length - 1] -eq "'"))
) {
    $DatabaseUrl = $DatabaseUrl.Substring(1, $DatabaseUrl.Length - 2).Trim()
}

$schemeSeparator = $DatabaseUrl.IndexOf('://')
$scheme = if ($schemeSeparator -gt 0) {
    $DatabaseUrl.Substring(0, $schemeSeparator).ToLowerInvariant()
}
else {
    '<missing>'
}

if ($scheme -notin @('postgres', 'postgresql')) {
    throw "DATABASE_URL must start with postgres:// or postgresql:// (detected scheme: $scheme). Paste only the URL, without a DATABASE_URL= prefix."
}

try {
    $databaseUri = [System.Uri]$DatabaseUrl
}
catch {
    throw 'DATABASE_URL is not a valid PostgreSQL connection URL.'
}

if ($databaseUri.Host -in @('localhost', '127.0.0.1', '::1')) {
    throw 'Refusing to inspect a local database. Use the Render external database URL.'
}

$psqlCommand = Get-Command 'psql' -ErrorAction SilentlyContinue
$psqlPath = if ($psqlCommand) { $psqlCommand.Source } else { $null }

if (-not $psqlPath) {
    $postgresRoot = Join-Path $env:ProgramFiles 'PostgreSQL'
    if (Test-Path -LiteralPath $postgresRoot) {
        $installations = Get-ChildItem -LiteralPath $postgresRoot -Directory -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending
        foreach ($installation in $installations) {
            $candidate = Join-Path $installation.FullName 'bin\psql.exe'
            if (Test-Path -LiteralPath $candidate) {
                $psqlPath = $candidate
                break
            }
        }
    }
}

if (-not $psqlPath) {
    throw 'psql.exe was not found on PATH or under the standard PostgreSQL installation folder in Program Files.'
}

Write-Host "Read-only schema check target: $($databaseUri.Host)/$($databaseUri.AbsolutePath.TrimStart('/'))"
$confirmation = Read-Host 'Type CHECK to continue'
if ($confirmation -cne 'CHECK') {
    throw 'Cancelled; no database queries were run.'
}

function Invoke-ReadOnlyPsql {
    param([Parameter(Mandatory = $true)][string]$Query)

    $output = & $script:psqlPath -X -A -t -v ON_ERROR_STOP=1 -c $Query $DatabaseUrl 2>&1
    if ($LASTEXITCODE -ne 0) {
        foreach ($line in $output) {
            Write-Host ([string]$line)
        }
        throw 'Read-only PostgreSQL query failed.'
    }

    return $output
}

$requirements = [ordered]@{
    '20261027_job_card_address_schedule.sql' = [ordered]@{
        organizations = @('address')
        tickets       = @('scheduled_at')
    }
    '20261028_ticket_template_values.sql' = [ordered]@{
        tickets = @('template_data')
    }
    '20261220_ticket_template_link.sql' = [ordered]@{
        tickets = @('ticket_template_id')
    }
    '20261029_organization_sites.sql' = [ordered]@{
        organization_sites = @('id', 'organization_id', 'name', 'address', 'created_at', 'updated_at')
        tickets            = @('site_id', 'site_name', 'site_address')
    }
    '20261030_organization_site_coordinates.sql' = [ordered]@{
        organization_sites = @('latitude', 'longitude')
    }
    '20261125_audit_events.sql' = [ordered]@{
        audit_events = @(
            'id', 'request_id', 'actor_type', 'actor_user_id', 'actor_email',
            'actor_role', 'event_type', 'action', 'resource_type', 'resource_id',
            'subject_email', 'route', 'http_method', 'status_code', 'succeeded',
            'changed_fields', 'created_at'
        )
    }
    '20261203_add_agent_push_tokens.sql' = [ordered]@{
        agent_push_tokens = @('id', 'agent_id', 'token', 'created_at', 'updated_at')
    }
    '20261207_sales_tracking.sql' = [ordered]@{
        users = @('is_archived', 'archived_at', 'archived_by_user_id')
        agents = @('is_salesperson', 'is_archived', 'archived_at', 'archived_by_user_id')
        organizations = @('is_archived', 'archived_at', 'archived_by_user_id')
        sales_deals = @(
            'id', 'organization_id', 'contact_id', 'owner_agent_id', 'created_by_user_id',
            'title', 'value', 'currency', 'stage', 'expected_close_date', 'won_at',
            'is_archived', 'archived_at', 'archived_by_user_id', 'created_at', 'updated_at'
        )
        sales_activities = @(
            'id', 'deal_id', 'organization_id', 'salesperson_agent_id', 'created_by_user_id',
            'activity_type', 'subject', 'notes', 'duration_minutes', 'outcome', 'next_step',
            'next_step_due_at', 'occurred_at', 'created_at'
        )
        sales_goals = @(
            'id', 'agent_id', 'created_by_user_id', 'period', 'period_start', 'period_end',
            'target_activities', 'target_deals_created', 'target_deals_won', 'target_value',
            'created_at'
        )
        sales_deal_stage_history = @(
            'id', 'deal_id', 'from_stage', 'to_stage', 'changed_by_user_id', 'note', 'changed_at'
        )
        sales_deal_assignment_history = @(
            'id', 'deal_id', 'from_agent_id', 'to_agent_id', 'changed_by_user_id', 'reason', 'changed_at'
        )
    }
    '20261208_sales_workflows.sql' = [ordered]@{
        sales_pipelines = @(
            'id', 'name', 'is_default', 'is_archived', 'created_by_user_id', 'created_at', 'updated_at'
        )
        sales_pipeline_stages = @(
            'id', 'pipeline_id', 'name', 'stage_key', 'stage_kind', 'position',
            'probability', 'rotting_days', 'is_archived', 'created_at', 'updated_at'
        )
        sales_deals = @('pipeline_id', 'pipeline_stage_id')
        sales_deal_stage_history = @('from_pipeline_stage_id', 'to_pipeline_stage_id')
        sales_leads = @(
            'id', 'name', 'email', 'phone', 'company', 'source', 'status', 'owner_agent_id',
            'organization_id', 'contact_id', 'converted_deal_id', 'created_by_user_id',
            'is_archived', 'created_at', 'updated_at'
        )
        sales_lead_activities = @(
            'id', 'lead_id', 'activity_type', 'subject', 'notes', 'occurred_at',
            'created_by_user_id', 'created_at'
        )
        sales_custom_fields = @(
            'id', 'entity_type', 'name', 'field_key', 'field_type', 'options', 'is_required',
            'position', 'is_archived', 'created_by_user_id', 'created_at', 'updated_at'
        )
        sales_deal_custom_field_values = @(
            'id', 'deal_id', 'field_id', 'value', 'updated_by_user_id', 'updated_at'
        )
    }
    '20261209_sales_customer_lead_companies.sql' = [ordered]@{
        sales_customer_lead_companies = @(
            'id', 'name', 'converted_organization_id', 'created_at', 'updated_at'
        )
        sales_leads = @('customer_lead_company_id')
        sales_deals = @('customer_lead_company_id')
    }
    '20261210_sales_vehicle_stock_requirements.sql' = [ordered]@{
        sales_leads = @('cellphone', 'landline')
        sales_deals = @('vehicle_count')
        stock_items = @('id', 'name', 'sku', 'unit', 'quantity_on_hand')
        sales_deal_stock_allocations = @(
            'id', 'deal_id', 'stock_item_id', 'quantity', 'created_at'
        )
    }
    '20261210_salesdesk_workflow_corrections.sql' = [ordered]@{
        sales_deals = @('label')
        sales_leads = @('vehicle_count_estimate', 'notes')
    }
    '20260926_knowledge_base_articles.sql (KBA prerequisite)' = [ordered]@{
        knowledge_base_articles = @(
            'id', 'title', 'summary', 'content', 'tags', 'status', 'source_ticket_id',
            'created_by', 'created_at', 'updated_at'
        )
    }
}

$nullableRequirements = [ordered]@{
    '20261209_sales_customer_lead_companies.sql' = [ordered]@{
        sales_deals = @('organization_id')
        sales_activities = @('organization_id')
    }
}

$catalogQuery = @'
SELECT table_name || '|' || column_name || '|' || is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;
'@

$actualColumns = @{}
$actualNullability = @{}
foreach ($line in (Invoke-ReadOnlyPsql -Query $catalogQuery)) {
    $value = ([string]$line).Trim()
    if (-not $value) {
        continue
    }

    $parts = $value -split '\|', 3
    if ($parts.Count -ne 3) {
        throw "Unexpected PostgreSQL catalog output: $value"
    }

    $tableName = $parts[0]
    $columnName = $parts[1]
    if (-not $actualColumns.ContainsKey($tableName)) {
        $actualColumns[$tableName] = @{}
        $actualNullability[$tableName] = @{}
    }
    $actualColumns[$tableName][$columnName] = $true
    $actualNullability[$tableName][$columnName] = $parts[2] -eq 'YES'
}

Write-Host ''
Write-Host 'Required migration schema checks (public schema):'
$missingCount = 0
foreach ($migration in $requirements.Keys) {
    $missing = @()
    foreach ($tableName in $requirements[$migration].Keys) {
        foreach ($columnName in $requirements[$migration][$tableName]) {
            if (
                -not $actualColumns.ContainsKey($tableName) -or
                -not $actualColumns[$tableName].ContainsKey($columnName)
            ) {
                $missing += "public.$tableName.$columnName"
            }
        }
        if ($nullableRequirements.Contains($migration)) {
            foreach ($tableName in $nullableRequirements[$migration].Keys) {
                foreach ($columnName in $nullableRequirements[$migration][$tableName]) {
                    if (
                        -not $actualNullability.ContainsKey($tableName) -or
                        -not $actualNullability[$tableName].ContainsKey($columnName) -or
                        -not $actualNullability[$tableName][$columnName]
                    ) {
                        $missing += "public.$tableName.$columnName (must allow NULL)"
                    }
                }
            }
        }
    }

    if ($missing.Count -eq 0) {
        Write-Host "[PRESENT] $migration"
    }
    else {
        Write-Host "[MISSING] $migration"
        foreach ($item in $missing) {
            Write-Host "  - $item"
            $missingCount++
        }
    }
}

$articleTitles = @(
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

$kbaTableAvailable = $actualColumns.ContainsKey('knowledge_base_articles')
if ($kbaTableAvailable) {
    $titleList = ($articleTitles | ForEach-Object { "'" + $_.Replace("'", "''") + "'" }) -join ', '
    $kbaQuery = "SELECT title || '|' || status FROM public.knowledge_base_articles WHERE title IN ($titleList) ORDER BY title;"
    $foundArticles = @(Invoke-ReadOnlyPsql -Query $kbaQuery)
    Write-Host ''
    Write-Host "KBA seed articles found: $($foundArticles.Count) of $($articleTitles.Count)"
    foreach ($article in $foundArticles) {
        Write-Host "  $article"
    }
    if ($foundArticles.Count -lt $articleTitles.Count) {
        Write-Host '  Run 20261208_supportdesk_module_kbas.sql to insert any missing draft articles.'
    }
}
else {
    Write-Host ''
    Write-Host 'KBA seed check skipped because public.knowledge_base_articles is missing.'
}

Write-Host ''
if ($missingCount -gt 0) {
    Write-Host "$missingCount required table/column entries are missing. Review and apply only the corresponding migrations."
    exit 1
}

Write-Host 'All required tables, columns, and nullability checks are present. This check does not validate indexes, constraints, triggers, or app behavior.'
