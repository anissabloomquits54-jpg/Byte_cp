# AgentHub Mobile App 使用说明

## 当前交付形态

AgentHub Mobile 是 Android 原生客户端，首页参考微信聊天主界面：顶部显示 AgentHub，右上角 `+` 可新建 Agent 群聊或单聊，中间以多行会话卡片展示电脑端同步过来的 Agent 对话，底部提供“消息 / Agent / 我的”三个可视化入口。

当前 APK 同时保留三种同步路径：

- 公网同步：通过 `AGENTHUB_SYNC_URL` 内置 HTTPS AgentHub 服务地址，适合后续真实跨地点实时同步。
- 同 Wi-Fi/LAN 同步：电脑端启动本地 AgentHub Mobile Sync 服务，手机端自动扫描或手动输入电脑 IP。该方式会受到 Windows 防火墙、公共 Wi-Fi、手机热点客户端隔离影响。
- 离线同步码：电脑端生成 `AGENTHUB_SYNC_V1:...` 同步码，手机端导入后即可查看同步时刻的电脑端会话和消息快照。该方式不依赖 Wi-Fi、防火墙或公网服务器，是当前交付版最稳定的演示方式。

## 推荐演示流程

1. 电脑端安装并打开 `Pepa Code Shell`。
2. 点击顶部 `手机同步地址`。
3. 在弹窗中点击 `同步码`，复制离线同步码。
4. 将同步码发送到手机，例如微信文件传输助手、QQ 或剪贴板工具。
5. 手机安装 `deliverables/AgentHub-Mobile-release.apk`。
6. 在登录页点击 `Import Sync Code`，粘贴同步码并导入。
7. 如果已经进入主页，可点击主页顶部 `Import`，重新导入新的同步码。
8. 导入后点击任意会话，手机端会直接展示同步码快照中的电脑端聊天消息和 artifact 数量。

## 实时更新说明

离线同步码是“快照同步”，导入时手机端内容会与电脑端一致；导入后电脑端再发送新消息，手机端不会自动实时更新。需要更新时，在电脑端重新点击 `同步码` 生成新码，然后在手机端点击 `Import` 或 `Refresh` 导入新同步码。

如果需要像微信一样自动实时同步，必须部署一个公网 AgentHub 同步服务，让电脑端和手机端都连接同一个 HTTPS 服务。代码已经保留 `AGENTHUB_SYNC_URL` 构建入口，后续可接入 Supabase、Cloudflare Workers、Render 或自建服务器。

## 测试账号

测试版 APK 支持在登录页输入 `000` 直接进入本地演示主页。该模式不会请求网络，也不会使用同步码，适合临时检查 UI、底部 Tab、右上角新建聊天和原生会话列表。

## 构建 APK

```powershell
npm run mobile:android:apk
```

生成产物：

```text
deliverables/AgentHub-Mobile-release.apk
AgentHub-Mobile-release.apk
```

## 验收命令

```powershell
npm run test:agenthub:mobile
npm run agenthub:verify
```

## 移动端同步成功截图

截图文件：

```text
deliverables/agenthub-doc-assets/agenthub-mobile-sync-success.jpg
```

该截图展示了手机端通过同步码成功导入电脑端会话后，进入“新的 Agent 群聊”并查看 User、Claude Code、Codex、Orchestrator 消息和 artifact 数量的效果。
