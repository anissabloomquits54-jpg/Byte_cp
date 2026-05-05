# PepaPico Demo Guide

这份文档给出一条从启动到结束的完整演示流程，并包含 Provider JSON 的编辑方式。

## 1. 环境准备

在仓库根目录执行：

```powershell
npm install
```

如果你要修改当前项目的 Provider，直接在 REPL 中打开 JSON：

```text
/provider edit
```

内置编辑器会在当前终端编辑当前项目的真实配置；注释样例可在编辑器里用 `:example` 查看：

```text
.pepapico/providers.json
.pepapico/providers.example.jsonc
```

## 2. 启动一个完整 Demo

推荐从一个空目录开始，例如：

```powershell
npm run pico -- test-gomoku
```

启动后会经历以下阶段：

1. 显示启动画面。
2. 自动初始化或恢复 `.pepapico/`。
3. 如果项目 Provider 不可用，可直接打开 `.pepapico/providers.json` 修正。
4. 如果默认 Provider 可用，则直接进入流程。
5. 如果 Provider 失效，会进入恢复菜单，可选择重试、换模型、换 Provider，或返回上一步。

## 3. 首次运行时你要输入什么

如果目标目录是空目录，会看到：

```text
? 请描述项目需求:
```

这里输入：

```text
做一个 Python 命令行五子棋，支持双人对战和人机对战，项目结构尽量简单
```

然后会看到：

```text
? 请描述你的任务/目标:
```

这里输入：

```text
从零生成这个五子棋项目并写出可运行文件
```

接下来：

1. 系统会生成目标树。
2. 你确认目标树。
3. 你确认立即执行任务。
4. worker 开始执行。
5. 执行结束后进入 REPL。

## 4. 推荐的 Provider 编辑流程

### 方式 A：直接打开当前项目配置

在 REPL 输入：

```text
/provider edit
```

然后直接编辑：

1. `.pepapico/providers.json` 中的 `default`
2. `.pepapico/providers.json` 中的 `providers` 节点
3. 参考 `.pepapico/providers.example.jsonc` 里的注释样例

### 方式 B：手动填写最小结构

最小可用示例：

```json
{
	"default": "openrouter",
	"providers": {
		"openrouter": {
			"type": "openrouter",
			"apiKey": "${OPENROUTER_API_KEY}"
		}
	}
}
```

### 方式 C：保存后立即重载

Provider 改动保存后，可直接执行：

```text
/provider reload
```

如果你想整套会话重新拉起，也可以执行：

```text
/restart
```

## 5. 演示完成后的常用命令

进入 REPL 后可用：

```text
/tree
/goals
/status
/plugin list
/plugin enable drift-guard
/plugin config drift-guard threshold 70
/drift
/dictionary pga
/provider
/provider edit
/provider reload
/restart
/usage
/exit
```

其中：

1. `/tree` 查看 Agent 树。
2. `/goals` 查看目标树。
3. `/status` 查看运行时状态。
4. `/plugin enable drift-guard` 启用 DriftGuard 偏航守卫。
5. `/plugin config drift-guard threshold 70` 运行时调高偏航阈值。
6. `/drift` 查看当前 Agent 的 DriftGuard 状态。
7. `/dictionary pga` 在独立窗口里按首字母搜索命令。
8. `/provider` 查看当前项目 Provider 配置。
9. `/provider edit` 在当前终端打开内置 JSON 编辑器。
10. `/provider reload` 立即重载当前会话的 Provider 配置。
11. `/restart` 重启当前项目会话。
12. `/exit` 保存状态并退出。

如果你不在 REPL 里，也可以从仓库根目录直接打开独立命令搜索窗口：

```powershell
npm run dict -- --query pga
```

这个窗口支持：

1. 搜索框实时过滤。
2. 输入命令前缀或首字母，例如 `pga`。
3. 按首字母排序。
4. 按功能类型排序。
5. 按所属扩展排序。

## 6. 如果外部 Provider 报错

如果运行中遇到 401、429、网络错误、模型错误，系统现在不会直接退出，而是进入恢复菜单。

你可以选择：

1. 重试当前步骤。
2. 更换模型后重试。
3. 更换 Provider 后重试。
4. 返回上一步。

如果你选择更换 Provider，推荐直接打开 JSON：

```text
/provider edit
```

保存后重新进入当前项目即可按新配置启动。

如果只是 Provider 改动，也可以直接执行 `/provider reload`，无需整轮退出重进。

## 7. 一个最短可复现演示路径

```powershell
npm install
npm run pico -- test-gomoku
```

在交互里依次输入：

```text
做一个 Python 命令行五子棋，支持双人对战和人机对战，项目结构尽量简单
从零生成这个五子棋项目并写出可运行文件
```

然后按提示确认目标树和部署，最终看到：

```text
pico test-gomoku >
```

这就表示 demo 已经跑完并进入交互模式。

## 8. 当前启动页验收点

PepaPico 启动后应先显示 fastfetch 风格双栏启动卡：

1. 左侧是真彩 ASCII 风格的 PepaPico 佩奇资产。
2. 右侧显示 workspace、runtime、platform、surface、mascot、search、guard 等摘要。
3. 启动卡结束后继续进入 Provider 检测、工作区恢复和 REPL，不应改变原启动流程。

快速验证：

```powershell
npm run pico -- test-gomoku
```

看到 `pico test-gomoku >` 即表示启动页和恢复流程都通过。

## 9. OpenClaw 办公知识助手演示转向

如果下一阶段按“企业办公知识整合与分发 Agent（公开版）/ 办公场景驱动的智能知识助手”准备，建议把 demo 从五子棋项目生成切换成办公知识场景：

1. 准备一组公开样例知识：公司制度、项目资料、会议纪要、FAQ。
2. 先演示 `/scan` 和认知对齐，证明系统能理解知识目录。
3. 再演示多 Agent 拆分：检索 Agent、总结 Agent、权限检查 Agent、分发文案 Agent。
4. 最后演示命令字典和 DriftGuard，说明系统可维护、可发现、能防偏航。

赛题差距和路线记录在 `docs/competition-gap-report.md`。