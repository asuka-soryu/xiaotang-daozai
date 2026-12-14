# 灵屿发布与应用内更新

灵屿跟随岛仔上游源码，但正式版和应用内更新由灵屿 Fork 独立发布。上游标签或上游 Release 不会自动成为灵屿更新。

1. 从灵屿分支构建 `LumiIsle-Setup-vX.Y.Z-x64.exe` 与 `LumiIsle-vX.Y.Z-windows-x64.zip`。
2. 在 `asuka-soryu/xiaotang-daozai` 发布对应的 `vX.Y.Z` 标签，并上传这两个正式资产。ZIP 必须包含 `LumiIsle.exe`。
3. 确认 Release 中 ZIP 的 SHA-256 摘要可用。应用内更新只接受这个 Fork 的 Release 元数据及与版本号匹配的 ZIP。
4. README、安装器和应用内更新入口都指向灵屿 Fork。不要把岛仔发布包或镜像清单复制到灵屿 Release。

灵屿正式发布前，Fork 中没有新 Release 时，应用会显示没有可用的灵屿更新。
