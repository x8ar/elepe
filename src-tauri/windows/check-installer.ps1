# Installs and uninstalls Elepe and deletes the released app's login.
# Every release build shares that login, so this runs on a CI runner only.
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted') {
    Write-Host 'Refusing to run: this check is only for a throwaway CI runner.'
    exit 3
}
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
# Native tools are judged here, by $LASTEXITCODE.
$PSNativeCommandUseErrorActionPreference = $false
# The product name has an accent: read and print what tools say as UTF-8.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$releaseLogin = 'spotify-refresh-token.elepe'
$developmentLogin = 'spotify-refresh-token.elepe-dev'
# No step may wait for an answer: a box nobody can close fails the check.
$processLimitMs = 5 * 60 * 1000
$uninstallLimitSeconds = 60

function Write-Step([string]$Text) {
    Write-Host "== $Text"
}

function Assert-That([bool]$Condition, [string]$Message) {
    if (-not $Condition) {
        throw $Message
    }
}

function Read-Text([string]$Path) {
    Get-Content -LiteralPath $Path -Raw -Encoding utf8
}

# Runs a program to its end and gives its exit code.
function Invoke-Program([string]$Path, [string[]]$Arguments) {
    Write-Host "run: $Path $Arguments"
    $info = [System.Diagnostics.ProcessStartInfo]::new($Path)
    foreach ($argument in $Arguments) {
        $info.ArgumentList.Add($argument)
    }
    $info.UseShellExecute = $false
    $process = [System.Diagnostics.Process]::Start($info)
    if (-not $process.WaitForExit($processLimitMs)) {
        $process.Kill($true)
        throw "$Path did not end in time"
    }
    return $process.ExitCode
}

# The match runs to the end of the line, so that the release entry is not found
# in the development one, whose name only goes on.
function Test-Login([string]$Name) {
    $list = & cmdkey /list
    Assert-That ($LASTEXITCODE -eq 0) "cmdkey /list failed with $LASTEXITCODE"
    $pattern = [regex]::Escape($Name) + '\s*$'
    return @(@($list) -match $pattern).Count -gt 0
}

function Set-DummyLogin([string]$Name) {
    & cmdkey "/generic:$Name" '/user:spotify-refresh-token' '/pass:dummy' | Out-Host
    Assert-That ($LASTEXITCODE -eq 0) "cmdkey could not add $Name ($LASTEXITCODE)"
    Assert-That (Test-Login $Name) "$Name was added and is not listed"
}

function Remove-DummyLogin([string]$Name) {
    if (-not (Test-Login $Name)) {
        return
    }
    & cmdkey "/delete:$Name" | Out-Host
    Assert-That ($LASTEXITCODE -eq 0) "cmdkey could not remove $Name ($LASTEXITCODE)"
    Assert-That (-not (Test-Login $Name)) "$Name was removed and is still listed"
}

Write-Step 'Names and version'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$config = Read-Text (Join-Path $repo 'src-tauri/tauri.conf.json') | ConvertFrom-Json
$productName = $config.productName
$identifier = $config.identifier
$metadata = & cargo metadata --no-deps --locked --format-version 1 --manifest-path (Join-Path $repo 'Cargo.toml')
Assert-That ($LASTEXITCODE -eq 0) "cargo metadata failed with $LASTEXITCODE"
$packages = @(($metadata | ConvertFrom-Json).packages | Where-Object { $_.name -ceq 'elepe' })
Assert-That ($packages.Count -eq 1) 'cargo metadata has no package elepe'
$version = $packages[0].version
Write-Host "product: $productName, identifier: $identifier, version: $version"

$installDir = Join-Path $env:LOCALAPPDATA $productName
$dataDir = Join-Path $env:LOCALAPPDATA $identifier
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$productName"

# The second lock: a machine with any of these is somebody's, not a new runner.
foreach ($path in $installDir, $dataDir) {
    Assert-That (-not (Test-Path -LiteralPath $path)) "$path already exists: stopping"
}
Assert-That (-not (Test-Login $releaseLogin)) "$releaseLogin already exists: stopping"

Write-Step 'Exactly one installer'
$bundle = Join-Path $repo 'target/release/bundle/nsis'
$installers = @(Get-ChildItem -LiteralPath $bundle -Filter '*.exe' -File)
$found = ($installers | ForEach-Object { $_.Name }) -join ', '
Assert-That ($installers.Count -eq 1) "expected one installer in $bundle, found: $found"
$expected = "$($productName)_$($version)_x64-setup.exe"
Assert-That ($installers[0].Name -ceq $expected) "expected $expected, found $found"
$installer = $installers[0].FullName
Write-Host "installer: $found"

Write-Step 'The generated installer script'
$generated = Join-Path $repo 'target/release/nsis/x64'
$nsi = Read-Text (Join-Path $generated 'installer.nsi')
$utils = Read-Text (Join-Path $generated 'utils.nsh')

