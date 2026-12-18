CS2 GSI 本地接收器 · Python 3.9+ · 无第三方依赖

1. 在图鉴生成并下载 gamestate_integration_atlas.cfg。使用 http://127.0.0.1 和端口 3000。
2. 把配置放到 CS2 的 game/csgo/cfg/，再复制一份到本文件旁边。
   默认地址、默认端口、无令牌时可省略第二份。非默认端口、路径或令牌会从副本读取。
3. 完整解压。在本目录打开终端，Windows 运行 py -3 receiver.py，macOS / Linux 运行 python3 receiver.py。
   Windows 装有 Python 启动器时也可以双击 start.bat。若浏览器没有自动打开，请访问终端显示的地址。
4. 保持窗口运行，重启游戏并进入对局。仅观战时可能收到全员数据。
   暂停只冻结显示，恢复时可读取最近 60 帧，断帧会重建比较基准。变化列表对比相邻快照，
   排除顶层 previously 和 added，保留最近 500 条，筛选后显示前 100 条。
5. Ctrl+C 停止。只绑定本机，支持 HTTP，不支持 HTTPS 和远端地址。无云端上传。
   快照去除 auth 和 token，但可能包含玩家姓名和 Steam ID。请勿分享令牌或含令牌的配置。
   端口占用时更换生成器端口，并更新游戏和工具两处配置。
