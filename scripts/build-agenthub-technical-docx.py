from __future__ import annotations

from datetime import date
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION_START
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "deliverables"
ASSET_DIR = OUT_DIR / "agenthub-doc-assets"
DOCX_PATH = OUT_DIR / "AgentHub-technical-design.docx"

BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
INK = RGBColor(24, 34, 48)
MUTED = RGBColor(92, 103, 119)
GRID = "D9DEE7"
HEADER_FILL = "F2F4F7"
CALLOUT_FILL = "F4F6F9"
CONTENT_WIDTH_DXA = 9360
TABLE_INDENT_DXA = 120


def main() -> None:
    OUT_DIR.mkdir(exist_ok=True)
    ASSET_DIR.mkdir(exist_ok=True)
    diagram_path = ASSET_DIR / "agenthub-architecture.png"
    create_architecture_diagram(diagram_path)

    doc = Document()
    configure_document(doc)
    add_masthead(doc)
    add_overview(doc)
    add_architecture(doc, diagram_path)
    add_module_map(doc)
    add_api_surface(doc)
    add_orchestration(doc)
    add_artifact_pipeline(doc)
    add_ui_images(doc)
    add_packaging_and_verification(doc)
    add_submission_materials(doc)
    doc.save(DOCX_PATH)
    print(DOCX_PATH)


def configure_document(doc: Document) -> None:
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    styles = doc.styles
    normal = styles["Normal"]
    set_style_font(normal, "Calibri", 11, RGBColor(0, 0, 0))
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.1

    for name, size, color, before, after in [
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, DARK_BLUE, 8, 4),
    ]:
        style = styles[name]
        set_style_font(style, "Calibri", size, color)
        style.font.bold = True
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    for list_style_name in ["List Bullet", "List Number"]:
        style = styles[list_style_name]
        set_style_font(style, "Calibri", 11, RGBColor(0, 0, 0))
        style.paragraph_format.space_after = Pt(8)
        style.paragraph_format.line_spacing = 1.167
        style.paragraph_format.left_indent = Inches(0.5)
        style.paragraph_format.first_line_indent = Inches(-0.25)

    header = section.header.paragraphs[0]
    header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    set_paragraph_spacing(header, 0, 0)
    run = header.add_run("AgentHub 技术文档 | Byte_cp / Pepa Code Shell")
    set_run_font(run, size=9, color=MUTED)

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    set_paragraph_spacing(footer, 0, 0)
    run = footer.add_run("本地交付版 | 2026-06-09")
    set_run_font(run, size=9, color=MUTED)


def add_masthead(doc: Document) -> None:
    add_spacer(doc, 8)
    title = doc.add_paragraph()
    set_paragraph_spacing(title, 0, 4)
    run = title.add_run("AgentHub 多 Agent 协作平台技术文档")
    set_run_font(run, size=23, color=RGBColor(0, 0, 0), bold=True)

    subtitle = doc.add_paragraph()
    set_paragraph_spacing(subtitle, 0, 14)
    run = subtitle.add_run("IM-first multi-agent workspace / Web + Desktop + Android APK")
    set_run_font(run, size=13.5, color=RGBColor(55, 55, 55))

    rows = [
        ("项目", "Byte_cp / Pepa Code Shell / AgentHub"),
        ("交付形态", "Web IM 工作台、Electron 桌面端、AgentHub Mobile Android APK、动态源码包与静态站点包"),
        ("主要入口", "npm run agenthub:web；桌面端顶部 AgentHub 按钮；release/win-unpacked/Pepa Code Shell.exe"),
        ("验收命令", "npm run agenthub:verify；npm run package:dir；npm run package:win"),
        ("文档日期", "2026-06-09"),
    ]
    for label, value in rows:
        p = doc.add_paragraph()
        set_paragraph_spacing(p, 0, 2)
        label_run = p.add_run(f"{label}: ")
        set_run_font(label_run, size=11, bold=True)
        value_run = p.add_run(value)
        set_run_font(value_run, size=11)

    rule = doc.add_paragraph()
    add_bottom_border(rule, "2E74B5", 12)
    set_paragraph_spacing(rule, 10, 12)

    add_callout(
        doc,
        "结论",
        "AgentHub 已具备可本地演示、可桌面启动、可安装 Android APK、可下载源码包、可验证测试链路的完整代码交付形态。本次补齐后，桌面打包版会在 Electron 主进程内启动 AgentHub 后端，并随包携带 Web 前端资源；移动端通过内置公网同步服务地址完成账号登录与会话同步。",
    )


