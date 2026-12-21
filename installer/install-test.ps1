param([string]$SourceExecutable)

$ErrorActionPreference = 'Stop'
if (-not $SourceExecutable) {
    $SourceExecutable = Join-Path $PSScriptRoot '..\target\release\LumiIsle.exe'
}
$sourcePath = [System.IO.Path]::GetFullPath($SourceExecutable)
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw '找不到灵屿测试版程序，请先完成 test-build 构建。'
}
$info = [Diagnostics.FileVersionInfo]::GetVersionInfo($sourcePath)
if ($info.ProductName -cne '灵屿 LumiIsle' -or $info.OriginalFilename -ne 'LumiIsle.exe') {
    throw '安装程序产品不匹配。'
}

$installDir = Join-Path $env:LOCALAPPDATA 'Programs\LumiIsle-Test'
$exePath = Join-Path $installDir 'LumiIsle-Test.exe'
New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Get-Process LumiIsle-Test -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath } | ForEach-Object {
    $null = $_.CloseMainWindow()
    if (-not $_.WaitForExit(3000)) {
        Stop-Process -Id $_.Id
        $_.WaitForExit()
    }
}
Copy-Item -LiteralPath $sourcePath -Destination $exePath -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall-test.ps1') -Destination (Join-Path $installDir 'uninstall-test.ps1') -Force
foreach ($file in @('..\LICENSE', '..\THIRD_PARTY_NOTICES.txt')) {
    $path = Join-Path $PSScriptRoot $file
    if (Test-Path -LiteralPath $path) {
        Copy-Item -LiteralPath $path -Destination $installDir -Force
    }
}

$shell = New-Object -ComObject WScript.Shell
$desktopLink = Join-Path $shell.SpecialFolders.Item('Desktop') '灵屿测试版.lnk'
$startMenuDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\灵屿测试版'
New-Item -ItemType Directory -Path $startMenuDir -Force | Out-Null
foreach ($entry in @(
    [pscustomobject]@{ Path = $desktopLink; Kind = 'app' },
    [pscustomobject]@{ Path = (Join-Path $startMenuDir '灵屿测试版.lnk'); Kind = 'app' },
    [pscustomobject]@{ Path = (Join-Path $startMenuDir '卸载灵屿测试版.lnk'); Kind = 'uninstall' }
)) {
    $link = $shell.CreateShortcut($entry.Path)
    if ($entry.Kind -eq 'uninstall') {
        $link.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $link.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $installDir 'uninstall-test.ps1') + '"'
    } else {
        $link.TargetPath = $exePath
        $link.WorkingDirectory = $installDir
        $link.IconLocation = $exePath + ',0'
    }
    $link.Description = '灵屿 LumiIsle 测试版'
    $link.Save()
}

$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LumiIsle-Test'
New-Item -Path $key -Force | Out-Null
$version = (Get-Item -LiteralPath $sourcePath).VersionInfo.FileVersion
$psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$values = @{
    DisplayName = '灵屿 LumiIsle 测试版'
    DisplayVersion = $version
    Publisher = '灵屿'
    InstallLocation = $installDir
    DisplayIcon = $exePath + ',0'
    UninstallString = '"' + $psExe + '" -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $installDir 'uninstall-test.ps1') + '"'
}
foreach ($name in $values.Keys) {
    New-ItemProperty -Path $key -Name $name -Value $values[$name] -PropertyType String -Force | Out-Null
}
Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Hidden
Write-Output ('灵屿测试版 ' + $version + ' 已安装：' + $exePath)
