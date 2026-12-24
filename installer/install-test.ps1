param([string]$SourceExecutable)
$ErrorActionPreference = 'Stop'

if (-not $SourceExecutable) {
    $SourceExecutable = Join-Path $PSScriptRoot '..\target\x86_64-pc-windows-msvc\release\LumiIsle.exe'
}
$sourcePath = [System.IO.Path]::GetFullPath($SourceExecutable)
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "找不到测试版程序：$sourcePath"
}
$info = [Diagnostics.FileVersionInfo]::GetVersionInfo($sourcePath)
if ($info.ProductName -cne '灵屿 LumiIsle（测试版）' -or $info.OriginalFilename -cne 'LumiIsle-Test.exe') {
    throw '程序没有测试版资源标识，拒绝安装。'
}

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\LumiIsle-Test'
$exePath = Join-Path $installDir 'LumiIsle-Test.exe'
$dataDir = Join-Path $env:LOCALAPPDATA 'LumiIsle-Test\Data'
$backupDir = Join-Path $env:LOCALAPPDATA 'LumiIsle-Test\backups'
New-Item -ItemType Directory -Path $installDir, $dataDir, $backupDir -Force | Out-Null

Get-Process LumiIsle-Test -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath } | ForEach-Object {
    $null = $_.CloseMainWindow()
    if (-not $_.WaitForExit(5000)) {
        Stop-Process -Id $_.Id
        $_.WaitForExit()
    }
}

if (Test-Path -LiteralPath $exePath) {
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    Copy-Item -LiteralPath $exePath -Destination (Join-Path $backupDir "LumiIsle-Test-$stamp.exe")
}
Copy-Item -LiteralPath $sourcePath -Destination $exePath -Force
foreach ($name in @('LICENSE', 'THIRD_PARTY_NOTICES.txt')) {
    $source = Join-Path (Split-Path -Parent $PSScriptRoot) $name
    if (Test-Path -LiteralPath $source) {
        Copy-Item -LiteralPath $source -Destination (Join-Path $installDir $name) -Force
    }
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall-test.ps1') -Destination (Join-Path $installDir 'uninstall-test.ps1') -Force

$shell = New-Object -ComObject WScript.Shell
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\灵屿测试版'
New-Item -ItemType Directory -Path $programs -Force | Out-Null
$links = @(
    @((Join-Path $shell.SpecialFolders.Item('Desktop') '灵屿测试版.lnk'), ''),
    @((Join-Path $programs '灵屿测试版.lnk'), ''),
    @((Join-Path $programs '卸载灵屿测试版.lnk'), (Join-Path $installDir 'uninstall-test.ps1'))
)
foreach ($entry in $links) {
    $link = $shell.CreateShortcut($entry[0])
    if ($entry[1]) {
        $link.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$($entry[1])`""
        $link.IconLocation = "$exePath,0"
    } else {
        $link.TargetPath = $exePath
        $link.IconLocation = "$exePath,0"
        $link.WorkingDirectory = $installDir
    }
    $link.Description = '灵屿测试版'
    $link.Save()
}

$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LumiIsle-Test'
New-Item -Path $key -Force | Out-Null
$psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$values = @{
    DisplayName = '灵屿 LumiIsle（测试版）'
    DisplayVersion = $info.FileVersion
    Publisher = '灵屿'
    InstallLocation = $installDir
    DisplayIcon = "$exePath,0"
    UninstallString = ''
}
$values.UninstallString = "`"$psExe`" -NoProfile -ExecutionPolicy Bypass -File `"$installDir\uninstall-test.ps1`""
foreach ($name in $values.Keys) {
    New-ItemProperty -Path $key -Name $name -Value $values[$name] -PropertyType String -Force | Out-Null
}
foreach ($name in @('NoModify', 'NoRepair')) {
    New-ItemProperty -Path $key -Name $name -Value 1 -PropertyType DWord -Force | Out-Null
}

Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Hidden
Write-Output "灵屿测试版 $($info.FileVersion) 已安装：$exePath"
