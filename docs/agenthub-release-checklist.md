# AgentHub 发布前清单

GitHub Demo 仓库地址：

```text
https://github.com/awu826474-prog/Byte_cp
```

## 本地验证

发布前运行：

```powershell
npm install
npm run agenthub:verify
npm run desktop:build
npm run agenthub:release-pack
```

`npm run agenthub:verify` 会覆盖核心编排、Web API、Diff 应用、移动审批、桌面入口、文档、发布清单和 Demo 产物。`npm run desktop:build` 用于确认 Electron 桌面端入口可以被打包。

## 推荐提交范围

提交 AgentHub 产品与交付材料时，包含：

```powershell
git add .gitignore README.md package.json package-lock.json .github/workflows/agenthub-verify.yml scripts/build-electron.mjs
git add src/index.ts src/agenthub src/agenthub-demo.ts src/agenthub-web.ts src/test-agenthub.ts src/test-agenthub-web.ts src/test-agenthub-desktop.ts src/test-agenthub-docs.ts src/test-agenthub-release.ts
git add src/pepa-ui.ts src/pepa/desktop/index.html src/pepa/desktop/app.js src/pepa/desktop/app.css src/pepa/desktop/preload.cjs
git add docs/agenthub-*.md
git commit -m "feat: add AgentHub multi-agent demo"
git push origin main
```

不要提交 `.pepapico/*`、`.agenthub/`、`dist-electron/`、`release/`、`node_modules/` 或任何本地账号、token、运行态状态文件。

## GitHub Actions

推送后打开 GitHub Actions，确认 `AgentHub Verify` workflow 通过。该 workflow 会运行：

```powershell
npm ci
npm run agenthub:verify
```

通过后，将仓库地址填入提交表单和飞书文档。

如果 `git push origin main` 被账号状态或远端权限阻止，先按 `docs/agenthub-github-recovery.md` 选择恢复账号、换远端仓库、bundle 迁移或 patch 应用路径，再回到本清单继续确认 Actions。

## 飞书与视频

1. 将 `docs/agenthub-feishu-copy.md` 作为飞书整合稿基础。
2. 附上产品设计、技术文档、AI 协作记录、覆盖矩阵和最终审计。
3. 按 `docs/agenthub-demo-script.md` 录制 3-10 分钟 Demo 视频。
4. 在飞书中填写 GitHub 仓库地址、Actions 通过说明和 Demo 视频地址。
