using namespace System.Windows.Automation

# Runs only on an isolated Windows runner, before repair or argument delivery.
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $Application,
    [Parameter(Mandatory)] [string] $Installer,
    [Parameter(Mandatory)] [string] $SourceCommit,
    [Parameter(Mandatory)] [string] $Receipt
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'The native picker check needs an isolated hosted Windows desktop.'
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
# The OS dialog exposes these common controls as UIA panes on Server.
# Address only the handles in the app-owned dialog and verify the selection.
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class GlitchpadPicker {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hwnd, int msg, int w, StringBuilder l);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hwnd, int msg, int w, IntPtr l);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extraInfo);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, int msg, int w, IntPtr l);
    public static bool Choose(IntPtr combo, string prefix) {
        const int count=0x146, length=0x149, text=0x148, select=0x14e, current=0x147;
        int size = (int)SendMessage(combo, count, 0, IntPtr.Zero);
        for (int i=0; i<size; i++) {
            int n = (int)SendMessage(combo, length, i, IntPtr.Zero);
            if (n < 0 || n > 1024) continue;
            var label = new StringBuilder(n + 1);
            SendMessage(combo, text, i, label);
            if (!label.ToString().StartsWith(prefix, StringComparison.Ordinal)) continue;
            SendMessage(combo, select, i, IntPtr.Zero);
            // Notify the native file dialog of CBN_SELCHANGE.
            SendMessage(GetParent(combo), 0x111, 1136 | (1 << 16), combo);
            return (int)SendMessage(combo, current, 0, IntPtr.Zero) == i;
        }
        return false;
    }
    public static bool EnterPath(IntPtr edit, string path) {
        return SendMessage(edit, 0x0c, 0, new StringBuilder(path)) != IntPtr.Zero;
    }
}
'@
$root = [IO.Directory]::CreateTempSubdirectory('glitchpad-picker-').FullName
$record = [ordered]@{
    source_commit = $SourceCommit
    installer_sha256 = (Get-FileHash -LiteralPath $Installer).Hash
    windows = [Environment]::OSVersion.Version.ToString()
    state = 'first_launch_before_repair'
    route = 'native_picker_markdown_docx_odt'
    stage = 'launch'
    cases = [ordered]@{ rule = 'not_run'; minimal = 'not_run'; representative = 'not_run'; word = 'not_run'; odt = 'not_run' }
}

function Wait-PickerStep([string] $Stage, [scriptblock] $Check) {
    $record.stage = $Stage
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($app.HasExited) { throw "Application exited during $Stage" }
        try {
            $value = & $Check
            if ($value) { return $value }
        } catch [ElementNotAvailableException] { }
        Start-Sleep -Milliseconds 150
    } while ($clock.Elapsed.TotalSeconds -lt 25)
    throw "Timed out during $Stage"
}

function Find-PickerElement($Parent, $Property, $Value) {
    $Parent.FindFirst([TreeScope]::Descendants, [PropertyCondition]::new($Property, $Value))
}

function Invoke-PickerAction([string] $Name) {
    $action = Wait-PickerStep "invoke $Name" {
        Find-PickerElement $window ([AutomationElement]::NameProperty) $Name
    }
    if ($Name -eq 'Open file…') {
        $action.GetCurrentPattern([InvokePattern]::Pattern).Invoke()
        return
    }
    [GlitchpadPicker]::SetForegroundWindow($app.MainWindowHandle) | Out-Null
    Wait-PickerStep "foreground $Name" { [GlitchpadPicker]::GetForegroundWindow() -eq $app.MainWindowHandle } | Out-Null
    $rect = $action.Current.BoundingRectangle
    if ($rect.Width -le 0 -or $rect.Height -le 0) { throw 'Missing action geometry.' }
    if (!$window.Current.BoundingRectangle.Contains($rect) -or
        ![GlitchpadPicker]::SetCursorPos(($rect.X + $rect.Width / 2), ($rect.Y + $rect.Height / 2))) {
        throw 'Picker action is outside the application.'
    }
    Start-Sleep -Milliseconds 100
    if ([GlitchpadPicker]::GetForegroundWindow() -ne $app.MainWindowHandle) { throw 'Lost picker foreground.' }
    [GlitchpadPicker]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
    [GlitchpadPicker]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
}

