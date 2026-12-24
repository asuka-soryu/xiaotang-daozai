$ErrorActionPreference = 'Stop'
$installDir = [System.IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs\LumiIsle-Test'))
if ([System.IO.Path]::GetFullPath($PSScriptRoot) -ne $installDir) {
    throw '卸载脚本只能在灵屿测试版安装目录中运行。'
}
$exePath = Join-Path $installDir 'LumiIsle-Test.exe'
Get-Process LumiIsle-Test -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exePath } | ForEach-Object {
    $null = $_.CloseMainWindow()
    if (-not $_.WaitForExit(3000)) {
        Stop-Process -Id $_.Id
    }
}

$shell = New-Object -ComObject WScript.Shell
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\灵屿测试版'
$links = @(
    (Join-Path $shell.SpecialFolders.Item('Desktop') '灵屿测试版.lnk'),
    (Join-Path $programs '灵屿测试版.lnk'),
    (Join-Path $programs '卸载灵屿测试版.lnk')
)
foreach ($path in $links) {
    if (Test-Path -LiteralPath $path) {
        Remove-Item -LiteralPath $path -Force
    }
}
if (Test-Path -LiteralPath $programs) {
    Remove-Item -LiteralPath $programs -Force
}
Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LumiIsle-Test' -ErrorAction SilentlyContinue
foreach ($name in @('LumiIsle-Test.exe', 'uninstall-test.ps1', 'LICENSE', 'THIRD_PARTY_NOTICES.txt')) {
    Remove-Item -LiteralPath (Join-Path $installDir $name) -Force -ErrorAction SilentlyContinue
}
if ((Test-Path -LiteralPath $installDir -PathType Container) -and -not (Get-ChildItem -LiteralPath $installDir -Force)) {
    Remove-Item -LiteralPath $installDir
}
Write-Output '灵屿测试版已卸载；测试数据和备份仍保留。'
