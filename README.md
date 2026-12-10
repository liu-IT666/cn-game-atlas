# 英雄图鉴

英雄联盟国服资料的静态查询页。搜索框支持英雄中文名、称号、英文名、俗称、英雄 ID 和皮肤名称片段。输入「联盟不朽」可搜索对应皮肤，点结果可直接定位并预览皮肤图。英雄结果还包含技能说明和可折叠的 JSON 结构视图。

## 本地预览

```sh
python3 -m http.server 8000
```

用浏览器打开 [本地预览](http://127.0.0.1:8000)。

## 数据同步与发布

GitHub Actions 每天北京时间 09:17 检查国服官网的英雄总表和详情。也可以在工作流程页面点击 **Run workflow** 手动同步。同步成功后，数据有变化才提交到 `main`。已发布网站与当前文件有差异时，工作流程会发布到 GitHub Pages。 [同步工作流程](https://github.com/liu-IT666/lol-hero-atlas/actions/workflows/catalogue.yml)

网页按需读取静态 JSON，皮肤图和技能图标使用国服图片地址。数据的同步日期和英雄详情版本显示在英雄页面。国服总表和英雄详情可能分批更新，新内容会在公开详情可读并通过校验后发布。单次拉取失败时，工作流程记录失败并保留已发布版本。 [国服英雄总表](https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js)

公开仓库连续 60 天无活动时，GitHub 可能停用定时工作流程。可在 Actions 页面重新启用。 [GitHub 定时工作流程说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
