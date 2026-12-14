# 维护者设置

在仓库根目录编辑 creator.json。name 是作者昵称，github 仅填公开的用户名。channels 放平台名与主页地址。sponsorUrls 放最多四个收款或项目资助页面。只有已开通 GitHub Sponsors 时才填写 githubSponsors。默认留空，不会向第三方发请求。

示例中的地址仅演示结构，请替换为你希望公开的真实网址。

```json
{
  "name": "作者昵称",
  "github": "",
  "channels": [
    {"label": "视频教程", "url": "https://example.org/channel"}
  ],
  "sponsorUrls": ["https://example.org/support"],
  "githubSponsors": ""
}
```

运行 `node tools/profile.mjs` 生成 README 作者区域与 .github/FUNDING.yml。重复运行只更新标记区域和脚本自己生成的赞助文件。社交主页放在 README，资助链接用于项目维护。按 [GitHub 官方指南](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/displaying-a-sponsor-button-in-your-repository) 在仓库设置中开启 Sponsorships。

发布前执行 `node tools/test.mjs` 并检查 Git 暂存文件。只发布源代码、公开资料和虚构测试数据，勿从已安装的用户目录打包。项目所有者应在公开发布前自行确定代码授权方式。
