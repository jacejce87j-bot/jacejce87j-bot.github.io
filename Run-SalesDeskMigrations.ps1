param(
    [switch]$Preview
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$migrationFiles = @(
    '20261209_sales_customer_lead_companies.sql',
    '20261210_sales_vehicle_stock_requirements.sql',
    '20261210_salesdesk_workflow_corrections.sql',
    '20261210_salesdesk_invoice_stock_rules.sql',
    '20261211_sales_mail.sql',
    '20261211_sales_mailbox_isolation.sql',
    '20261211_sales_crm_stock_catalog.sql'
)

foreach ($file in $migrationFiles) {
    $migrationPath = Join-Path $PSScriptRoot "lib\db\migrations\$file"
    if (-not (Test-Path -LiteralPath $migrationPath -PathType Leaf)) {
        throw "Required migration file not found: $migrationPath"
    }
}

$originalDatabaseUrl = $env:RENDER_DATABASE_URL
$databaseUrl = $originalDatabaseUrl
$secureUrl = $null
$urlPointer = [IntPtr]::Zero

try {
    if ([string]::IsNullOrWhiteSpace($databaseUrl)) {
        $secureUrl = Read-Host 'Paste the Render EXTERNAL PostgreSQL URL (input is hidden)' -AsSecureString
        $urlPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUrl)
        $databaseUrl = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($urlPointer)
    }

    $databaseUri = $null
    if (-not [Uri]::TryCreate($databaseUrl, [UriKind]::Absolute, [ref]$databaseUri)) {
        throw 'The supplied database URL is not a valid absolute URL.'
    }
    if ($databaseUri.Scheme -notin @('postgres', 'postgresql')) {
        throw 'Expected a PostgreSQL connection URL.'
    }
    if (-not $databaseUri.Host.EndsWith('.render.com', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Refusing to continue: the host is not a Render PostgreSQL host (*.render.com).'
    }

    $databaseName = [Uri]::UnescapeDataString($databaseUri.AbsolutePath.TrimStart('/'))
    if ([string]::IsNullOrWhiteSpace($databaseName)) {
        throw 'Could not read the database name from the connection URL.'
    }

    Write-Host ''
    Write-Host 'Target host:     ' $databaseUri.Host
    Write-Host 'Target database: ' $databaseName
    Write-Host 'Migrations:      ' ($migrationFiles -join ', ')
    Write-Host ''
    if ($Preview) {
        Write-Warning 'Preview mode only: the script will connect and check prerequisites without changing the database.'
    } else {
        Write-Warning 'Back up the production database first. This script applies production schema/data changes.'
        $confirmation = Read-Host "Type APPLY $databaseName to continue"
        if ($confirmation -cne "APPLY $databaseName") {
            throw 'Confirmation did not match; no migrations were run.'
        }
    }

    $env:RENDER_DATABASE_URL = $databaseUrl
    if ($Preview) {
        $env:SALESDESK_MIGRATION_PREVIEW = '1'
    } else {
        Remove-Item Env:\SALESDESK_MIGRATION_PREVIEW -ErrorAction SilentlyContinue
    }

    $nodeScript = @'
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const migrationFiles = [
  "20261209_sales_customer_lead_companies.sql",
  "20261210_sales_vehicle_stock_requirements.sql",
  "20261210_salesdesk_workflow_corrections.sql",
  "20261210_salesdesk_invoice_stock_rules.sql",
  "20261211_sales_mail.sql",
  "20261211_sales_mailbox_isolation.sql",
  "20261211_sales_crm_stock_catalog.sql",
];
const requiredTables = [
  "users",
  "agents",
  "organizations",
  "stock_items",
  "sales_deals",
  "sales_activities",
  "sales_leads",
  "sales_pipelines",
  "sales_pipeline_stages",
  "sales_deal_stage_history",
  "knowledge_base_articles",
];

const connectionString = process.env.RENDER_DATABASE_URL;
if (!connectionString) throw new Error("Missing Render database URL.");

const client = new pg.Client({
  connectionString,
  ssl: { rejectUnauthorized: true },
  connectionTimeoutMillis: 15000,
  query_timeout: 120000,
});

try {
  await client.connect();
  const identity = await client.query(
    "SELECT current_database() AS database, current_user AS username",
  );
  console.log(`Connected to database "${identity.rows[0].database}" as "${identity.rows[0].username}".`);

  const tableResult = await client.query(
    "SELECT required.name, to_regclass('public.' || required.name) IS NOT NULL AS present FROM unnest($1::text[]) AS required(name)",
    [requiredTables],
  );
  const missingTables = tableResult.rows.filter((row) => !row.present).map((row) => row.name);
  if (missingTables.length) {
    throw new Error(
      `Required existing SalesDesk/stock tables are missing: ${missingTables.join(", ")}. ` +
      "This runner intentionally does not bootstrap the SalesDesk baseline or stock schema.",
    );
  }

  if (process.env.SALESDESK_MIGRATION_PREVIEW === "1") {
    console.log("Preflight passed. Preview only; no migrations were applied.");
    for (const file of migrationFiles) console.log(`Would apply: ${file}`);
    process.exitCode = 0;
  } else {
    for (const file of migrationFiles) {
      const sql = fs.readFileSync(
        path.join(process.cwd(), "lib", "db", "migrations", file),
        "utf8",
      );
      console.log(`Applying ${file}...`);
      try {
        if (file === "20261211_sales_mail.sql") await client.query("BEGIN");
        await client.query(sql);
        if (file === "20261211_sales_mail.sql") await client.query("COMMIT");
        console.log(`Applied ${file}`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw new Error(`Migration failed: ${file}`, { cause: error });
      }
    }

    const verify = await client.query(`
      SELECT
        to_regclass('public.sales_customer_lead_companies') IS NOT NULL AS customer_lead_companies,
        to_regclass('public.sales_deal_stock_allocations') IS NOT NULL AS deal_stock_allocations,
        to_regclass('public.sales_mail_templates') IS NOT NULL AS mail_templates,
        to_regclass('public.sales_mail_messages') IS NOT NULL AS mail_messages,
        to_regclass('public.sales_mail_accounts') IS NOT NULL AS mail_accounts,
        to_regclass('public.sales_crm_stock_items') IS NOT NULL AS crm_stock_items,
        to_regclass('public.sales_crm_deal_stock_allocations') IS NOT NULL AS crm_deal_stock_allocations,
        to_regclass('public.sales_crm_stock_movements') IS NOT NULL AS crm_stock_movements,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sales_mail_messages'
            AND column_name = 'mailbox_agent_id'
        ) AS mail_mailbox_owner,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sales_deals'
            AND column_name = 'vehicle_count'
        ) AS deal_vehicle_count,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sales_leads'
            AND column_name = 'cellphone'
        ) AS lead_cellphone
    `);
    const result = verify.rows[0];
    const failedChecks = Object.entries(result)
      .filter(([, present]) => present !== true)
      .map(([name]) => name);
    if (failedChecks.length) {
      throw new Error(`Post-migration verification failed: ${failedChecks.join(", ")}`);
    }
    const stockItems = await client.query(
      "SELECT count(*)::int AS total FROM public.sales_crm_stock_items",
    );
    if (stockItems.rows[0].total < 58) {
      throw new Error(`CRM price-list verification failed: expected at least 58 coded items, found ${stockItems.rows[0].total}.`);
    }
    console.log("Post-migration verification passed.");
    console.log("Production SalesDesk migrations completed.");
  }
} finally {
  await client.end().catch(() => undefined);
}
'@

    $nodeScriptPath = Join-Path $PSScriptRoot ('.salesdesk-migrations-' + [guid]::NewGuid().ToString() + '.mjs')
    try {
        [IO.File]::WriteAllText(
            $nodeScriptPath,
            $nodeScript,
            [Text.UTF8Encoding]::new($false)
        )
        & node $nodeScriptPath
        if ($LASTEXITCODE -ne 0) {
            throw "Migration runner exited with code $LASTEXITCODE."
        }
    } finally {
        Remove-Item -LiteralPath $nodeScriptPath -Force -ErrorAction SilentlyContinue
    }
} finally {
    if ($urlPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($urlPointer)
    }
    if ($originalDatabaseUrl) {
        $env:RENDER_DATABASE_URL = $originalDatabaseUrl
    } else {
        Remove-Item Env:\RENDER_DATABASE_URL -ErrorAction SilentlyContinue
    }
    Remove-Item Env:\SALESDESK_MIGRATION_PREVIEW -ErrorAction SilentlyContinue
    if ($secureUrl) {
        $secureUrl.Dispose()
    }
    $databaseUrl = $null
}
