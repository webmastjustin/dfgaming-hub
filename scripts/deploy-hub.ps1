# Publishes the DFGaming Hub setup page, unified catalog.json, latest.json,
# and any staged Manager installers/APKs to https://dfgaming.net/hub/ via SFTP/SCP.
#
# Credentials come from deploy.local.json (gitignored), or $env:DH_PASSWORD.
# Usage:
#   .\scripts\deploy-hub.ps1
#   .\scripts\deploy-hub.ps1 -PageOnly

param(
    [switch]$PageOnly,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$RepoRoot   = Split-Path -Parent $PSScriptRoot
$ConfigPath = Join-Path $RepoRoot 'deploy.local.json'
$HubWebDir  = Join-Path $RepoRoot 'web\hub'
$CatalogOut = Join-Path $RepoRoot 'registry\dist\catalog.json'

function Read-DeployConfig {
    $cfg = $null
    if (Test-Path -LiteralPath $ConfigPath) {
        $cfg = Get-Content -Raw -LiteralPath $ConfigPath | ConvertFrom-Json
    }
    if (-not $cfg) {
        $cfg = [pscustomobject]@{
            Host      = 'pdx1-shared-a1-26.dreamhost.com'
            Port      = 22
            Username  = 'dh_dfg_mods'
            Password  = ''
            RemoteDir = '/home/dh_dfg_mods/dfgaming.net/public/hub'
        }
    }
    if ($env:DH_PASSWORD) { $cfg.Password = $env:DH_PASSWORD }
    if (-not $cfg.Password) { throw "Set `$env:DH_PASSWORD or configure Password in deploy.local.json." }
    if (-not $cfg.Host) { throw 'deploy.local.json is missing Host.' }
    if (-not $cfg.Username) { throw 'deploy.local.json is missing Username.' }
    if (-not $cfg.RemoteDir) { throw 'deploy.local.json is missing RemoteDir.' }
    if (-not $cfg.Port) { $cfg.Port = 22 }
    return $cfg
}

function Invoke-WithAskPass {
    param(
        [Parameter(Mandatory)][scriptblock]$Command,
        [Parameter(Mandatory)][string]$Password
    )
    $csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $csc)) {
        throw "csc.exe was not found. Cannot answer the SSH password prompt."
    }
    $source = Join-Path $env:TEMP 'dfg-hub-askpass.cs'
    $ask    = Join-Path $env:TEMP 'dfg-hub-askpass.exe'
    $code = @"
using System;
class AskPass {
    static void Main() {
        string pw = Environment.GetEnvironmentVariable("DFG_ASKPASS_PW") ?? "";
        Console.Write(pw);
    }
}
"@
    [System.IO.File]::WriteAllText($source, $code, (New-Object System.Text.UTF8Encoding $false))
    & $csc /nologo /out:$ask $source | Out-Null
    if (-not (Test-Path -LiteralPath $ask)) { throw 'Could not build the SSH password helper.' }

    $previous = @{
        DISPLAY             = $env:DISPLAY
        SSH_ASKPASS         = $env:SSH_ASKPASS
        SSH_ASKPASS_REQUIRE = $env:SSH_ASKPASS_REQUIRE
        DFG_ASKPASS_PW      = $env:DFG_ASKPASS_PW
    }
    try {
        $env:DISPLAY             = 'localhost:0'
        $env:SSH_ASKPASS         = $ask
        $env:SSH_ASKPASS_REQUIRE = 'force'
        $env:DFG_ASKPASS_PW      = $Password
        & $Command
        if ($LASTEXITCODE -ne 0) { throw "Remote command failed ($LASTEXITCODE)" }
    }
    finally {
        $env:DISPLAY             = $previous.DISPLAY
        $env:SSH_ASKPASS         = $previous.SSH_ASKPASS
        $env:SSH_ASKPASS_REQUIRE = $previous.SSH_ASKPASS_REQUIRE
        $env:DFG_ASKPASS_PW      = $previous.DFG_ASKPASS_PW
        if (Test-Path -LiteralPath $ask) { Remove-Item -LiteralPath $ask -Force }
        if (Test-Path -LiteralPath $source) { Remove-Item -LiteralPath $source -Force }
    }
}

$cfg = Read-DeployConfig

if (-not $SkipBuild -and -not $PageOnly) {
    Write-Host "Rebuilding unified catalog.json..."
    Push-Location $RepoRoot
    try {
        npm run catalog:build
        if ($LASTEXITCODE -ne 0) { throw "catalog:build failed" }
    }
    finally {
        Pop-Location
    }
}

$remote = ([string]$cfg.RemoteDir).TrimEnd('/')
$target = '{0}@{1}' -f $cfg.Username, $cfg.Host
$sshOptions = @(
    '-o', 'PreferredAuthentications=keyboard-interactive,password',
    '-o', 'PubkeyAuthentication=no',
    '-o', 'NumberOfPasswordPrompts=1',
    '-o', 'StrictHostKeyChecking=accept-new'
)

Write-Host "Preparing remote directory $($cfg.Host):$remote"
Invoke-WithAskPass -Password $cfg.Password -Command {
    ssh @sshOptions -p ([int]$cfg.Port) $target "mkdir -p '$remote/assets' '$remote/downloads'"
}

# Upload web page + branding assets
$pageUploads = @(
    (Join-Path $HubWebDir 'index.html')
)
$htaccess = Join-Path $HubWebDir '.htaccess'
if (Test-Path -LiteralPath $htaccess) { $pageUploads += $htaccess }

Write-Host "Uploading setup portal to $remote/..."
Invoke-WithAskPass -Password $cfg.Password -Command {
    scp @sshOptions -P ([int]$cfg.Port) @pageUploads "${target}:$remote/"
}

$assetFiles = Get-ChildItem -LiteralPath (Join-Path $HubWebDir 'assets') -File -ErrorAction SilentlyContinue
if ($assetFiles) {
    $assetPaths = $assetFiles | ForEach-Object { $_.FullName }
    Invoke-WithAskPass -Password $cfg.Password -Command {
        scp @sshOptions -P ([int]$cfg.Port) @assetPaths "${target}:$remote/assets/"
    }
}

if (-not $PageOnly) {
    $feedUploads = @()
    if (Test-Path -LiteralPath $CatalogOut) { $feedUploads += $CatalogOut }
    $latestJson = Join-Path $RepoRoot 'registry\dist\latest.json'
    if (Test-Path -LiteralPath $latestJson) { $feedUploads += $latestJson }

    if ($feedUploads.Count -gt 0) {
        Write-Host "Uploading catalog feed(s)..."
        Invoke-WithAskPass -Password $cfg.Password -Command {
            scp @sshOptions -P ([int]$cfg.Port) @feedUploads "${target}:$remote/"
        }
    }

    $downloadDir = Join-Path $HubWebDir 'downloads'
    if (Test-Path -LiteralPath $downloadDir) {
        $dlFiles = Get-ChildItem -LiteralPath $downloadDir -File -ErrorAction SilentlyContinue
        if ($dlFiles) {
            Write-Host "Uploading $($dlFiles.Count) binary artifact(s) to $remote/downloads/..."
            $dlPaths = $dlFiles | ForEach-Object { $_.FullName }
            Invoke-WithAskPass -Password $cfg.Password -Command {
                scp @sshOptions -P ([int]$cfg.Port) @dlPaths "${target}:$remote/downloads/"
            }
        }
    }
}

Write-Host ''
Write-Host 'Published to DFGaming Hub!'
Write-Host 'Setup Page: https://dfgaming.net/hub/'
Write-Host 'Catalog:    https://dfgaming.net/hub/catalog.json'