def add_overview(doc: Document) -> None:
    doc.add_heading("1. 项目定位", level=1)
    add_body(
        doc,
        "AgentHub 是叠加在 PepaPico/ByteOS 底座之上的 IM-first 多 Agent 协作平台。它把 Claude Code、Codex、OpenCode 和自建 Agent 抽象成联系人，让用户通过单聊、群聊和 @mention 完成任务分派，并在聊天流中直接查看代码、Diff、网页预览、部署状态、文档和 PPT 等产物。",
    )
    bullets = [
        "产品侧重点是“像即时通讯一样组织 AI 协作”，降低多 Agent 调度的理解成本。",
        "工程侧重点是“本地可运行、可验证、可打包”，让 Web、桌面端、Android 移动端和发布材料形成闭环。",
        "Demo 默认使用 scripted adapter 保证稳定；环境变量可切换到真实外部 CLI 进程。",
    ]
    for item in bullets:
        add_list_item(doc, item)

    add_callout(
        doc,
        "当前收尾状态",
        "代码侧已包含 Web 工作台、HTTP API、Orchestrator、JSON Store、桌面入口、发布包脚本和自动化验收。剩余外部事项主要是 GitHub/平台上传、飞书或比赛表单材料提交，以及用户自行录制 Demo 视频。",
    )


def add_architecture(doc: Document, diagram_path: Path) -> None:
    doc.add_heading("2. 架构概览", level=1)
    add_figure(doc, diagram_path, "图 1 AgentHub 运行时架构：IM 前端、HTTP API、状态仓库、调度器、Adapter 与发布包出口。", width=6.25)
    add_body(
        doc,
        "系统由 Web UI、AgentHub HTTP API、JSON Store、Orchestrator、Adapter 层和 Electron 桌面壳组成。Web UI 负责 IM 工作台、Artifact Inspector 和移动审批队列；HTTP API 负责状态、会话、消息、Agent 创建、Diff 应用和部署预览；Orchestrator 负责 mention 解析、自动分派、并行执行、降级和汇总。",
    )
    add_numbered(doc, "用户在 Web 或 Electron 窗口中创建单聊/群聊，并选择或 @ 提及目标 Agent。")
    add_numbered(doc, "HTTP API 写入用户消息，调用 Orchestrator 构造运行上下文。")
    add_numbered(doc, "Orchestrator 并行调用内置或外部 Adapter，收集文本回复和 artifacts。")
    add_numbered(doc, "Store 持久化会话、消息、联系人和 artifact 版本，前端刷新聊天流和 Inspector。")
    add_numbered(doc, "部署动作生成本地预览、静态站点包、Dockerfile recipe 和源码 ZIP 下载入口。")


def add_module_map(doc: Document) -> None:
    doc.add_heading("3. 核心模块", level=1)
    rows = [
        ("src/agenthub/types.ts", "定义 Contact、Conversation、Message、Artifact、Adapter、RunResult 等核心契约。"),
        ("src/agenthub/store.ts", "JSON 状态仓库，负责 contacts、conversations、messages 的持久化、pin、archive、search 和 artifact version。"),
        ("src/agenthub/adapters.ts", "内置 Claude Code、Codex、OpenCode scripted adapter，自建 Agent adapter，以及可选外部进程 adapter。"),
        ("src/agenthub/orchestrator.ts", "群聊调度核心，处理 @mention、关键词自动分派、并行执行、失败降级、汇总和冲突提示。"),
        ("src/agenthub-web.ts", "本地 HTTP server，提供 Web 静态资源、JSON API、部署预览和源码/静态站点打包下载。"),
        ("src/agenthub/web/*", "无构建依赖的浏览器端 IM 工作台、Artifact Inspector、移动审批队列和响应式布局。"),
        ("src/pepa-ui.ts", "Electron 主进程，提供 Pepa Code Shell 桌面壳和 AgentHub 独立窗口入口。"),
        ("scripts/build-electron.mjs", "打包 Electron 主进程，并复制桌面 UI、资源和 AgentHub Web 静态文件。"),
    ]
    add_table(doc, ["模块", "职责"], rows, [2600, 6760])