# Gives the place of a pattern that must be there exactly once.
function Find-Once([string]$Text, [string]$Pattern) {
    $matched = [regex]::Matches($Text, $Pattern)
    Assert-That ($matched.Count -eq 1) "expected once, found $($matched.Count): $Pattern"
    return $matched[0].Index
}

$null = Find-Once $nsi '(?m)^[ \t]*!include "[^"\r\n]*[\\/]windows[\\/]hooks\.nsh"[ \t\r]*$'
Assert-That (-not $nsi.Contains('ELEPE_SILENT_ANSWER')) 'the installer script sets ELEPE_SILENT_ANSWER'

$sections = [regex]::Matches($nsi, '(?ms)^Section Uninstall\r?$.*?^SectionEnd\r?$')
Assert-That ($sections.Count -eq 1) 'no single uninstall section'
$section = $sections[0].Value

# The box is read on the uninstaller's page, before the section runs.
$readBox = Find-Once $nsi 'SendMessage \$DeleteAppDataCheckbox \$\{BM_GETCHECK\} 0 0 \$DeleteAppDataCheckboxState'
Assert-That ($readBox -lt $sections[0].Index) 'the box is read too late'

$null = Find-Once $nsi '!insertmacro NSIS_HOOK_PREUNINSTALL\b'
$null = Find-Once $nsi '!insertmacro NSIS_HOOK_POSTUNINSTALL\b'

$order = @(
    '!insertmacro NSIS_HOOK_PREUNINSTALL\b'
    '!insertmacro CheckIfAppIsRunning\b'
    # No third condition: the login's hook has these two only.
    '\$\{If\} \$DeleteAppDataCheckboxState = 1\s+\$\{AndIf\} \$UpdateMode <> 1(?!\s*\$\{(?:And|Or)[A-Za-z]*\})'
    'RmDir /r "\$LOCALAPPDATA\\\$\{BUNDLEID\}"'
    '!insertmacro NSIS_HOOK_POSTUNINSTALL\b'
)
$previous = -1
foreach ($pattern in $order) {
    $place = Find-Once $section $pattern
    Assert-That ($place -gt $previous) "out of order in the uninstall section: $pattern"
    $previous = $place
}

# Our English.nsh replaces the tool's one, so its names must be the ones used.
$used = @([regex]::Matches("$nsi`n$utils", '\$\(([A-Za-z0-9_]+)\)') |
        ForEach-Object { $_.Groups[1].Value } |
        Sort-Object -Unique -CaseSensitive)
$texts = Read-Text (Join-Path $PSScriptRoot 'English.nsh')
$ours = @([regex]::Matches($texts, '(?m)^LangString ([A-Za-z0-9_]+) ') |
        ForEach-Object { $_.Groups[1].Value } |
        Sort-Object -Unique -CaseSensitive)
$differences = @(Compare-Object -ReferenceObject $used -DifferenceObject $ours -CaseSensitive |
        ForEach-Object { "$($_.InputObject) $($_.SideIndicator)" })
Assert-That ($differences.Count -eq 0) "installer text names differ (<= only used, => only ours): $($differences -join ', ')"
# The tool adds a byte order mark to its copy, which reading as UTF-8 removes.
$shipped = Read-Text (Join-Path $generated 'English.nsh')
Assert-That ($shipped.Trim() -ceq $texts.Trim()) 'the installer does not use our English.nsh'
Write-Host "order and $($used.Count) text names as expected"

Write-Step 'Plant a marker and two made-up logins'
$marker = Join-Path $dataDir 'marker.txt'
$null = New-Item -ItemType Directory -Force -Path $dataDir
Set-Content -LiteralPath $marker -Value 'keep'
Set-DummyLogin $releaseLogin
Set-DummyLogin $developmentLogin

function Assert-Kept([string]$After) {
    Assert-That (Test-Path -LiteralPath $marker) "the marker is gone after $After"
    Assert-That (Test-Login $releaseLogin) "the login $releaseLogin is gone after $After"
    Assert-That (Test-Login $developmentLogin) "the login $developmentLogin is gone after $After"
}

function Assert-Installed([string]$After) {
    # An uninstall takes the whole folder, so the two texts go with it.
    foreach ($name in 'elepe.exe', 'uninstall.exe', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt') {
        $file = Join-Path $installDir $name
        Assert-That (Test-Path -LiteralPath $file) "$file is missing after $After"
    }
    $installed = (Get-FileHash -LiteralPath (Join-Path $installDir 'LICENSE.txt')).Hash
    $ours = (Get-FileHash -LiteralPath (Join-Path $repo 'LICENSE')).Hash
    Assert-That ($installed -ceq $ours) "LICENSE.txt is not our LICENSE after $After"
    Assert-That (Test-Path -LiteralPath $uninstallKey) "$uninstallKey is missing after $After"
    Assert-Kept $After
}

