# Use the existing packaged UI Automation helpers on the disposable hosted desktop.
# No debugger, test build, native app commands or shared user profile are required.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Installed clipboard journeys require the isolated hosted Windows runner.'
}
# The shared click helper records observations in the caller's script scope.
$script:documentActionObservation = @{}
$results = [ordered]@{
    source_commit = $manifestSourceCommit
    manifest_sha256 = $manifestDigest
    executable_sha256 = (Get-FileHash -LiteralPath $application).Hash
    os = (Get-CimInstance Win32_OperatingSystem).Caption
    architecture = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
    checks = @()
}
$encoding = [Text.UTF8Encoding]::new($false)
function Get-MarkdownDigest([string] $Content) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($encoding.GetBytes($Content)))
}
function Send-MarkdownKeys([string] $Keys) {
    Wait-ApplicationForeground $sessionProcess
    [Windows.Forms.SendKeys]::SendWait($Keys)
}
function Select-MarkdownButton([string] $Name) {
    $button = Wait-NamedButton $sessionProcess $Name
    Click-AutomationElement $sessionProcess $button $Name
}
function Wait-MarkdownSource {
    Wait-NamedElement $sessionProcess 'fixture.md text editor' 20 | Out-Null
    Wait-NamedButton $sessionProcess 'Read rendered document' | Out-Null
}
# A completed clipboard or file write can precede the menu's focus handoff.
# Wait for the actual keyboard owner before sending the next shortcut.
function Wait-MarkdownToolsReturn {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $window = Get-WindowRoot $sessionProcess
        if ($window -and !(Find-DocumentToolsMenu $window)) {
            $trigger = Wait-NamedButton $sessionProcess 'Document tools'
            if ($trigger.Current.IsEnabled -and !$trigger.Current.IsOffscreen -and $trigger.Current.HasKeyboardFocus) {
                Wait-ApplicationForeground $sessionProcess
                return
            }
        }
        Start-Sleep -Milliseconds 100
    } while ($timer.Elapsed.TotalSeconds -lt 10)
    throw 'Document tools did not regain keyboard focus.'
}
function Assert-MarkdownBytes([string] $Content) {
    Wait-FileText $fixture $Content 20
    $digest = (Get-FileHash -LiteralPath $fixture).Hash
    if ($digest -cne (Get-MarkdownDigest $Content)) { throw 'Unexpected saved bytes.' }
    $row.saved_sha256 = $digest
}
function Assert-MarkdownPreview([string] $Content) {
    Wait-NamedElement $sessionProcess 'Heading' 20 | Out-Null
    # Copy in a rendered document with no selected text exports the search
    # index. Its entries fold whitespace and are separated by one LF.
    $expected = (($Content.Substring(2) -split "`n`n" | ForEach-Object { ($_ -replace '\s+', ' ').Trim() }) -join "`n")
    [Windows.Forms.Clipboard]::SetText('awaiting preview copy')
    Invoke-DocumentCommand $sessionProcess 'Copy' 'Ctrl+C'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        $actual = [Windows.Forms.Clipboard]::GetText().Replace("`r`n", "`n")
        if ($actual -cne 'awaiting preview copy' -and $actual.Length -gt 0) { break }
        Start-Sleep -Milliseconds 100
    } while ($timer.Elapsed.TotalSeconds -lt 10)
    $row.preview_characters = $actual.Length
    $row.preview_sha256 = Get-MarkdownDigest $actual
    if ($actual -cne $expected) { throw 'Rendered text differs from the expected document.' }
}
function Invoke-MarkdownLaunch([scriptblock] $Exercise, [switch] $Probe) {
    $state = [IO.Directory]::CreateTempSubdirectory('glitchpad-view-').FullName
    $environment = @{ APPDATA = $state; LOCALAPPDATA = $state; GLITCHPAD_LIFECYCLE_PROBE_DIR = $null }
    if ($Probe) {
        $environment.GLITCHPAD_LIFECYCLE_PROBE_DIR = $state
        [IO.File]::WriteAllText((Join-Path $state 'enabled.marker'), "enabled`n", $encoding)
        [IO.File]::WriteAllText((Join-Path $state 'markdown-failure-request.marker'), "requested`n", $encoding)
    }
    $sessionProcess = Start-Process -FilePath $application -ArgumentList ('"{0}"' -f $fixture) -PassThru -WindowStyle Normal -Environment $environment
    try {
        Wait-NamedButton $sessionProcess 'Document tools' 30 | Out-Null
        Wait-ApplicationForeground $sessionProcess
        $webview = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($sessionProcess.Id) AND Name = 'msedgewebview2.exe'" | Select-Object -First 1
        $row.webview2 = [Diagnostics.FileVersionInfo]::GetVersionInfo($webview.ExecutablePath).FileVersion
        & $Exercise
        if ($Probe -and !(Test-Path -LiteralPath (Join-Path $state 'markdown-failure-consumed.marker'))) { throw 'Failure probe did not run.' }
    } finally {
        if (!$sessionProcess.HasExited) {
            Stop-Process -Id $sessionProcess.Id -Force
            if (!$sessionProcess.WaitForExit(5000)) { throw 'Application did not exit.' }
        }
        Remove-MarkdownDirectory $state
    }
}
function Remove-MarkdownDirectory([string] $Directory) {
    $actual = [IO.Path]::GetFullPath($Directory)
    if ([IO.Directory]::GetParent($actual).FullName -ne [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -or
        ![IO.Path]::GetFileName($actual).StartsWith('glitchpad-view-')) { throw 'Unexpected fixture directory.' }
    Remove-Item -LiteralPath $actual -Recurse -Force -ErrorAction SilentlyContinue
}
function Test-MarkdownCase([string] $Name, [string] $Content, [scriptblock] $Exercise, [switch] $ReadOnlyFile) {
    $row = [ordered]@{ name = $Name; passed = $false; step = 'launch' }
    $results.checks += $row
    $directory = [IO.Directory]::CreateTempSubdirectory('glitchpad-view-').FullName
    $fixture = Join-Path $directory 'fixture.md'
    try {
        [IO.File]::WriteAllText($fixture, $Content, $encoding)
        if ($ReadOnlyFile) { [IO.File]::SetAttributes($fixture, [IO.FileAttributes]::ReadOnly) }
        & $Exercise
        $row.passed = $true
    } catch {
        $row.error = $_.Exception.Message
        $row.trace = $_.ScriptStackTrace
        Write-Warning "$Name failed at $($row.step) - $($row.error)"
    } finally {
        Remove-MarkdownDirectory $directory
        $results | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath "$Receipt.markdown.json" -Encoding utf8NoBOM
    }
}

$seed = "# Heading`n`nExample."
foreach ($width in @(8,64)) {
    Test-MarkdownCase "325 324 paste $width" $seed {
        $payload = (('A' * ($width - 1)) + "`n") * [int](2MB / $width)
        $prior = if ($width -eq 64) { 'z' } else { '' }
        $expected = $seed + $prior + $payload
        Invoke-MarkdownLaunch {
            $row.step = 'pointer Edit'
            Wait-NamedElement $sessionProcess 'Heading' | Out-Null
            Select-MarkdownButton 'Edit document source'
            Wait-MarkdownSource
            $row.step = 'paste'
            Send-MarkdownKeys '^{END}'
            if ($prior) { Send-MarkdownKeys $prior }
            [Windows.Forms.Clipboard]::SetText($payload)
            if ([Windows.Forms.Clipboard]::GetText() -cne $payload) { throw 'Clipboard mismatch.' }
            Send-MarkdownKeys '^v'
            Wait-WindowText $sessionProcess 'AAAAAAA' 20
            $row.paste_bytes = $payload.Length
            $row.initially_dirty = [bool]$prior
            $row.step = 'Ctrl+E preview'
            Send-MarkdownKeys '^e'
            Assert-MarkdownPreview $expected
            $row.step = 'await Copy dismissal'
            Wait-MarkdownToolsReturn
            $row.step = 'Ctrl+E back to source'
            Send-MarkdownKeys '^e'
            Wait-MarkdownSource
            $row.step = 'dirty close'
            Send-MarkdownKeys '^w'
            Select-MarkdownButton 'Cancel'
            Wait-MarkdownSource
            if ((Get-FileHash -LiteralPath $fixture).Hash -cne (Get-MarkdownDigest $seed)) { throw 'Cancel changed the file.' }
            $row.close = 'prompt_cancelled_original_unchanged'
            $row.step = 'save'
            Invoke-DocumentCommand $sessionProcess 'Save' 'Ctrl+S'
            Assert-MarkdownBytes $expected
            $row.step = 'clean close'
            Wait-MarkdownToolsReturn
            Send-MarkdownKeys '^w'
            Wait-WindowText $sessionProcess 'No document is open'
            $row.clean_close = 'closed'
        }
        $row.step = 'reopen'
        Invoke-MarkdownLaunch {
            Assert-MarkdownBytes $expected
            Assert-MarkdownPreview $expected
            $row.reopened = $true
        }
    }
}

function Find-MarkdownResult([string] $Term) {
    Invoke-DocumentCommand $sessionProcess 'Search' 'Ctrl+F'
    Wait-NamedButton $sessionProcess 'Close search' | Out-Null
    Send-MarkdownKeys $Term
    Wait-WindowText $sessionProcess '1 of 1'
    Select-MarkdownButton 'Close search'
    Wait-NamedButton $sessionProcess 'Edit document source' | Out-Null
}

Test-MarkdownCase '327 retain caret' "# Heading`n`nFind the needle here.`n`nLast line" {
    $expected = $Content + 'z'
    Invoke-MarkdownLaunch {
        $row.step = 'search and edit'
        Wait-NamedElement $sessionProcess 'Heading' | Out-Null
        Find-MarkdownResult 'needle'
        Select-MarkdownButton 'Edit document source'
        Wait-MarkdownSource
        Send-MarkdownKeys '^{END}'
        Send-MarkdownKeys '^e'
        Wait-NamedElement $sessionProcess 'Heading' | Out-Null
        Send-MarkdownKeys '^e'
        Wait-MarkdownSource
        $row.step = 'type at retained caret'
        Send-MarkdownKeys 'z'
        Invoke-DocumentCommand $sessionProcess 'Save' 'Ctrl+S'
        Assert-MarkdownBytes $expected
    }
    $row.step = 'reopen'
    Invoke-MarkdownLaunch {
        Wait-NamedElement $sessionProcess 'Last linez' | Out-Null
        Assert-MarkdownBytes $expected
        $row.reopened = $true
    }
}

$diagram = "~~~mermaid`nflowchart TB`n  UniqueLabel --> Target`n~~~"
$other = "~~~mermaid`nflowchart TB`n  Three --> Four`n~~~"
Test-MarkdownCase '323 329 local diagrams' ("# Heading`n`n" + ("Before.`n`n" * 80) + $diagram + "`n`n" + $other) {
    Invoke-MarkdownLaunch {
        $row.step = 'search offscreen figure'
        Wait-NamedElement $sessionProcess 'Heading' | Out-Null
        Find-MarkdownResult 'uniquelabel'
        $row.step = 'inspect first figure'
        Select-MarkdownButton 'View source for diagram 1'
        Wait-NamedButton $sessionProcess 'Return to diagram 1' | Out-Null
        Wait-NamedButton $sessionProcess 'View source for diagram 2' | Out-Null
        Wait-WindowText $sessionProcess 'UniqueLabel --> Target'
        $row.step = 'keyboard return'
        Send-MarkdownKeys '{ENTER}'
        Wait-NamedButton $sessionProcess 'View source for diagram 1' | Out-Null
        Wait-NamedElement $sessionProcess 'Heading' | Out-Null
        Assert-MarkdownBytes $Content
    }
}

foreach ($transient in @($true, $false)) {
    $sample = if ($transient) { $seed } else { ('> ' * 300) + 'bounded' }
    Test-MarkdownCase "326 retry transient=$transient" $sample {
        Invoke-MarkdownLaunch -Probe:$transient -Exercise {
            $row.step = 'recover source'
            Select-MarkdownButton 'View source'
            Wait-MarkdownSource
            $row.step = 'Tools Read'
            Invoke-DocumentCommand $sessionProcess 'Read' 'Ctrl+E'
            if ($transient) {
                Wait-NamedElement $sessionProcess 'Heading' | Out-Null
                $row.preview = 'recovered'
            } else {
                Wait-WindowText $sessionProcess 'The rendered structure exceeds the safe preview limit.'
                Wait-NamedButton $sessionProcess 'View source' | Out-Null
                if (Find-NamedElement (Get-WindowRoot $sessionProcess) 'Completed Read.') { throw 'False Read success.' }
                $row.preview = 'limit_reported'
            }
        }
    }
}

foreach ($mib in @(0,17,33)) {
    $width = if ($mib -eq 33) { 64 } else { 1024 }
    $sample = if ($mib) { (('A' * ($width - 1)) + "`n") * [int](($mib * 1MB) / $width) } else { $seed }
    Test-MarkdownCase -Name "328 commands $mib MiB" -Content $sample -ReadOnlyFile:($mib -gt 0) -Exercise {
        Invoke-MarkdownLaunch {
            $row.step = 'wait for supported view'
            if ($mib) { Wait-WindowText $sessionProcess 'Live preview is unavailable above 16 MiB.' 30 }
            else { Wait-NamedElement $sessionProcess 'Heading' | Out-Null }
            $row.step = 'inspect available commands'
            Invoke-NamedButton $sessionProcess 'Document tools'
            $clock = [Diagnostics.Stopwatch]::StartNew()
            do {
                $menu = Find-DocumentToolsMenu (Get-WindowRoot $sessionProcess)
                if ($menu -and !$menu.Current.IsOffscreen) { break }
                Start-Sleep -Milliseconds 100
            } while ($clock.Elapsed.TotalSeconds -lt 10)
            if (!$menu) { throw 'No tool menu.' }
            $condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem)
            $row.commands = @($menu.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition) | Where-Object { $_.Current.IsEnabled } | ForEach-Object { $_.Current.Name })
            if (!$row.commands.Count -or $row.commands -match '^(Indent|Outdent)') { throw 'Unexpected editor actions.' }
            if ($mib -and ($row.commands -match '^(View source|Read|Edit$|EditCtrl|Edit Ctrl)')) { throw 'Unexpected mode action.' }
            if (!$mib -and !($row.commands -match '^Edit')) { throw 'No document editing action.' }
            if ($mib -eq 33 -and !($row.commands -contains 'Large text tools')) { throw 'No large text tools.' }
            if ([bool]($row.commands -match '^(Wrap lines|Unwrap lines|Toggle wrap)') -ne ($mib -eq 17)) { throw 'Unexpected wrap availability.' }
        }
    }
}
if ($results.checks.Count -ne 9 -or @($results.checks | Where-Object { !$_.passed }).Count) {
    throw "Installed Markdown journey failed. See $Receipt.markdown.json."
}