def add_api_surface(doc: Document) -> None:
    doc.add_heading("4. API 与数据面", level=1)
    rows = [
        ("GET /api/state", "读取完整状态快照，供 Web 工作台初始化和刷新。"),
        ("POST /api/conversations", "创建单聊或群聊，可指定 Agent 列表。"),
        ("POST /api/agents", "创建用户自建 Agent，并写入统一联系人列表。"),
        ("POST /api/messages", "提交用户消息，触发 Orchestrator 调度并返回 Agent 结果。"),
        ("POST /api/mobile/login", "移动端账号登录/同步入口，返回桌面端用户资料、授权信息、项目名、联系人和会话摘要。"),
        ("GET /api/mobile/home", "移动端首页刷新入口，按账号返回 profile、contacts、conversations、state 与同步时间。"),
        ("POST /api/apply-diff", "将 Diff 内容写入 .agenthub/applied-diffs，并在聊天流追加状态 artifact。"),
        ("POST /api/deploy", "追加 OpenCode 部署任务，生成部署预览和发布包相关 artifacts。"),
        ("GET /agenthub-preview", "返回本地静态部署预览页，可作为 iframe 或浏览器预览入口。"),
        ("GET /api/source-package.zip", "动态生成源码 ZIP，包含 AgentHub 核心代码、验收脚本和交付文档。"),
        ("GET /api/static-site.zip", "生成可独立托管的静态站点包。"),
        ("GET /api/container-recipe.Dockerfile", "输出 nginx 静态站点镜像构建 recipe。"),
    ]
    add_table(doc, ["接口", "用途"], rows, [3000, 6360])

    doc.add_heading("数据模型要点", level=2)
    for item in [
        "AgentHubContact 保存平台、名称、头像、能力标签、system prompt 和工具集。",
        "AgentHubConversation 保存模式、Agent 列表、置顶、归档、pin 消息和 artifact 版本信息。",
        "AgentHubMessage 保存角色、发送者、正文、mentions、quote、artifacts 和运行状态。",
        "AgentHubArtifact 覆盖 code、diff、image、web-preview、file、document、ppt、deployment、status 等类型。",
    ]:
        add_list_item(doc, item)


def add_orchestration(doc: Document) -> None:
    doc.add_heading("5. 调度与 Adapter 契约", level=1)
    add_body(
        doc,
        "AgentHub 的调度逻辑优先尊重显式 @mention；没有 mention 时，根据关键词把 UI/IM/preview 任务派给 Claude Code，把 code/diff/test 任务派给 Codex，把 deploy/workflow/url 任务派给 OpenCode。群聊下多 Agent 使用 Promise.all 并行执行，任何单个 Adapter 失败都会被捕获并转化为 failed status artifact，避免 Demo 中断。",
    )
    rows = [
        ("单聊路由", "固定发送给 conversation 的第一个 Agent。"),
        ("群聊 @mention", "解析 @Claude Code、@Codex、@OpenCode 或 @agent-id。"),
        ("自动分派", "按关键词选择最相关的 Agent；无匹配时回退到前三个 Agent。"),
        ("失败降级", "外部命令失败或超时后返回可见状态 artifact。"),
        ("冲突提示", "多个 Diff artifact 会生成代码冲突处理 status，提醒先预览再应用。"),
    ]
    add_table(doc, ["机制", "说明"], rows, [2200, 7160])

    doc.add_heading("外部 CLI 接入", level=2)
    for item in [
        "AGENTHUB_CLAUDE_CODE_COMMAND",
        "AGENTHUB_CODEX_COMMAND",
        "AGENTHUB_OPENCODE_COMMAND",
        "AGENTHUB_AGENT_TIMEOUT_MS",
    ]:
        add_list_item(doc, item)
    add_body(doc, "启用后，AgentHub 会把消息、历史和联系人上下文序列化为 JSON 写入命令 stdin；stdout 可返回纯文本，也可返回包含 text 和 artifacts 的 JSON。")