# An NSIS uninstaller copies itself to a ~nsu folder in the temporary folder and
# the first process ends at once, so its end and exit code say nothing.
function Test-Uninstalling {
    if ((Test-Path -LiteralPath $installDir) -or (Test-Path -LiteralPath $uninstallKey)) {
        return $true
    }
    # The copy still works on the data and the login after the program is gone.
    return @(Get-Process | Where-Object { $_.Path -like '*\~nsu*.tmp\*' }).Count -gt 0
}

function Wait-Uninstalled([string]$After) {
    $deadline = (Get-Date).AddSeconds($uninstallLimitSeconds)
    while (Test-Uninstalling) {
        Assert-That ((Get-Date) -lt $deadline) "$After did not end in $uninstallLimitSeconds s"
        Start-Sleep -Milliseconds 500
    }
}

foreach ($mode in '/S', '/P') {
    foreach ($step in "install $mode", "install $mode over it") {
        Write-Step $step
        $code = Invoke-Program $installer @($mode)
        Assert-That ($code -eq 0) "$step ended with $code"
        Assert-Installed $step
    }
    $step = "uninstall $mode"
    Write-Step $step
    $null = Invoke-Program (Join-Path $installDir 'uninstall.exe') @($mode)
    Wait-Uninstalled $step
    Assert-Kept $step
}

Write-Step 'The deletion step'
$makensis = Join-Path $env:LOCALAPPDATA 'tauri\NSIS\makensis.exe'
Assert-That (Test-Path -LiteralPath $makensis) "makensis not found at $makensis"
Write-Host "makensis: $makensis"

# Built twice: with the shipped answer, No, and with Yes.
$programs = @{}
foreach ($answer in 'Yes', 'No') {
    $folder = Join-Path $env:RUNNER_TEMP "elepe-hook-check/$answer"
    $null = New-Item -ItemType Directory -Force -Path $folder
    $programs[$answer] = Join-Path $folder 'hooks-test.exe'
    $options = @('-V2', '-WX', "-DOUT=$($programs[$answer])")
    if ($answer -eq 'Yes') {
        $options += '-DELEPE_SILENT_ANSWER=IDYES'
    }
    & $makensis @options (Join-Path $PSScriptRoot 'hooks-test.nsi') | Out-Host
    Assert-That ($LASTEXITCODE -eq 0) "makensis failed with $LASTEXITCODE for the answer $answer"
}

$untouched = '^state=0 deleted= error=$'
$cases = @(
    @{ Answer = 'Yes'; Flags = @('/TICKED'); Planted = $true; Left = $false; Result = '^state=1 deleted=1 error=\d+$' }
    @{ Answer = 'Yes'; Flags = @('/TICKED', '/UPDATE'); Planted = $true; Left = $true; Result = '^state=1 deleted= error=$' }
    @{ Answer = 'Yes'; Flags = @(); Planted = $true; Left = $true; Result = $untouched }
    @{ Answer = 'Yes'; Flags = @('/UPDATE'); Planted = $true; Left = $true; Result = $untouched }
    @{ Answer = 'Yes'; Flags = @('/TICKED'); Planted = $false; Left = $false; Result = '^state=1 deleted=0 error=1168$' }
    @{ Answer = 'No'; Flags = @('/TICKED'); Planted = $true; Left = $true; Result = $untouched }
    # State 1 proves that the question was not asked: the answer would be No.
    @{ Answer = 'No'; Flags = @('/TICKED', '/UPDATE'); Planted = $true; Left = $true; Result = '^state=1 deleted= error=$' }
)

foreach ($case in $cases) {
    $label = "answer $($case.Answer), flags [$($case.Flags -join ' ')], login planted $($case.Planted)"
    Set-DummyLogin $developmentLogin
    if ($case.Planted) {
        Set-DummyLogin $releaseLogin
    }
    else {
        Remove-DummyLogin $releaseLogin
    }
    $program = $programs[$case.Answer]
    $resultFile = Join-Path (Split-Path -Parent $program) 'result.txt'
    if (Test-Path -LiteralPath $resultFile) {
        Remove-Item -LiteralPath $resultFile
    }

    $code = Invoke-Program $program $case.Flags
    Assert-That ($code -eq 0) "$label ended with $code"
    $result = Read-Text $resultFile
    $left = Test-Login $releaseLogin
    Write-Host "case: $label -> $result, login left $left"

    Assert-That ($result -cmatch $case.Result) "$label gave '$result', expected $($case.Result)"
    Assert-That ($left -eq $case.Left) "$label left the login: $left, expected $($case.Left)"
    Assert-That (Test-Login $developmentLogin) "$label removed the development login"
}

Write-Step 'All checks passed'
# Or the step would end with the exit code of the last tool that ran.
exit 0
