# Orca setup hook: run from the new worktree, or pass -WorktreeRoot explicitly.
[CmdletBinding()]
param(
    [string]$WorktreeRoot = (Get-Location).Path,
    [string]$ConfigSource,
    [switch]$DryRun,
    [string]$MsvcRoot = 'D:\VisualStudio_Old\VC\Tools\MSVC\14.39.33519',
    [string]$WindowsSdkRoot = 'D:\Windows Kits\10',
    [version]$SdkVersion = '10.0.22621.0'
)

$ErrorActionPreference = 'Stop'
$targetRoot = (Resolve-Path -LiteralPath $WorktreeRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $targetRoot 'run-gear-desktop.bat') -PathType Leaf)) {
    throw 'Run this hook from an osrs_recommender worktree containing run-gear-desktop.bat.'
}

Push-Location -LiteralPath $targetRoot
try {
    # The common Git directory identifies the original checkout even in a child worktree.
    $commonGit = & git rev-parse --path-format=absolute --git-common-dir
    if ($LASTEXITCODE -ne 0) { throw 'Cannot locate the shared Git directory.' }
    if (-not $ConfigSource) {
        $ConfigSource = Join-Path (Split-Path -Parent $commonGit) 'config.gear-desktop.yaml'
    }
    $config = Join-Path $targetRoot 'config.gear-desktop.yaml'
    $python = Join-Path $targetRoot '.venv\Scripts\python.exe'
    $copyConfig = -not (Test-Path -LiteralPath $config -PathType Leaf)
    if ($copyConfig -and -not (Test-Path -LiteralPath $ConfigSource -PathType Leaf)) {
        throw 'Private desktop config is missing. Configure it in the original checkout or pass -ConfigSource.'
    }

    # Check prerequisites before creating files or installing dependencies.
    Get-Command py.exe, node.exe, npm.cmd -ErrorAction Stop | Out-Null
    & py.exe -3.12 -c 'import sys; assert sys.version_info >= (3, 12)'
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.12 with the Windows Python launcher.' }
    & node.exe -e 'if (Number(process.versions.node.split(/[.]/)[0]) < 22) process.exit(1)'
    if ($LASTEXITCODE -ne 0) { throw 'Install Node.js 22 or newer.' }

    Write-Host "[gear-setup] Worktree: $targetRoot"
    # This desktop has an unregistered x64 toolset that vswhere cannot find.
    # Keep normal setuptools discovery on other hosts and in developer shells.
    $explicit = $PSBoundParameters.ContainsKey('MsvcRoot') -or
        $PSBoundParameters.ContainsKey('WindowsSdkRoot') -or $PSBoundParameters.ContainsKey('SdkVersion')
    $useLocal = $explicit -or (-not $env:DISTUTILS_USE_SDK -and
        (Test-Path -LiteralPath $MsvcRoot -PathType Container))
    if ($useLocal) {
        $vcBin = Join-Path $MsvcRoot 'bin\Hostx64\x64'
        $sdkBin = Join-Path $WindowsSdkRoot "bin\$SdkVersion\x64"
        $headers = Join-Path $WindowsSdkRoot "Include\$SdkVersion"
        $libs = Join-Path $WindowsSdkRoot "Lib\$SdkVersion"
        foreach ($file in @(
            "$vcBin\cl.exe", "$vcBin\link.exe", "$MsvcRoot\include\vector",
            "$MsvcRoot\lib\x64\libcpmt.lib", "$sdkBin\rc.exe", "$headers\ucrt\stdio.h",
            "$headers\um\Windows.h", "$libs\ucrt\x64\ucrt.lib", "$libs\um\x64\kernel32.lib"
        )) {
            if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
                if ($explicit) {
                    throw "Missing native build prerequisite: $file. Check -MsvcRoot, -WindowsSdkRoot and -SdkVersion."
                }
                Write-Warning "Skipping incomplete local toolset. Missing: $file"
                $useLocal = $false
                break
            }
        }
    }
    if ($useLocal) {
        Write-Host "[gear-setup] MSVC: $MsvcRoot; Windows SDK: $WindowsSdkRoot ($SdkVersion)"
    } else {
        Write-Host '[gear-setup] Using the standard setuptools compiler environment.'
    }
    if ($DryRun) {
        Write-Host '[gear-setup] Would create/reuse a local .venv and install this checkout with dev/native-build dependencies and build native release binaries.'
        if ($copyConfig) {
            Write-Host '[gear-setup] Would copy the private desktop config from the original checkout or -ConfigSource.'
        } else {
            Write-Host '[gear-setup] Existing desktop config would be preserved.'
        }
        Write-Host '[gear-setup] Would validate local settings. No files changed.'
        return
    }

    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        & py.exe -3.12 -m venv (Join-Path $targetRoot '.venv')
        if ($LASTEXITCODE -ne 0) { throw 'Creating the worktree virtual environment failed.' }
    }
    & $python -c 'import sys; assert sys.version_info >= (3, 12)'
    if ($LASTEXITCODE -ne 0) { throw 'The existing worktree .venv needs Python 3.12 or newer.' }
    & $python -m pip install -e '.[dev,native-build]'
    if ($LASTEXITCODE -ne 0) { throw 'Installing worktree Python dependencies failed.' }
    $original = $env:PATH, $env:INCLUDE, $env:LIB, $env:DISTUTILS_USE_SDK
    try {
        if ($useLocal) {
            $env:PATH = "$vcBin;$sdkBin;$env:PATH"
            $env:INCLUDE = "$MsvcRoot\include;$headers\ucrt;$headers\shared;$headers\um;$headers\winrt"
            $env:LIB = "$MsvcRoot\lib\x64;$libs\ucrt\x64;$libs\um\x64"
            $env:DISTUTILS_USE_SDK = '1'
        }
        & $python -m tools.build_gear_native
        if ($LASTEXITCODE -ne 0) { throw 'Native build failed. Check MSVC C++ Build Tools and the Windows SDK.' }
    } finally {
        $env:PATH, $env:INCLUDE, $env:LIB, $env:DISTUTILS_USE_SDK = $original
    }
    & $python -c 'from tracker.gear.native.readiness import require_native; require_native()'
    if ($LASTEXITCODE -ne 0) { throw 'Native release readiness validation failed.' }
    if ($copyConfig) {
        # No -Force: reruns must never overwrite a worktree's private settings.
        [System.IO.File]::Copy((Resolve-Path -LiteralPath $ConfigSource).Path, $config, $false)
    }

    $previousConfig = $env:TRACKER_CONFIG_FILE
    try {
        $env:TRACKER_CONFIG_FILE = $config
        # YAML parser errors can contain source excerpts, so keep all validation output private.
        & $python -c 'from tracker.gear_desktop import load_desktop_settings; load_desktop_settings()' *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Desktop configuration validation failed; check private settings.' }
    } finally {
        $env:TRACKER_CONFIG_FILE = $previousConfig
    }
    Write-Host '[gear-setup] Ready: run .\run-gear-desktop.bat in this worktree.'
    Write-Host '[gear-setup] The launcher builds React and downloads missing icons. Pi/Tailscale must be available.'
    Write-Host '[gear-setup] Stop other Gear instances on the same address/port, or change this worktree config port.'
} finally {
    Pop-Location
}
