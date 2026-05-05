# Pepa Terminal GUI

Pepa Terminal GUI 是 PepaPico 的第二入口形态：保留本地 terminal 运行方式，但用 Ink 渲染出三栏 GUI，而不是传统逐行 REPL。

## 启动

```powershell
npm run gui
```

指定项目路径：

```powershell
npm run gui -- --project D:\path\to\project
```

非交互式检查：

```powershell
npm run gui -- --check
```

## 界面结构

- 左侧：WorkTree 摘要、当前 node session、session history 入口。
- 中间：对话迭代记录。每一轮 turn 都显示时间戳、模式、模型、turn ref，并在末尾提供 `还原检查点` / `fork` 操作。
- 右侧：`agent` / `ask` / `plan` 模式、模型、thinking 深度、附件队列。
- 底部：消息输入框；附件模式下可直接拖入或粘贴本地文件路径。

## 快捷键

- `1` / `2` / `3`：切换 `agent` / `ask` / `plan`。
- `m`：切换下一个模型。
- `t`：切换 thinking 深度：`off` / `low` / `medium` / `high`。
- `a`：进入附件路径输入；终端里拖入文件通常会粘贴路径。
- `x`：清空待发送附件。
- `n`：创建当前节点的新 session。
- `up` / `down`：选择对话 turn。
- `r`：还原所选 turn 的检查点。
- `f`：从所选 turn fork 新分支。
- `q`：输入框为空时退出。

## 命令式引用

每轮交互都会生成类似下面的 turn ref：

```text
Byte_cp@main/b0#01
```

也可以直接输入命令：

```text
/fork Byte_cp@main/b0#01 try-other-way
/restore Byte_cp@main/b0#01
/attach ./docs/example.md
/session new ui-design
/mode plan
```

当前版本的 restore 只还原该 agent session 的对话上下文；文件级回退和 WorkTree 控制面回退会在后续 checkpoint 层继续扩展。