function Open-PickerDocument([string] $Case, [string] $Content, [string[]] $Expected) {
    $record.cases[$Case] = 'pending'
    if ($Case -eq 'word') {
        $prefix = 'Word document'
        $path = Join-Path $env:RUNNER_TEMP 'picker.docx'
    } elseif ($Case -eq 'odt') {
        $prefix = 'OpenDocument Text'
        $path = Join-Path $root 'picker.odt'
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../../fixtures/odt/native/reader.odt') -Destination $path
    } else {
        $prefix = 'Markdown'
        $path = Join-Path $root "$Case.md"
        [IO.File]::WriteAllText($path, $Content, [Text.UTF8Encoding]::new($false))
    }
    $digest = (Get-FileHash -LiteralPath $path).Hash
    $rawHeading = '# ' + $Expected[0]
    if ($Case -eq 'rule') {
        Invoke-PickerAction 'Open file…'
    } else {
        Invoke-PickerAction 'Document tools'
        Invoke-PickerAction 'Open file'
    }
    $dialog = Wait-PickerStep 'native dialog' {
        $dialogs = [AutomationElement]::RootElement.FindAll([TreeScope]::Children, [PropertyCondition]::new([AutomationElement]::ProcessIdProperty, $app.Id))
        foreach ($item in $dialogs) {
            if ($item.Current.ClassName -eq '#32770') { return $item }
        }
        Find-PickerElement $window ([AutomationElement]::ClassNameProperty) '#32770'
    }
    $type = Wait-PickerStep 'file type' { Find-PickerElement $dialog ([AutomationElement]::AutomationIdProperty) '1136' }
    Wait-PickerStep "$prefix choice" { [GlitchpadPicker]::Choose($type.Current.NativeWindowHandle, $prefix) } | Out-Null
    $record.stage = 'filename'
    $edit = $dialog.FindFirst([TreeScope]::Descendants, [AndCondition]::new(
        [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1148'),
        [PropertyCondition]::new([AutomationElement]::ClassNameProperty, 'Edit')))
    if (![GlitchpadPicker]::EnterPath($edit.Current.NativeWindowHandle, $path)) { throw 'File name entry failed.' }
    # Shell list items also use ID 1. The hosted dialog exposes Open as a
    # pane with a native handle. Posting to a zero handle can report success.
    $open = Wait-PickerStep 'native Open control' {
        $button = $dialog.FindFirst([TreeScope]::Descendants, [AndCondition]::new(
            [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1'),
            [PropertyCondition]::new([AutomationElement]::NameProperty, 'Open')))
        if ($button -and $button.Current.NativeWindowHandle -ne 0 -and $button.Current.IsEnabled) { return $button }
    }
    if (![GlitchpadPicker]::PostMessage($open.Current.NativeWindowHandle, 0xF5, 0, [IntPtr]::Zero)) { throw 'Open click failed.' }
    Wait-PickerStep "visible $Case" {
        if (Find-PickerElement $window ([AutomationElement]::NameProperty) $rawHeading) {
            $record.cases[$Case] = 'raw_source'
            throw "Raw Markdown appeared on $Case"
        }
        if (Find-PickerElement $window ([AutomationElement]::NameProperty) 'View source') {
            $record.cases[$Case] = 'contained_failure'
            throw "Document fallback on $Case"
        }
        foreach ($label in $Expected) {
            $element = Find-PickerElement $window ([AutomationElement]::NameProperty) $label
            if (!$element -or $element.Current.IsOffscreen -or $element.Current.BoundingRectangle.Width -le 0) { return }
        }
        return $true
    } | Out-Null
    if ((Get-FileHash -LiteralPath $path).Hash -ne $digest) { throw 'Picker changed the fixture.' }
    $record.cases[$Case] = 'rendered'
}

$app = Start-Process -FilePath $Application -WindowStyle Normal -PassThru -Environment @{
    APPDATA = $root
    LOCALAPPDATA = $root
    GLITCHPAD_LIFECYCLE_PROBE_DIR = $null
}
try {
    $window = Wait-PickerStep 'first window' {
        $app.Refresh()
        if ($app.MainWindowHandle -ne [IntPtr]::Zero) { [AutomationElement]::FromHandle($app.MainWindowHandle) }
    }
    $record.webview2 = Wait-PickerStep 'WebView2 runtime' {
        $child = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($app.Id) AND Name = 'msedgewebview2.exe'" | Select-Object -First 1
        if ($child) { [Diagnostics.FileVersionInfo]::GetVersionInfo($child.ExecutablePath).FileVersion }
    }
    Open-PickerDocument rule "# Picker rule 52B`n`n---`n`nAfter rule" @('Picker rule 52B', 'After rule')
    Open-PickerDocument minimal "# Picker heading 52A" @('Picker heading 52A')
    $sample = @'
# Picker sample 52C

One line\
Second line

- Café Ω
- [Reference](https://example.invalid/)

`sampleCode`

| Column |
| --- |
| Result |
'@
    Open-PickerDocument representative $sample @('Picker sample 52C', 'Café Ω', 'sampleCode', 'Result')
    Open-PickerDocument word '' @('Field notes Ω', 'Birch')
    Open-PickerDocument odt '' @('Chapter', 'Level two')
    $record.stage = 'complete'
} finally {
    $record | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $Receipt -Encoding utf8NoBOM
    Write-Host ($record | ConvertTo-Json -Compress)
    if (!$app.HasExited) {
        Stop-Process -Id $app.Id -Force
        if (!$app.WaitForExit(5000)) { throw 'Picker process still running before repair.' }
    }
    if ([IO.Directory]::GetParent($root).FullName -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -and [IO.Path]::GetFileName($root).StartsWith('glitchpad-picker-')) {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}