def add_artifact_pipeline(doc: Document) -> None:
    doc.add_heading("6. Artifact 闭环", level=1)
    add_body(
        doc,
        "Artifact 是 AgentHub 的核心演示证据。每条 Agent 回复可携带多个 artifact，前端用 Inspector 渲染不同类型，并提供全屏、复制、版本保存、版本历史、恢复历史版本和选中文本回引聊天等动作。",
    )
    for item in [
        "代码与 Diff：展示代码块、补丁内容、复制和安全应用记录。",
        "网页预览：通过 /agenthub-preview 或 artifact URL 在 iframe 中查看。",
        "文档与 PPT：以结构化预览卡展示文档提纲和幻灯片要点。",
        "部署与文件：展示 preview URL、静态站点包、Dockerfile recipe 和源码 ZIP。",
        "移动审批：小屏下从当前会话 artifact 派生待审批项，覆盖 Diff 应用和部署确认。",
    ]:
        add_list_item(doc, item)


def add_ui_images(doc: Document) -> None:
    doc.add_page_break()
    doc.add_heading("7. 界面与交互配图", level=1)
    images = [
        (ROOT / ".agenthub" / "agenthub-browser-verify.png", "图 2 Web IM 工作台：联系人、群聊、并行 Agent 窗口和 Artifact Inspector。", 6.25),
        (ROOT / ".agenthub" / "screenshots" / "agenthub-desktop.png", "图 3 Electron 桌面端：Pepa Code Shell 内的 AgentHub 入口和独立工作窗口。", 6.25),
        (ROOT / ".agenthub" / "screenshots" / "agenthub-mobile.png", "图 4 移动端审批视图：小屏下保留聊天、审批和产物预览的核心动作。", 3.1),
        (ROOT / "deliverables" / "agenthub-doc-assets" / "agenthub-mobile-sync-success.jpg", "图 5 手机端离线同步码导入成功：原生聊天详情已渲染桌面端同步时刻的用户消息、Agent 回复与 artifact 数量。", 3.1),
    ]
    for path, caption, width in images:
        if path.exists():
            add_figure(doc, path, caption, width=width)
        else:
            add_body(doc, f"缺少配图：{path}")


