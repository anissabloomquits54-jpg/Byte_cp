# AgentHub GitHub 发布恢复指南

## 当前状态

AgentHub 产品代码已经在本地提交完成。当前最新提交以本机 Git 为准：

```powershell
git log -1 --oneline
```

本地验收命令：

```powershell
npm run agenthub:verify
npm run desktop:build
```

这两条命令用于证明 Web Demo、核心 Orchestrator、Agent adapter、Artifact、移动审批、桌面入口、文档和发布清单仍然可复现。

## 已知外部阻塞

当前 `origin` 指向：

```text
https://github.com/awu826474-prog/Byte_cp.git
```

如果执行：

```powershell
git push origin main
```

返回如下错误：

```text
remote: Your account is suspended.
fatal: unable to access 'https://github.com/awu826474-prog/Byte_cp.git/': The requested URL returned error: 403
```

这表示远端账号状态阻止推送，不是本地代码、提交或 CI 配置问题。

## 路径 A：恢复原 GitHub 账号

恢复账号后，在项目根目录执行：

```powershell
git push origin main
```

推送成功后打开 GitHub Actions，确认 `AgentHub Verify` workflow 通过。该 workflow 会执行：

```powershell
npm ci
npm run agenthub:verify
```

通过后，将仓库地址 `https://github.com/awu826474-prog/Byte_cp` 填入飞书文档和提交表单。

## 路径 B：换一个可推送仓库

新建一个空 GitHub 仓库后，替换远端并推送：

```powershell
git remote set-url origin <新的仓库地址>
git push origin main
```

推送成功后，同样确认 `AgentHub Verify` workflow 通过，并将新的仓库地址同步到：

- `docs/agenthub-feishu-copy.md`
- `docs/agenthub-submission-overview.md`
- `docs/agenthub-final-audit.md`
- `docs/agenthub-release-checklist.md`

## 路径 C：离线迁移到另一台机器

如果当前机器不能直接推送，可以使用 `.agenthub` 下的补救包：

```text
.agenthub/agenthub-main-latest.bundle
.agenthub/agenthub-commits-latest.patch
.agenthub/agenthub-source-package-latest.zip
```

如果这些文件不存在，或者本地又追加了新的提交，先在项目根目录重新生成 latest 补救包：

```powershell
npm run agenthub:release-pack
```

如果需要手动执行等价命令，可以使用：

```powershell
New-Item -ItemType Directory -Force .agenthub | Out-Null
git format-patch 8d0382b..HEAD --stdout | Set-Content -Encoding UTF8 .agenthub\agenthub-commits-latest.patch
git bundle create .agenthub\agenthub-main-latest.bundle HEAD main
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4317/api/source-package.zip -OutFile .agenthub\agenthub-source-package-latest.zip
git bundle verify .agenthub\agenthub-main-latest.bundle
```

这里的 `8d0382b` 是 AgentHub 产品层开始前的本地基线提交；patch 包只包含 AgentHub 交付改动，完整历史迁移请使用 bundle。

如果 `Invoke-WebRequest` 失败，先启动 AgentHub Web Demo：

```powershell
npm run agenthub:web
```

推荐优先使用 bundle，因为它保留 Git 历史：

```powershell
git clone .agenthub/agenthub-main-latest.bundle AgentHub-Byte_cp
cd AgentHub-Byte_cp
git remote set-url origin <新的仓库地址>
git push origin main
```

如果只需要把本次改动应用到已有仓库，可以使用 patch：

```powershell
git am <路径>\agenthub-commits-latest.patch
```

`agenthub-source-package-latest.zip` 用作轻量源码交付包，包含 AgentHub Demo、验收脚本、Web/桌面相关文件和交付文档。

## 不要提交的本地文件

以下内容是本地运行态或生成产物，不应纳入最终提交：

```text
.pepapico/*
.agenthub/*
dist-electron/*
release/*
node_modules/*
```

当前工作区中 `.pepapico/desktop-sessions.json`、`.pepapico/models.json`、`.pepapico/workspace.json` 可能显示为 modified，这是本地运行状态变化，可以忽略，不要加入提交。
