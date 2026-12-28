# Fails unless the signature of an update file carries the version of the root
# Cargo.toml. An installed copy refuses an update whose signature does not.
# It only reads text: nothing is run, and the signature is not verified here.
param(
    # The folder with the signature file of the built installer.
    [Parameter(Mandatory = $true)]
    [string]$Folder
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
# The signed file name has the accent of the product name.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Stop-Check([string]$Message) {
    Write-Host $Message
    exit 1
}

$manifest = Join-Path $PSScriptRoot '../../Cargo.toml'
$version = $null
$inSection = $false
foreach ($line in Get-Content -LiteralPath $manifest -Encoding UTF8) {
    if ($line.StartsWith('[')) {
        $inSection = $line.Trim() -ceq '[workspace.package]'
    }
    elseif ($inSection -and $line -cmatch '^version\s*=\s*"([^"]+)"') {
        $version = $Matches[1]
    }
}
if ($null -eq $version) {
    Stop-Check 'no version in the root Cargo.toml'
}

$files = @(Get-ChildItem -LiteralPath $Folder -Filter '*.sig' -File)
if ($files.Count -ne 1) {
    Stop-Check "expected one signature file, found $($files.Count)"
}
$name = $files[0].Name

# The file is the base64 of the four lines of a minisign signature.
try {
    $encoded = [System.IO.File]::ReadAllText($files[0].FullName).Trim()
    $utf8 = [System.Text.UTF8Encoding]::new($false, $true)
    $lines = $utf8.GetString([System.Convert]::FromBase64String($encoded)).Split("`n")
}
catch {
    Stop-Check "$name cannot be read as a signature: it does not decode"
}
$prefix = 'trusted comment: '
if ($lines.Count -lt 4 -or -not $lines[2].StartsWith($prefix, [System.StringComparison]::Ordinal)) {
    Stop-Check "$name cannot be read as a signature: no trusted comment"
}
$comment = $lines[2].Substring($prefix.Length).TrimEnd("`r")
Write-Host "trusted comment: $comment"

# Fields apart by tabs: timestamp, file and, when it was signed with one, version.
$versions = @($comment.Split("`t") | Where-Object { $_ -clike 'version:*' })
if ($versions.Count -ne 1) {
    Stop-Check "$name holds no version, or more than one"
}
if ($versions[0] -cne "version:$version") {
    Stop-Check "$name holds another version than version:$version"
}
Write-Host "$name carries version:$version"
exit 0
