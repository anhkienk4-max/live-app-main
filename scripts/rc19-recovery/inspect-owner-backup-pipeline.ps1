[CmdletBinding()]
param(
 [string]$PipelinePath = 'C:\Users\KienNguyen\Downloads\KIEN ADA code\OPS LIVESTREAM PLATFORM\rc19-w4-final-integration\test_reports\rc19-w4-release-closure-0f66b14f\run-owner-prod-encrypted-full-backup.ps1'
)
$ErrorActionPreference = 'Stop'
# Read-only inspection. Never dot-source or invoke the original backup script.
if (-not (Test-Path -LiteralPath $PipelinePath -PathType Leaf)) {
 [pscustomobject]@{ schema='rc19-owner-backup-pipeline-preflight/v1'; status='BLOCKED'; reason='LOCAL_PIPELINE_NOT_ACCESSIBLE'; backup_executed=$false } | ConvertTo-Json
 exit 1
}
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($PipelinePath, [ref]$tokens, [ref]$parseErrors)
$parameterNames = @()
if ($null -ne $ast.ParamBlock) {
 $parameterNames = @($ast.ParamBlock.Parameters | ForEach-Object { $_.Name.VariablePath.UserPath })
}
$toolPaths = [ordered]@{}
foreach ($name in @('pg_dump', 'pg_dumpall', 'psql', 'gpg', 'gzip', 'tar', 'node')) {
 $command = Get-Command -Name $name -ErrorAction SilentlyContinue | Select-Object -First 1
 $toolPaths[$name] = if ($null -ne $command) { $command.Source } else { $null }
}
# Report only parser error IDs, never source lines/defaults/secret values.
$errorIds = @($parseErrors | ForEach-Object { $_.ErrorId })
[pscustomobject]@{
 schema='rc19-owner-backup-pipeline-preflight/v1'
 status=if ($errorIds.Count -eq 0) { 'SOURCE_METADATA_READABLE' } else { 'PIPELINE_PARSE_FAILED' }
 pipeline_sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $PipelinePath).Hash.ToLowerInvariant()
 parameter_names=$parameterNames
 parse_error_ids=$errorIds
 tool_paths=$toolPaths
 target_project_ref='egdjnpmoasarrttvhgds'
 destination_folder_id='168iIkmPqQOo3BHnWo7qUs6tBX9Zvo_gt'
 credentials_included=$false
 passphrase_accessed=$false
 backup_executed=$false
} | ConvertTo-Json -Depth 5
if ($errorIds.Count -gt 0) { exit 1 }
