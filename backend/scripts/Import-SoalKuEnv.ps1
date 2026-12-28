# Run explicitly in the application shell; Maven tests never import .env.
param([string]$Path = (Join-Path $PSScriptRoot '../.env'))
$ErrorActionPreference = 'Stop'
$allowed = @('DB_URL','DB_USERNAME','DB_PASSWORD','JWT_SECRET','JWT_ISSUER','JWT_TTL',
    'MATERIAL_STORAGE_ROOT','MATERIAL_STORAGE_PROVIDER','SUPABASE_STORAGE_URL','SUPABASE_STORAGE_BUCKET','SUPABASE_STORAGE_KEY','MATERIAL_STORAGE_MAX_OWNER_BYTES','MATERIAL_STORAGE_CLEANUP_DELAY_MS','GEMINI_API_KEY','GEMINI_MODEL','GEMINI_TIMEOUT','GEMINI_QUESTIONS_PER_SECTION','LATIHAN_SECONDS_PER_QUESTION')
foreach ($line in (Get-Content -LiteralPath $Path)) {
    if ([string]::IsNullOrWhiteSpace($line) -or $line.TrimStart().StartsWith('#')) { continue }
    $pair = $line -split '=', 2
    $key = $pair[0].Trim()
    if ($pair.Length -ne 2 -or $key -notin $allowed) {
        throw 'Invalid configuration entry; use only keys from .env.example.'
    }
    $val = $pair[1].Trim()
    if ($val.Length -ge 2 -and (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'")))) {
        $val = $val.Substring(1, $val.Length - 2)
    }
    [Environment]::SetEnvironmentVariable($key, $val, 'Process')
}
Write-Host 'SoalKu local configuration loaded into this shell; values hidden.'
