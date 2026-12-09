$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($env:DATABASE_URL)) {
    throw 'Set DATABASE_URL in this PowerShell session before running this script.'
}

$migrationPath = Join-Path $PSScriptRoot 'lib\db\migrations\20261125_audit_events.sql'
if (-not (Test-Path -LiteralPath $migrationPath)) {
    throw "Audit migration file not found: $migrationPath"
}

try {
    $databaseUri = [System.Uri]$env:DATABASE_URL
}
catch {
    throw 'DATABASE_URL is not a valid PostgreSQL connection URL.'
}

if ($databaseUri.Scheme -notin @('postgres', 'postgresql')) {
    throw 'DATABASE_URL must use the postgres:// or postgresql:// scheme.'
}

if ($databaseUri.Host -in @('localhost', '127.0.0.1', '::1')) {
    throw 'Refusing to run against localhost. Use the external production database URL.'
}

$sslModeMatch = [regex]::Match($databaseUri.Query, '(?:^\?|&)sslmode=([^&]+)', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
$sslMode = if ($sslModeMatch.Success) {
    [System.Uri]::UnescapeDataString($sslModeMatch.Groups[1].Value)
}
else {
    $null
}
if ($sslMode -notin @('require', 'verify-ca', 'verify-full')) {
    throw 'DATABASE_URL must include sslmode=require, sslmode=verify-ca, or sslmode=verify-full.'
}

Write-Host "Database host: $($databaseUri.Host)"
Write-Host "Database name: $($databaseUri.AbsolutePath.TrimStart('/'))"
$confirmation = Read-Host 'Type APPLY to run the audit migration against this database'
if ($confirmation -cne 'APPLY') {
    throw 'Cancelled; migration was not run.'
}

$previousMigrationPath = $env:AUDIT_MIGRATION_PATH
$env:AUDIT_MIGRATION_PATH = $migrationPath
Push-Location -LiteralPath $PSScriptRoot

try {
@'
const fs = require("node:fs");
const { Client } = require("pg");

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    const migration = fs.readFileSync(process.env.AUDIT_MIGRATION_PATH, "utf8");
    await client.query(migration);

    const result = await client.query(`
      SELECT
        to_regclass('public.audit_events') AS audit_table,
        EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgrelid = to_regclass('public.audit_events')
            AND tgname = 'audit_events_append_only'
        ) AS update_delete_guard,
        EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgrelid = to_regclass('public.audit_events')
            AND tgname = 'audit_events_truncate_append_only'
        ) AS truncate_guard
    `);
    const verification = result.rows[0];
    if (
      verification.audit_table !== "audit_events" ||
      verification.update_delete_guard !== true ||
      verification.truncate_guard !== true
    ) {
      throw new Error("Audit table or append-only triggers failed verification");
    }

    await client.query("COMMIT");
    console.log("Audit migration applied and verified successfully.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
})().catch((error) => {
  console.error("Audit migration failed:", error.message);
  process.exitCode = 1;
});
'@ | node -

    if ($LASTEXITCODE -ne 0) {
        throw 'Migration process failed. Review the error above; no partial migration was committed.'
    }
}
finally {
    Pop-Location
    if ($null -eq $previousMigrationPath) {
        Remove-Item Env:AUDIT_MIGRATION_PATH -ErrorAction SilentlyContinue
    }
    else {
        $env:AUDIT_MIGRATION_PATH = $previousMigrationPath
    }
}
