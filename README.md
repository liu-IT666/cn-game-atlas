# 国服游戏图鉴

统一查询《英雄联盟》和《无畏契约》的国服资料。总览可跨游戏搜索英雄、特工、枪械、皮肤和 CS2 HUD 素材。 [打开图鉴](https://liu-it666.github.io/cn-game-atlas/)

[英雄联盟图鉴](https://liu-it666.github.io/cn-game-atlas/lol.html)支持英雄中文名、称号、英文名、俗称、英雄 ID 和皮肤名称片段。输入「联盟不朽」可搜索对应皮肤，点结果可直接定位并预览皮肤图。英雄结果还包含技能说明和可折叠的 JSON 结构视图。

[无畏图鉴](https://liu-it666.github.io/cn-game-atlas/valorant/)支持按国服特工、枪械和皮肤的中英文名模糊搜索，容许常见错字、漏字和相邻字母颠倒，显示技能说明与可用图片。特工和枪械优先加载腾讯国服图片。皮肤先加载 ValAsset 的缩略图，遇到超时或失败时尝试 Valorant-API 素材。需要刷新资料快照时，在仓库根目录运行 `python3 scripts/build_valorant.py`。 [腾讯国服资料](https://val.qq.com/game-data.html) · [ValAsset](https://v.buguoguo.cn/openapi/) · [Valorant-API](https://valorant-api.com/)

## 资源库

资源库可查询英雄联盟的野怪、建筑、峡谷图标、符文、装备、英雄技能和召唤师技能，以及无畏契约的地图原画、雷达图和地图点位。支持按游戏和资源类型筛选，并打包单个条目或当前筛选结果。资源名称也纳入总首页搜索。 [资源库](https://liu-it666.github.io/cn-game-atlas/resources/)

装备分类下可进一步按召唤师峡谷、极地大乱斗或斗魂竞技场筛选。可叠加攻击、法术、防御或鞋子，以及基础、史诗或传说品阶筛选。批量 ZIP 只打包同时符合模式、类型、品阶和关键词的装备。品阶依据同版本 CommunityDragon 客户端物品数据，出门装、棱彩装备等可在「全部品阶」查看。类型依据装备属性标签，混合属性装备可归入多个类型，鞋子单独归类。模式依据 Data Dragon 的地图标记，并区分已知的快速模式、经典模式和其他特殊玩法装备版本。

要导出部分装备，可勾选卡片右上角的方框，再点「导出已选 ZIP」。展开更多结果会保留勾选，修改筛选或关键词时会移除已不在结果中的装备。

英雄技能取自腾讯国服快照，符文、召唤师技能与装备取自 Riot Data Dragon，峡谷图标使用 CommunityDragon。无畏契约地图使用 Valorant-API 的简体中文目录，部分训练或特殊玩法地图缺少雷达图。资源目录随每月同步刷新，首次收录后的新增条目会进入「最新上线」。

英雄联盟皮肤卡片使用国服竖版缩略图，无畏契约皮肤卡片使用缩放图。召唤师技能、无畏契约地图和雷达图优先读取随站点发布的 WebP 预览。可运行 `python3 -B scripts/build_remote_previews.py` 更新这些预览，需要 ImageMagick 和 curl。ZIP 使用图源提供的原始文件。

## 图片导出

在英雄、特工或枪械详情点击「导出 ZIP」，即可打包该条目的图片。英雄包包括头像、技能图标、皮肤原画、载入图和已有的炫彩图。特工包包括立绘和技能图标，枪械包包括枪械图和皮肤。打开「最新上线」，有新增内容的批次会提供「导出本批 ZIP」。

浏览器从现有图源下载并生成 ZIP。部分图片不可用时，仍会打包成功的图片，并在包内列出失败条目。

## CS2 HUD 与 GSI

[CS2 HUD 素材库](https://liu-it666.github.io/cn-game-atlas/resources/?game=cs2)可按武器、HUD、地图雷达、字体等类别筛选，并按原文件名、地图中文名或 GSI 键搜索。可以预览并下载单个文件，也可以将当前筛选结果导出为 ZIP。每个 CS2 ZIP 附带 `gsi-map.json`，里面的路径可直接从解压目录读取。

[CS2 GSI 配置生成器](https://liu-it666.github.io/cn-game-atlas/resources/?game=cs2#gsi-config) 在浏览器内生成 `gamestate_integration_atlas.cfg`。请填入实际接收端地址与端口，支持 HTTP(S) 路径、观战 HUD 和个人视角预设。可选令牌会以明文保存在文件中。将文件放入 CS2 安装目录下的 `game/csgo/cfg/`，启动接收服务并重启游戏。接收端需处理 HTTP POST 并及时返回 2xx。GitHub Pages 仅托管生成器。

[GSI 接口手册](https://liu-it666.github.io/cn-game-atlas/resources/?game=cs2#gsi-api) 收录 13 组对象和字段，按路径或中文释义搜索。星号代表一层动态键，具体玩家 ID 或武器槽位可直接粘贴。手册按公开推送和社区解析器整理，覆盖范围不受本站素材绑定限制。配置、客户端版本和观战权限都会影响返回字段，赛事和兼容写法以实际推送为准。

`resources/gsi-snapshot.json` 节选自 [Counter-Strike-HUD 的公开样本](https://github.com/Counter-Strike-HUD/gsi-documentation/blob/a3eb4a17004092424dd188b314c490dab2d1283c/STRUCTURE.md)（版本 14036），已替换姓名与账号并精简历史、实体和选手集合。手册中未在此样本出现的路径单独标为演示值。新增字段时维护 `resources/gsi-reference.js` 并区分原始 JSON 类型和解析器转换后的类型。

在 [GSI 素材映射](https://liu-it666.github.io/cn-game-atlas/resources/?game=cs2#gsi-fields) 中可按武器、地图、阵营、国旗和状态筛选，搜索字段路径、接口值、文件名或中文别名。点击字段、键名或素材路径可复制。地图条目提供已收录的雷达坐标参数。「检测原文件」用 HEAD 检查当前映射中的文件是否可访问，网络错误会单独标出。

打开 [推送调试](https://liu-it666.github.io/cn-game-atlas/resources/?game=cs2#gsi-preview)，可格式化、折叠查看 JSON，再匹配素材并检查未收录的键和缺失文件。玩家状态按字段存在与否识别，包含 0 和 false。匹配范围限于素材库定义的五类映射，其他游戏事件不做完整协议校验。可按用途批选或逐个勾选，单独导出 JSON 或连同原文件打包。单独导出的路径相对于 ZIP 根目录，完整映射另含站点 URL。ZIP 内的映射只包含成功打包的文件。原始推送仅在浏览器内处理，不写入导出文件。

[完整 GSI 映射 JSON](https://liu-it666.github.io/cn-game-atlas/resources/cs2-gsi.json)中的 `weapons` 以武器对象的 `name` 为键，`maps` 以 `map.name` 为键，`teams` 以 `player.team` 或观战数据中的阵营值为键。例如 `weapons.weapon_ak47.icon[0]` 指向 AK-47 图标。完整映射可通过 `assets[路径].url` 读取线上原文件，URL 相对于资源库页面。观战数据里用相同的键查询 `allplayers` 中的武器与阵营。战队 Logo、段位和装饰图标保留素材原名，供项目自行绑定。 [Valve GSI 文档](https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_Game_State_Integration)

维护 CS2 快照时，从仓库根目录运行 `python3 -B scripts/import_cs2.py "/path/to/CS2_HUD素材"`。将输出目录的 `catalog.json` 和 `gsi.json` 分别复制到 `resources/cs2.json` 和 `resources/cs2-gsi.json`。安装 ImageMagick 和 librsvg 后运行 `python3 -B scripts/build_cs2_previews.py`，把更新后的目录和分组缩略图一同提交。列表和 GSI 卡片共享缩略图，详情预览和 ZIP 使用原文件。将输出目录内的 `assets` 与 `thumbs` 打成 `cs2-hud-assets.tar.gz` 并上传到新的 GitHub Release。网速较慢时，可用 `split -b 16m -a 2 cs2-hud-assets.tar.gz cs2-hud.part-` 分段上传，工作流程会按文件名拼接并校验完整归档。更新 `.github/cs2-assets` 中的发布标签和 SHA-256，提交后由 Pages 工作流程发布。CS2 快照来源是手动导入的素材包。

## 本地预览

```sh
python3 -m http.server 8000
```

用浏览器打开 [本地预览](http://127.0.0.1:8000)。

## 数据同步与发布

GitHub Actions 每月 1 日北京时间 09:17 同步英雄联盟和无畏契约的国服资料。也可以在工作流程页面点击 **Run workflow** 手动同步。每个图鉴通过校验后，资料变更和本次同步记录一同提交到 `main`，然后发布到 GitHub Pages。 [同步工作流程](https://github.com/liu-IT666/cn-game-atlas/actions/workflows/catalogue.yml)

网页按需读取静态 JSON，皮肤图和技能图标使用国服图片地址。数据的同步日期和英雄详情版本显示在英雄页面。国服总表和英雄详情可能分批更新，新内容会在公开详情可读并通过校验后发布。单次拉取失败时，工作流程记录失败并保留已发布版本。 [国服英雄总表](https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js)

总首页显示两个游戏各自的最近成功同步时间，并预览最近有新增内容的一批。「最新上线」按同步时间合并展示两个游戏的记录，可以按游戏筛选。每批记录列出相对于上一份快照的新收录内容，使用北京时间。 [最新上线](https://liu-it666.github.io/cn-game-atlas/latest.html)

公开仓库连续 60 天无活动时，GitHub 可能停用定时工作流程。可在 Actions 页面重新启用。 [GitHub 定时工作流程说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

### CS2 GSI 本地接收工具

从 CS2 素材库顶部进入「GSI 配置文件生成器」和「本地接收工具」。下载包内置离线预览和使用说明，使用 Python 3.9+ 标准库。配置使用 HTTP 和 127.0.0.1，复制生成的 gamestate_integration_atlas.cfg 到工具目录后会自动读取端口、路径和可选令牌。游戏目录也要保留此配置。

修改 receiver/、CS2 映射或预览后，运行 `python3 scripts/build_receiver.py` 重建 resources/cs2-gsi-receiver.zip，再用 `python3 scripts/test_receiver.py` 测试。打包只包含指定程序文件和离线素材索引，不包含用户配置与推送记录。
