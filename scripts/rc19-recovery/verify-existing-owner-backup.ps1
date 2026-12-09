[CmdletBinding()]
param(
  [string]$ArchiveDir = (Join-Path $env:LOCALAPPDATA 'rc19-w4-encrypted-backups\egdjnpmoasarrttvhgds-117-fresh-20261203'),
  [string]$ReceiptPath = '',
  [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
# Standalone WSL launcher. Does not invoke the original backup pipeline.
# No Production credentials, network connection, dump, upload or archive rewrite.
$verifier = Join-Path $PSScriptRoot 'verify-existing-owner-backup.mjs'
$expectedVerifierHash = '152adb403399dfccbe6dae2ce7e9f889fc71164bef2972706e83e8e33f797ab6'
if (-not (Test-Path -LiteralPath $verifier -PathType Leaf)) { throw 'VERIFIER_FILE_MISSING' }
if ((Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedVerifierHash) { throw 'VERIFIER_SOURCE_HASH_MISMATCH' }
$expected = [ordered]@{
  '01-roles-extensions-pre.sql.gz.gpg' = 'c196a818dd7809fe583236c9f18ad235a42e8c4d49b518f6569d9a598d1e24a1'
  '02-full-database-117.sql.gz.gpg' = 'e88fceb635ce57c48ab8b1f48a3d612937b4257eb08750cc6d82306dd46591b0'
  '03-default-acl-and-event-triggers-post.sql.gz.gpg' = '0515e19757605af732d7039293ffe4259fe54a5d512a18c22d13838fd93da2a4'
  '04-supabase-storage-objects.tar.gz.gpg' = '704215e75c15a924c63210ed2126eea10ae0d1f0d25e28fc58f76ced8a490d23'
}
foreach ($name in $expected.Keys) {
  $file = Join-Path $ArchiveDir $name
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "ARCHIVE_MISSING: $name" }
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected[$name]) { throw "ARCHIVE_HASH_MISMATCH: $name" }
}
function Convert-ArchiveVerifierWslPath([string]$Value) {
  $full = [System.IO.Path]::GetFullPath($Value)
  if ($full -notmatch '^[A-Za-z]:\\') { throw 'WINDOWS_DRIVE_PATH_REQUIRED' }
  return '/mnt/' + $full.Substring(0, 1).ToLowerInvariant() + $full.Substring(2).Replace('\', '/')
}
if (-not $ReceiptPath) { $ReceiptPath = Join-Path $ArchiveDir 'archive-only-restore-verification.json' }
if (Test-Path -LiteralPath $ReceiptPath) { throw 'RECEIPT_ALREADY_EXISTS_PRESERVE_EXISTING_EVIDENCE' }
$verifierWsl = Convert-ArchiveVerifierWslPath $verifier
$archiveWsl = Convert-ArchiveVerifierWslPath $ArchiveDir
$receiptWsl = Convert-ArchiveVerifierWslPath $ReceiptPath
& wsl.exe -d Ubuntu-24.04 -- node --check $verifierWsl
if ($LASTEXITCODE -ne 0) { throw 'WSL_NODE_SOURCE_VALIDATION_FAILED' }
if ($CheckOnly) {
  [pscustomobject]@{status='SOURCE_AND_CIPHERTEXT_HASHES_PASS'; archive_count=4; restore_executed=$false; production_connected=$false} | ConvertTo-Json
  return
}
$priorPass = $env:BACKUP_ENC_PASSPHRASE
$priorWslEnv = $env:WSLENV
$secretPtr = [IntPtr]::Zero
try {
  $secret = Read-Host -AsSecureString 'Enter EXISTING archive encryption passphrase (masked; local RAM restore only)'
  if (-not $secret -or $secret.Length -lt 16) { throw 'EXISTING_PASSPHRASE_REQUIRED' }
  $secretPtr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  $env:BACKUP_ENC_PASSPHRASE = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPtr)
  $parts = @($priorWslEnv -split ':' | Where-Object { $_ -and (($_ -split '/')[0] -ne 'BACKUP_ENC_PASSPHRASE') })
  $env:WSLENV = (@($parts) + 'BACKUP_ENC_PASSPHRASE/u') -join ':'
  & wsl.exe -d Ubuntu-24.04 -- node $verifierWsl "--archive-dir=$archiveWsl" "--receipt-out=$receiptWsl"
  if ($LASTEXITCODE -ne 0) { throw 'ARCHIVE_VERIFICATION_FAILED_READ_SANITIZED_RECEIPT' }
  Write-Host 'Scoped archive restore completed. Full source parity and historical upgrade are separate gates.'
  Write-Host "Receipt: $ReceiptPath"
} finally {
  if ($secretPtr -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPtr) }
  if ($null -eq $priorPass) { Remove-Item Env:\BACKUP_ENC_PASSPHRASE -ErrorAction SilentlyContinue } else { $env:BACKUP_ENC_PASSPHRASE = $priorPass }
  if ($null -eq $priorWslEnv) { Remove-Item Env:\WSLENV -ErrorAction SilentlyContinue } else { $env:WSLENV = $priorWslEnv }
  $secret = $null
}