def add_packaging_and_verification(doc: Document) -> None:
    doc.add_heading("8. 桌面、移动打包与验收", level=1)
    add_body(
        doc,
        "桌面版使用 Electron 打包。AgentHub 后端现在由 Electron 主进程内直接启动，不依赖打包后再寻找源码树里的 src/agenthub-web.ts；Web 静态资源会复制到 dist-electron/agenthub/web，状态文件写入 app.getPath('userData')/agenthub。",
    )
    add_body(
        doc,
        "Android 移动端位于 mobile/android-agenthub，采用“原生首页 + Web 聊天详情”的结构。APK 不要求用户填写模拟器地址或电脑局域网 IP；正式构建时通过 AGENTHUB_SYNC_URL 内置公网 HTTPS 同步服务地址。实际跨地域使用前，需要先部署 AgentHub Web/API 到公网 HTTPS 地址，并用该地址重新构建 APK；未设置时构建脚本使用示例占位地址。移动端打开后先展示账号登录/同步页，用户输入账号后调用 /api/mobile/login，同步电脑端用户资料、项目名、授权信息、Agent 联系人与会话摘要；登录后的微信式首页通过 /api/mobile/home 刷新多条 Agent 会话，右上角 + 可新建 Agent 群聊或单聊。点击会话后加载同一套响应式 Web 工作台，并通过 ?conversation=<id>&mobile=1 定位到所选聊天，覆盖 IM 聊天、Agent 选择、移动审批队列、Diff 应用确认、部署确认、artifact 预览和发布包下载；源码 zip、静态站点 zip、Dockerfile recipe 等文件下载会从 WebView 调起系统浏览器处理。",
    )
    add_body(
        doc,
        "当前交付版同时保留三条同步路径：公网同步服务预留、同 WiFi/LAN 自动发现与手动 IP、离线同步码快照。离线同步码是当前最稳定的演示路径：桌面端生成 AGENTHUB_SYNC_V1 同步码并复制到剪贴板，手机端通过 Import Sync Code 导入后，会在原生界面渲染同步时刻的会话列表、聊天消息和 artifact 数量。该方式属于快照同步；同步后电脑端新增消息需要重新生成并导入同步码。若要做到微信式实时双端更新，需要部署公网 HTTPS AgentHub 服务并在构建 APK 时配置 AGENTHUB_SYNC_URL。",
    )
    rows = [
        ("npm run build", "TypeScript 类型检查。"),
        ("npm run test:agenthub:web", "启动隔离 Web server，验收 HTML/CSS/API、群聊调度、Diff 应用、部署预览和源码包。"),
        ("npm run test:agenthub:desktop", "验收 Electron AgentHub IPC、桌面按钮、通知、内置后端和打包资源复制。"),
        ("npm run test:agenthub:mobile", "验收 Android 工程、内置云同步地址、微信式会话首页、WebView 能力和移动审批覆盖。"),
        ("npm run agenthub:verify", "串联核心 AgentHub 验收、Web、桌面、移动端、文档、发布包、Demo 和浏览器端 JS check。"),
        ("npm run desktop:build", "生成 dist-electron 桌面主进程 bundle 和静态资源。"),
        ("npm run package:dir", "生成可直接运行的 release/win-unpacked 桌面应用目录。"),
        ("npm run package:win", "生成 Windows NSIS 安装包。"),
        ("npm run mobile:android:apk", "生成 deliverables/AgentHub-Mobile-release.apk。"),
    ]
    add_table(doc, ["命令", "验证内容"], rows, [2800, 6560])


def add_submission_materials(doc: Document) -> None:
    doc.add_heading("9. 最终提交材料清单", level=1)
    add_body(doc, "平台上传或比赛提交时，建议整理以下材料。用户已说明视频可自行录制，因此本地交付重点是代码、文档和可运行应用包。")
    rows = [
        ("代码仓库", "GitHub 仓库地址；推送后确认 AgentHub Verify workflow 通过。"),
        ("技术文档", "deliverables/AgentHub-technical-design.docx，本文件，包含架构、模块、API、调度、打包和配图。"),
        ("产品/提交说明", "docs/agenthub-submission-overview.md、docs/agenthub-product-design.md、docs/agenthub-final-audit.md。"),
        ("可运行 Demo", "npm run agenthub:web 或桌面端 release/win-unpacked/Pepa Code Shell.exe。"),
        ("Android 安装包", "deliverables/AgentHub-Mobile-release.apk；用于移动端演示账号登录、微信式会话首页、右上角新建聊天、离线同步码导入和响应式聊天详情。"),
        ("移动端使用说明", "docs/agenthub-mobile-app-guide.md；说明账号同步、会话列表、新建聊天、同 WiFi/LAN、离线同步码、公网同步服务配置和常见问题。"),
        ("发布包", ".agenthub/agenthub-source-package.zip 或 /api/source-package.zip；静态站点包和 Dockerfile recipe 可作为补充。"),
        ("演示视频", "按 docs/agenthub-demo-script.md 录制 3-10 分钟，展示群聊、产物、移动审批、部署和桌面端。"),
    ]
    add_table(doc, ["材料", "说明"], rows, [2400, 6960])


