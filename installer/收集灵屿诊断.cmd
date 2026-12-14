@echo off
rem Portable package: the diagnostics script is embedded in LumiIsle.exe.
start "" "%~dp0LumiIsle.exe" --collect-diagnostics
