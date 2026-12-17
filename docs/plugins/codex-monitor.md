# Codex Monitor V1

在 Windows 上编译 `cargo +stable build --locked --features sdk-js,sdk-material --target x86_64-pc-windows-msvc --bin LumiIsle`。先退出旧版，再运行新构建。无需修改 Codex Hooks。

1. 在 Codex++ 的本地拓展中启用「灵屿 Codex Monitor」，热重载。拓展入口是 `extensions/codex-monitor/renderer.js`，后台是同目录的 `backend.mjs`。首次部署使用 Codex++ 拓展管理工具，ID 为 `lumiisle-codex-monitor`，后台声明 `{"script":"backend.mjs"}`，可选字符串设置 `credentials` 默认留空。
2. 在灵屿「本机通知来源」授权 ID `lumiisle.codex-monitor`，名称填 `Codex Monitor`。默认沿用灵屿的 Roaming 或 Local 配置目录。自定义目录需要用「复制凭据路径」填入拓展设置并重载。请勿复制令牌或上传凭据文件。
3. 插件开发者工具中选「安装本地插件」，打开 `spike/examples/codex-monitor/plugin.json`。启用插件及其状态页，在插件授权中开启 Codex Monitor。按需逐个授权原生 AI 额度账号。请自行核对账号是否与当前中转站一致。
4. 打开灵屿通知。开始提醒默认关闭。新开一轮任务，确认运行数量和会话尾号，正常结束和主动停止分别检查一次。停止拓展约 20 秒应转为未知，重新启用后等待新的轮次活动。

## 判断规则

后台 `observeAll` 首次从事件尾部开始。实时 `turn/start` 与同轮 `onStatus.running` 匹配后才发送开始提醒。新鲜、同轮的工具或助手活动可恢复运行状态，不补发开始提醒。仅接受有轮次 ID 的 `turn/complete` 和 `turn/aborted` 作为终态。启动前事件、延迟超过 15 秒的事件以及缺少标识的事件会被丢弃。重连时重新订阅，静默期间的终态可能遗漏。

本地桥使用单次 TCP 请求和 JSONL。每 5 秒发送在线信号，20 秒失联后该实例会话转为未知。运行超过 120 秒没有新证据也转为未知。状态只保留在内存，通知回执由插件宿主持久化。插件列表优先显示运行中的 8 个会话，原生额度快照仅做展示。相同拓展数据目录共享实例标识。

## 验证

运行 `node --test tests/codex-monitor.test.mjs` 和 `cargo +stable test --locked --lib --features sdk-js,sdk-material codex_monitor`。后者需要 Node.js，使用临时授权文件和模拟会话调用真实后台与 TCP 桥。另有手动的 `codex_monitor_live` 测试，仅供未配对的独立测试环境使用。