def create_architecture_diagram(path: Path) -> None:
    width, height = 1800, 1050
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    font = load_font(34)
    small = load_font(26)
    title = load_font(48)

    draw.rectangle((0, 0, width, height), fill="#F7F9FC")
    draw.text((70, 52), "AgentHub Architecture", font=title, fill="#0B2545")
    draw.text((70, 115), "Web + Electron desktop + Android mobile sync + Agent orchestration", font=small, fill="#5C6777")

    boxes = [
        ("Web IM Workspace", "Single/group chat, @mentions, artifacts", (90, 210, 470, 380), "#E8F3FF"),
        ("Electron Desktop", "Pepa Code Shell AgentHub entry", (90, 480, 470, 650), "#EAF7F1"),
        ("HTTP API", "state, messages, agents, deploy, packages", (650, 345, 1110, 515), "#FFFFFF"),
        ("JSON Store", "contacts, conversations, messages, versions", (650, 610, 1110, 780), "#FFF9E8"),
        ("Orchestrator", "routing, parallel run, fallback, summary", (1260, 220, 1710, 390), "#FFFFFF"),
        ("Adapters", "Claude Code, Codex, OpenCode, Custom", (1260, 500, 1710, 670), "#F1EDFF"),
        ("Release Outputs", "source zip, static site, Dockerfile, app", (1260, 760, 1710, 930), "#FFEFF4"),
    ]
    for title_text, body, rect, fill in boxes:
        draw.rounded_rectangle(rect, radius=24, fill=fill, outline="#B8C2D1", width=3)
        draw.text((rect[0] + 28, rect[1] + 30), title_text, font=font, fill="#182230")
        draw.text((rect[0] + 28, rect[1] + 86), body, font=small, fill="#465366")

    arrow(draw, (470, 295), (650, 410))
    arrow(draw, (470, 565), (650, 430))
    arrow(draw, (880, 515), (880, 610))
    arrow(draw, (1110, 430), (1260, 305))
    arrow(draw, (1485, 390), (1485, 500))
    arrow(draw, (1485, 670), (1485, 760))
    arrow(draw, (1260, 585), (1110, 695))
    arrow(draw, (1110, 695), (650, 695))

    image.save(path)


def arrow(draw: ImageDraw.ImageDraw, start: tuple[int, int], end: tuple[int, int]) -> None:
    draw.line((start, end), fill="#2E74B5", width=5)
    x1, y1 = start
    x2, y2 = end
    dx = x2 - x1
    dy = y2 - y1
    length = max((dx * dx + dy * dy) ** 0.5, 1)
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    size = 20
    p1 = (x2, y2)
    p2 = (x2 - ux * size + px * size * 0.55, y2 - uy * size + py * size * 0.55)
    p3 = (x2 - ux * size - px * size * 0.55, y2 - uy * size - py * size * 0.55)
    draw.polygon([p1, p2, p3], fill="#2E74B5")


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in [
        Path("C:/Windows/Fonts/segoeui.ttf"),
        Path("C:/Windows/Fonts/msyh.ttc"),
        Path("C:/Windows/Fonts/arial.ttf"),
    ]:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def add_body(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    set_paragraph_spacing(p, 0, 6)
    run = p.add_run(text)
    set_run_font(run, size=11, color=RGBColor(0, 0, 0))


def add_list_item(doc: Document, text: str) -> None:
    p = doc.add_paragraph(style="List Bullet")
    run = p.add_run(text)
    set_run_font(run, size=11)


def add_numbered(doc: Document, text: str) -> None:
    p = doc.add_paragraph(style="List Number")
    run = p.add_run(text)
    set_run_font(run, size=11)


def add_callout(doc: Document, label: str, text: str) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.autofit = False
    set_table_geometry(table, [CONTENT_WIDTH_DXA])
    cell = table.cell(0, 0)
    set_cell_shading(cell, CALLOUT_FILL)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    p = cell.paragraphs[0]
    set_paragraph_spacing(p, 0, 2)
    label_run = p.add_run(f"{label}: ")
    set_run_font(label_run, size=10.5, color=DARK_BLUE, bold=True)
    body_run = p.add_run(text)
    set_run_font(body_run, size=10.5, color=INK)
    doc.add_paragraph()


def add_table(doc: Document, headers: list[str], rows: list[tuple[str, ...]], widths: list[int]) -> None:
    table = doc.add_table(rows=1, cols=len(headers))
    table.autofit = False
    set_table_geometry(table, widths)
    header_cells = table.rows[0].cells
    for index, header in enumerate(headers):
        cell = header_cells[index]
        set_cell_shading(cell, HEADER_FILL)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        set_paragraph_spacing(p, 0, 0)
        run = p.add_run(header)
        set_run_font(run, size=10.5, color=INK, bold=True)
    for row in rows:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cell = cells[index]
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            set_paragraph_spacing(p, 0, 0)
            run = p.add_run(value)
            set_run_font(run, size=10)
    set_table_geometry(table, widths)
    after = doc.add_paragraph()
    set_paragraph_spacing(after, 2, 8)


def add_figure(doc: Document, path: Path, caption: str, width: float) -> None:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    run.add_picture(str(path), width=Inches(width))
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(cap, 0, 10)
    cap_run = cap.add_run(caption)
    set_run_font(cap_run, size=9.5, color=MUTED, italic=True)


def set_style_font(style, name: str, size: int, color: RGBColor) -> None:
    style.font.name = name
    style.font.size = Pt(size)
    style.font.color.rgb = color
    rpr = style.element.get_or_add_rPr()
    rfonts = rpr.rFonts
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), name)
    rfonts.set(qn("w:hAnsi"), name)
    rfonts.set(qn("w:eastAsia"), "Microsoft YaHei")


def set_run_font(run, name: str = "Calibri", size: float | None = None, color: RGBColor | None = None, bold: bool | None = None, italic: bool | None = None) -> None:
    run.font.name = name
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:hAnsi"), name)
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), "Microsoft YaHei")
    if size is not None:
        run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = color
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_paragraph_spacing(paragraph, before: float, after: float) -> None:
    paragraph.paragraph_format.space_before = Pt(before)
    paragraph.paragraph_format.space_after = Pt(after)
    paragraph.paragraph_format.line_spacing = 1.1


def add_spacer(doc: Document, points: float) -> None:
    p = doc.add_paragraph()
    set_paragraph_spacing(p, points, 0)


def add_bottom_border(paragraph, color: str, size: int) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    pbdr = ppr.find(qn("w:pBdr"))
    if pbdr is None:
        pbdr = OxmlElement("w:pBdr")
        ppr.append(pbdr)
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), color)
    pbdr.append(bottom)


def set_table_geometry(table, widths: list[int]) -> None:
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    remove_children(tbl_pr, "w:tblW")
    tbl_w = OxmlElement("w:tblW")
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_pr.append(tbl_w)

    remove_children(tbl_pr, "w:tblInd")
    tbl_ind = OxmlElement("w:tblInd")
    tbl_ind.set(qn("w:w"), str(TABLE_INDENT_DXA))
    tbl_ind.set(qn("w:type"), "dxa")
    tbl_pr.append(tbl_ind)

    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)

    borders = OxmlElement("w:tblBorders")
    for edge in ["top", "left", "bottom", "right", "insideH", "insideV"]:
        element = OxmlElement(f"w:{edge}")
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), "4")
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), GRID)
        borders.append(element)
    remove_children(tbl_pr, "w:tblBorders")
    tbl_pr.append(borders)

    remove_children(tbl, "w:tblGrid")
    grid = OxmlElement("w:tblGrid")
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    tbl.insert(0, grid)

    for row in table.rows:
        for index, cell in enumerate(row.cells):
            set_cell_width(cell, widths[index])
            set_cell_margins(cell, top=80, bottom=80, start=120, end=120)


def set_cell_width(cell, width: int) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    remove_children(tc_pr, "w:tcW")
    tc_w = OxmlElement("w:tcW")
    tc_w.set(qn("w:w"), str(width))
    tc_w.set(qn("w:type"), "dxa")
    tc_pr.append(tc_w)


def set_cell_margins(cell, top: int, bottom: int, start: int, end: int) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    remove_children(tc_pr, "w:tcMar")
    tc_mar = OxmlElement("w:tcMar")
    for name, value in [("top", top), ("bottom", bottom), ("start", start), ("end", end)]:
        element = OxmlElement(f"w:{name}")
        element.set(qn("w:w"), str(value))
        element.set(qn("w:type"), "dxa")
        tc_mar.append(element)
    tc_pr.append(tc_mar)


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    remove_children(tc_pr, "w:shd")
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def remove_children(element, tag: str) -> None:
    for child in list(element):
        if child.tag == qn(tag):
            element.remove(child)


if __name__ == "__main__":
    main()
