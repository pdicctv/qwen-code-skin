[简体中文](README.md) | [English](README_EN.md)

<img width="1920" height="1088" alt="QwenCode桌面换肤海报" src="docs/images/poster.png" />

# 千问大小姐 · Qwen Code 桌面换肤

把 [NanmiCoder/qwen-skin-plugin](https://github.com/NanmiCoder/qwen-skin-plugin)（千问桌面皮肤插件，`.qianwen-skins` v1.1.0）的 7 套主题素材，移植成 **官方 Qwen Code Desktop 0.35.0（Windows）** 的桌面皮肤。

官方 Qwen Code Desktop 仓库：[QwenLM/qwen-code](https://github.com/QwenLM/qwen-code)；安装包下载：[Qwen Code Desktop 最新版](https://github.com/QwenLM/qwen-code/releases/tag/desktop-latest)。

> 非官方项目，与 Qwen / 阿里巴巴无隶属关系。它会本地修改 Qwen Code Desktop 的 Web Shell 资源，升级 Qwen Code 后可能需要重新安装；内置 `uninstall.ps1` 可恢复官方外观。

## v2.0.3 更新摘要

- **皮肤按钮**：可拖动、锁定（悬停时右上角显示小锁图标）、一键还原位置；「还原位置」、`Ctrl + Alt + R` 和「恢复默认参数」都会回到 **v2.0.0 的左下角位置**（`left: 66px` / `bottom: 22px`）。
- **紧凑模式**：面板「动效与视觉精调」→「皮肤按钮」支持 `跟随宿主` / `始终紧凑` / `始终标准`，切回原版外观后也生效。
- **DIY 与提示词**：DIY 图片缺失或解码失败时自动使用通用图片；中英文 AI 制作提示词加入执行契约与更完整的自检。
- **安装器与发布**：安装器支持在线获取最新稳定版（校验 SHA-256，下载中可关闭取消）；新增 GitHub Actions 自动测试、构建和草稿 Release 工作流。

## 现在怎么用

- 点 Qwen Code 左下角的 **「皮肤」** 圆形头像按钮（或按默认 `Ctrl + Shift + K`）打开换肤面板。v2.0.3 起按钮可拖动、可锁定，也可一键还原到 v2.0.0 的左下角位置。
- 7 套主题：帘影流光、青花星穹、云间茶会、赛博霓虹、落樱书阁、墨韵宣纸、暖金夜读。壁纸、开场立绘、Q 版头像和 Q 版 / 正比立绘均来自千问皮肤插件原素材；配色、角标、欢迎语、开场文案和挂件台词也取自原主题。左下角「皮肤」按钮的圆形头像现在正确显示当前主题的 Q 版立绘（修复了之前回退成壁纸裁切的问题）。宽幅开场图（帘影流光、青花星穹）改为全屏铺满并渐隐融入文案，不再显示为矩形卡片；开场标题不换行，底部跳过提示移回屏内。
- 默认使用第一套「帘影流光」；点一套卡片立即换装，**当前选择会自动记住**（浏览器 Cookie，Qwen Code 每次重启换端口也不会丢）。
- 面板右下角 **「切回原版外观」** 立即还原官方 UI；「皮肤」按钮会保留（若开启了「隐藏皮肤按钮」，切换后仍保持隐藏，用左侧 ✿ 图标或默认 `Ctrl + Shift + K` 重新开启）。
- `Esc` 关闭面板。默认 `Ctrl + Shift + K` 可随时重新打开（可在「快捷键绑定」中改键）。
- **快捷键绑定**：默认 `Ctrl + Shift + K` 换肤面板、`Ctrl + Shift + H` 隐藏 / 显示界面、`Ctrl + Shift + ~` 隐藏 / 显示 ✿（需先开启「隐藏皮肤按钮」）、`Ctrl + Alt + R` 还原皮肤按钮位置。面板底部「快捷键绑定」可逐项点击重绑：任意按键组合都可以（Shift 组合、带或不带 Ctrl/Alt/Win；被 Windows 系统占用的组合可能无法生效）；与其它动作重复也允许保存，按下时会同时触发所有匹配的动作并给出提示；录制时按 `Esc` 取消。也可「恢复默认快捷键」；自定义键位会被记住。

<img width="1190" height="253" alt="快捷键绑定面板" src="docs/images/keyboard-shortcuts.png" />

- `Ctrl + Shift + 0` 是千问插件原快捷键，在 Qwen Code 的 WebView2 里会被浏览器截走，所以这边不承诺该键；请用面板里的「切回原版外观」按钮。
- **隐藏界面（专注模式）**：展开面板底部的「动效与视觉精调」→ 勾选「隐藏界面（专注模式）」（默认 `Ctrl + Shift + H`，可在「快捷键绑定」里改；设置项旁也标有该快捷键）。会隐藏 Qwen Code 主界面，只留下壁纸、落瓣、左下角「皮肤」按钮（隐藏了则显示 ✿ 图标）和底部提示。底部提示里的「显示 UI」按钮，或再按一次相同的快捷键，即可恢复。这个设置只在千问大小姐皮肤面板中，**不修改 Qwen Code 原生设置页**。
- **隐藏「皮肤」按钮**：同一排开关里的「隐藏左下角『皮肤』按钮」可以把左下角按钮收起来，让壁纸完全无遮挡。收起后左侧图标栏里（设置齿轮的正上方）会显示一个 **✿** 小图标（不再带「皮肤」文字），点它即可打开换肤面板；按面板快捷键（默认 `Ctrl + Shift + K`）也可以，重新取消勾选即可恢复按钮。偏好会记住，切回原版外观后该按钮也保持隐藏。开启「隐藏皮肤按钮」后，按默认 **`Ctrl + Shift + ~`**（可在「快捷键绑定」中修改）可以把这枚 ✿ 也隐藏 / 恢复，勾选后设置项旁会出现这条小贴士；状态会记住（隐藏后仍可用面板快捷键打开面板；关闭「隐藏皮肤按钮」时该快捷键不触发）。

- **皮肤按钮紧凑模式**：展开面板底部的「动效与视觉精调」→「皮肤按钮」，可以把紧凑模式设为 `跟随宿主`（默认，沿用宿主紧凑侧栏自动收成圆形头像的规则）、`始终紧凑`（桌面端也保持圆形头像）或 `始终标准`（宿主紧凑时仍保留带「皮肤」文字的胶囊）。紧凑模式直接作用于皮肤按钮，切回原版外观后仍然生效。
- **皮肤按钮拖动、锁定与还原**：按住皮肤按钮拖动即可移动，位置会被记住，拖完不会误触打开面板；窗口缩小或缩放后会限制在可视范围内。鼠标移到按钮上时，右上角会显示一个小锁图标，点一下即可锁定，再点一下解锁，鼠标移开后图标收起；也可以在面板里勾选「锁定皮肤按钮位置」或点「还原位置」，或按默认 `Ctrl + Alt + R`（可在「快捷键绑定」中修改）一键还原位置。锁定后不能再拖动（仍可点击打开面板）；「还原位置」会回到 v2.0.0 的左下角位置。「恢复默认参数」也会一并重置紧凑模式、锁定与位置。

<img width="1176" height="433" alt="主题" src="docs/images/themes.png" />

- **DIY 自定义皮肤包**：面板顶部「自定义与外部皮肤包（DIY）」现在提供三个入口：`复制 AI 制作提示词`（复制生成 `.qwskin.zip` 的完整提示词，发给千问 / Claude Code / Codex / Antigravity 等任意 AI）、`↑ 导入皮肤包`（选择 `.qwskin.zip` / `.zip` / `.json`）、`粘贴 JSON`（把 AI 输出的皮肤包 JSON 粘贴到展开的文本框，点「解析并预览」或按 `Ctrl+Enter` 导入）。也可以直接把皮肤包文件拖到 DIY 区域，拖入时会出现高亮提示。导入后会自动启用并出现在主题网格中（带 `DIY ·` 角标），重启后仍可使用。自定义皮肤卡片左上角有「删除」按钮，确认后会从本地仓库移除；若删的是当前主题，会自动回退到内置主题。皮肤包里的 `defaults`（壁纸透明度、对齐、圆角等）会在切换 / 导入该主题时生效；`--ty-*` 与 `--qw-*` token 都会写入页面根元素（切换主题时会清掉上一套主题多出来的 token）。自定义皮肤保存在 `%USERPROFILE%\.qwen-code-skin\vault\`；本地仓库在 `127.0.0.1:43177`，只接受带安装令牌的 Qwen Code 页面请求。`install.ps1` 会把服务文件复制到 `%USERPROFILE%\.qwen-code-skin\server\` 并从该稳定目录启动，同时写入 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\QwenCodeSkinVault` 登录自启（所以之后移动下载仓库不影响自启动）。DIY 不可用（服务未启动或令牌失效）时面板会提示「本地皮肤仓库未连接或令牌失效」；如果页面加载时服务尚未启动，打开面板会自动重探一次并重连，无需刷新页面。

- **DIY 图片自动回退**：DIY 皮肤包缺少图片或图片解码失败时，主题卡片、壁纸与开场背景会回退到内置默认壁纸，圆形头像与看板娘会按形态回退到通用 Q 版或全身立绘，开场立绘回退到通用开场图，避免出现空白或破图；图片正确加载时仍显示原本的 DIY 素材。
- **AI 制作提示词优化**：中英文「复制 AI 制作提示词」已同步改进，加入执行契约、美术与透明底 / 手部检查、统一核心色 `#RRGGBB` 规则、更完整的打包自检与回复前质量清单。

<img width="1167" height="155" alt="DIY" src="docs/images/diy.png" />

## 界面语言（随 Qwen Code Desktop / 系统生效）

皮肤界面语言按以下优先级**自动检测**，没有（也不需要有）手动开关：

1. **Qwen Code Desktop 的界面语言**——Qwen Code 合并后的 `general.language`（对应 `/language ui` / 设置页的 Language，内置目录 `en / zh-CN / zh-TW / ru / ar`；优先级：系统设置 > 当前工作区 `.qwen/settings.json` > 用户 `~/.qwen/settings.json` > 默认 `auto`）。Desktop 的设置页通常把选择写进**工作区**设置，所以两处都会读取；`auto` / 空视为未指定。`zh*` 显示中文，其余显示英文。安装时快照进 `vault-config.js`；此后每次打开换肤面板，本地皮肤仓库会**实时重读**合并后的值，改了桌面语言后重新打开面板即生效，无需重装皮肤。
2. **系统语言**——桌面未设置 `general.language` 时，按 `navigator.language` 判定（`zh` 开头 → 中文，否则英文）。
3. 桌面与系统语言都读不到时的兜底：英文。

   <img width="580" height="146" alt="cn" src="docs/images/language-cn.png" />

   <img width="577" height="159" alt="en" src="docs/images/language-en.png" />

「复制 AI 制作提示词」按同一判定输出中 / 英版本。内置 7 套主题的名称、副标题、角标、简介、欢迎语、开场文案与挂件台词均提供英文文案（`qwen-skin.js` 的 `THEME_EN`）；DIY 皮肤包的内容按作者原文显示，不自动翻译。

## 鼠标追踪、动效与可调项

- **鼠标追踪**：移动时壁纸和柔光跟随指针做轻微 2.5D 视差漂移；沿轨迹洒下当前主题的落瓣 / 星尘 / 金箔。**没有鼠标光晕**（光晕圆已彻底移除）。
- **点击特效**：点击页面（换肤面板外）出现一道单层扩散涟漪和主题色粒子爆发。
- **环境动效**：壁纸默认 30 秒缓慢「呼吸」缩放，默认 1.035 ↔ 1.125；可在「动效与视觉精调」的「背景呼吸缩放」滑杆调节呼吸幅度（0–20%，默认 9%，对应额外放大 0.09；0% 时保持静态基准 1.035），也可用「背景呼吸速度」滑杆调节呼吸速度（0.2–3.0×，默认 1.0×，周期 = 30 秒 ÷ 速度倍数）。极光 7.5 秒脉动；背景花瓣直接使用千问插件原版 `ambientEngine.js` 的 sakura 设置（原版花瓣 sprite、30 粒、3 色、cursor 轻推 / 摇摆 / 旋转 / 循环重生），不再用自绘的「右上→左下」风场。颜色全部取自当前主题的 `particleTheme`。

   <img width="600" height="300" alt="动态演示" src="docs/images/motion-demo.gif" />

- **全屏开场**：启动 Qwen Code 时展示当前主题的立绘 + 角标 + 大标题 + 欢迎语，约 5 秒自动退场；点任意处或 `Esc` 可跳过。默认每次启动播放一次；可改为每日首次 / 每次刷新 / 关闭，也可在面板里「▶ 试播开场动画」。竖幅立绘保持居中漂浮；16:9 宽幅立绘全屏铺满并从左侧渐隐到文案下。

<img width="1920" height="1001" alt="Qwencode封面图" src="docs/images/cover.png" />

- **右下角陪伴挂件**：隐藏 / Q 版 / 正比立绘三态；点一下会随机说当前主题 `mascotLines` 里的一句台词。看板娘可直接拖动位置（限制在窗口内），鼠标滚轮在挂件上缩放（每档 5%），也可用「看板娘大小」滑杆（50–150%）；位置、大小会被记住。
- **动效与视觉精调**（换肤面板底部展开）：7 个开关（点击鼠标特效、背景粒子与鼠标光轨、2.5D 视差与呼吸活感、启动全屏开场动画、隐藏界面（专注模式）、隐藏左下角「皮肤」按钮、锁定皮肤按钮位置）；10 个滑杆（壁纸透明度 10–100%、景深模糊 0–14px、背景呼吸缩放 0–20%（默认 9%）、背景呼吸速度 0.2–3.0×（默认 1.0×）、侧栏与输入框毛玻璃不透明度 45–98%、用户消息气泡（对话框）透明度 10–100%（默认 80%）、居中阅读保护柔雾 0–100%、壁纸横向构图对齐 20–100%、挂件透明度 20–100%、看板娘大小 50–150%（默认 100%））；组件圆角气质（柔和萌系 / 经典平衡 / 机能直角）；右下角挂件形态（隐藏 / Q 版 / 正比立绘）；开场播放频次（每次启动 / 每日首次 / 每次刷新）；皮肤按钮（紧凑模式：跟随宿主 / 始终紧凑 / 始终标准；锁定位置；还原位置）；「试播开场动画」和「恢复默认参数」（恢复为当前主题的 `defaults`）。
- 所有偏好存在 Cookie 里，重启 Qwen Code 后保留；点「切回原版外观」只关皮肤，不丢偏好。皮肤关闭或系统开启「减少动画」时动效自动停止，不占用后台循环。

<img width="1175" height="575" alt="菜单选项" src="docs/images/menu.png" />

## 包里有什么

| 文件 | 作用 |
| --- | --- |
| `qwen-skin.css` | 皮肤样式：壁纸层、毛玻璃侧栏、半透明输入卡、渐变标题、壁纸呼吸 / 极光浮动、7 套主题变量、换肤面板、精调控件、全屏开场、陪伴挂件、皮肤按钮（紧凑 / 标准、锁定 / 拖动态）、三档圆角 |
| `qwen-skin-ambient.js` | 千问插件原版 Ambient Engine（原样移植，18.6 KB）：原版 sakura 花瓣生命周期、cursor 轻推、摇摆与旋转，负责背景环境粒子 |
| `qwen-skin.js` | 主题切换、换肤面板、精调控件、Cookie 持久化、皮肤按钮拖动 / 锁定 / 位置还原与紧凑模式、DIY 图片通用回退、鼠标视差 / 拖尾粒子 / 点击涟漪、全屏开场与挂件互动；向原版 Ambient Engine 传当前主题的 `particleTheme` 与开关 |
| `themes.js` | 从千问皮肤 `skin.json` 生成的 7 套主题元数据（名称、副标题、角标、欢迎语、开场文案、挂件台词、`--ty-*` 颜色 token）；三个素材字段指到去重后的相对路径 |
| `assets/themes/<id>/` | 每套主题专属的 `wallpaper.jpg`（7 张） |
| `assets/shared/` | 去重后的立绘共 5 张：`mascot-chibi.png`（Q 版，7 套共用）、`mascot-fullbody.png`、`mascot-fullbody-alt.png`、`intro-porcelain.png`、`intro-velvet.jpg` |
| `skinPack.js` | 千问原版皮肤包解析 / 验证器（支持 `.qwskin.zip` / `.json`）与中英文 AI 制作提示词 |
| `skin-vault.cjs` | 本地 DIY 皮肤仓库（`127.0.0.1:43177`）：导入、删除、跨重启保存自定义皮肤；原子写入 `themes.json`，损坏文件会先隔离保护；校验 Host / Origin / Referer 与安装令牌 |
| `install.ps1` | 生成 index.html / gzip、复制皮肤文件、生成 vault 令牌和 `vault-config.js`、把 vault 服务装到固定目录并写入登录自启；先刷新无皮肤原版备份，素材暂存后与页面一起切换、失败回滚；`-Restart` 优先正常重启，`-Force` 才强杀 |
| `uninstall.ps1` | 字节级还原 index.html 并重建 gzip，删掉皮肤文件、vault 自启动项和安装时生成的稳定副本（自定义皮肤数据保留） |
| `html-patch.ps1` | 安装/卸载共用的 HTML 皮肤块插入、移除函数（按行插入，保证字节级可逆） |
| `test-roundtrip.ps1` | 自动校验：原版 index.html（LF/CRLF 两变体）经真实 UTF-8 写盘，安装 → 卸载后与原文件 SHA-256 一致；重复安装哈希一致，写盘无 BOM |
| `test-vault-auth.cjs` | 自动校验：vault 的令牌、Host、Origin、Referer 检查，导入→删除往返（含 defaults 透传），畸形请求/端口占用/存储损坏与写盘失败保护，以及旧的 GET `/delete` 仍返回 404 |
| `test-skinpack.cjs` | 自动校验：非 ASCII 皮肤名的回退 ID 唯一且稳定，普通 ASCII slug 不变 |
| `locate.ps1` | 自动定位 Qwen Code Desktop 的 Web Shell（注册表卸载信息 + 常见安装目录） |
| `app-backup/index.html` | 修改前的官方原版 index.html（Qwen Code Desktop 0.35.0，LF 换行），用作往返自检参考 |
| `validate.cjs` | 零依赖静态校验：JS 语法、CSS 括号、7 套主题素材引用、孤立素材 / 重复素材 / BOM 检查 |
| `build.ps1` | 一键校验 → 可选安装 → 重建仓库上级目录的发布包 `qwen-code-skin.zip` 并打印字节数与 SHA-256 |
| `installer/` | 一键安装器源码（C# WinForms）：内嵌皮肤 payload、`build-installer.ps1`、图标与 [说明](installer/README.md)；生成单文件 `QwenCodeSkin-Setup.exe`（输出到仓库外） |
| `.github/` | GitHub Actions 发布工作流与脚本：自动测试、构建 zip/安装器和校验文件并上传到草稿 Release |
| `docs/images/` | README 文档配图（9 张，约 4.5 MiB，含快捷键绑定界面）；不参与皮肤运行 |

## 安装 / 更新

环境要求：**Windows 10/11**、已安装官方 **Qwen Code Desktop 0.35.0**。系统自带的 PowerShell 5.1 与 .NET Framework 4.x 即可。通常不需要管理员权限；如果 Qwen Code Desktop 装在受保护目录，或安装器提示无写入权限，请以管理员身份运行。

### 方式一：一键安装器（推荐）

1. 打开 [最新 Release](https://github.com/pdicctv/qwen-code-skin/releases/latest)，下载 [QwenCodeSkin-Setup.exe](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/QwenCodeSkin-Setup.exe)；想核对校验和可同时下载 [SHA256SUMS.txt](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/SHA256SUMS.txt)。
2. 双击运行 `QwenCodeSkin-Setup.exe`。它会自动查找 Qwen Code Desktop 的 Web Shell；如果没找到，点「浏览…」选择安装目录或其中的 `runtime\qwen-code\lib\web-shell` 文件夹。
3. 默认点「安装 / 更新皮肤」即可用内置版本离线安装；也可以点「在线获取最新版（联网）」从 GitHub 读取最新稳定 Release、下载官方安装器并用 SHA-256 摘要校验，随后询问你确认是否启动该安装器；下载过程中可直接关闭窗口取消。默认勾选「安装完成后重新启动 Qwen Code Desktop（推荐）」；安装器显示进度和实时日志，结束时报告是否成功。
4. 完成后点 Qwen Code 左下角的「皮肤」按钮，或按默认 `Ctrl + Shift + K` 打开换肤面板并选择主题。

补充说明：

- 安装器是单文件程序（.NET Framework WinForms），内嵌安装脚本、皮肤代码和素材；「安装 / 更新皮肤」完全离线、不联网，再次运行可更新已有安装。只有主动点「在线获取最新版（联网）」时才会通过 GitHub API 获取最新稳定 Release：下载官方安装器、校验 SHA-256、限制大小和超时，并由你确认后才启动；下载中可直接关闭窗口取消，失败不影响离线安装。当前最新 Release 为 **v2.0.3**。
- 在线获取使用未登录的 GitHub API；同一 IP 每小时 60 次的限额用完后会提示稍后重试，此时仍可离线安装。
- exe 目前未做代码签名，Windows 首次运行可能弹出 SmartScreen 提示；请确认文件来自本仓库 Release，并用 `SHA256SUMS.txt` 核对 SHA-256。校验命令：`Get-FileHash .\QwenCodeSkin-Setup.exe -Algorithm SHA256`。
- 如果 Qwen Code 正在运行而你没有勾选自动重启，安装器会先确认；「若 10 秒内未退出，自动强制结束旧进程」可能丢失未保存内容，默认关闭。
- 安装器也提供「卸载（恢复原版）」；详见下方「卸载」一节。
- 无法运行 exe 或偏好手动操作时，使用下面的 zip / 脚本方式。

### 方式二：zip + 脚本（适合手动安装 / 排查）

从 [最新 Release](https://github.com/pdicctv/qwen-code-skin/releases/latest) 下载 [qwen-code-skin.zip](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/qwen-code-skin.zip) 并解压。在解压后的项目目录打开 PowerShell 运行（脚本是带 BOM 的 UTF-8，`-ExecutionPolicy Bypass` 用于绕过系统默认的脚本执行策略）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restart
```

`install.ps1` 会自动查找 Qwen Code Desktop 的 Web Shell（`...\runtime\qwen-code\lib\web-shell`）。如果装在非标准位置，可以显式指定：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -AppRoot "D:\Apps\Qwen Code Desktop\runtime\qwen-code\lib\web-shell" -Restart
```

安装脚本是幂等的：它先从 index.html 里清掉旧的 `QWEN_CODE_SKIN_START … END` 块，再在 `</head>` 所在行的行首写入新的块；原始字节（包括 `</head>` 前的两个空格缩进）保持不变，因此卸载可把 index.html 按字节还原（gzip 会重新压缩，只保证解压后内容一致）。安装前还会把无皮肤原版 `index.html` 备份到 `%USERPROFILE%\.qwen-code-skin\backup-before-install\index.html`。

`install.ps1` 会把 `skin-vault.cjs` 和 `skinPack.js` 复制到 `%USERPROFILE%\.qwen-code-skin\server\`，用 Qwen Code 自带的 Node 从该稳定目录启动，并在 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 写入 `QwenCodeSkinVault` 登录自启。同时它生成（或沿用）`%USERPROFILE%\.qwen-code-skin\vault-token`，把带令牌的 `vault-config.js` 写入 Web Shell。**装完后移动或删除下载仓库都不会影响自启动。**

`-Restart` 会先请求 Qwen Code Desktop 正常退出并等待 10 秒；如果它仍未退出，默认不强杀，而是提示你手动完全退出后重开。要自动强杀旧进程请用 `-Restart -Force`（从旧版强杀行为迁移时可能用到）。装完手动完全退出并重新打开 Qwen Code Desktop 也可以。

### 升级 Qwen Code Desktop 之后

> **Qwen Code 更新后，官方会覆盖 `runtime\qwen-code\lib\web-shell\index.html`，皮肤入口会丢。** 无论之前用哪种方式安装，重新运行一次安装器或 `install.ps1 -Restart` 即可恢复；大版本如果改了前端类名，样式可能需要跟着调。

皮肤偏好和 DIY 皮肤数据不会因重装 / 升级 Qwen Code 而丢失：偏好保存在 Cookie 中，自定义皮肤在 `%USERPROFILE%\.qwen-code-skin\vault\`。

### 常见问题

- **安装器找不到 Qwen Code Desktop？** 点「浏览…」，选择 Qwen Code Desktop 的安装目录，或其中的 `runtime\qwen-code\lib\web-shell` 文件夹。
- **SmartScreen / 杀毒软件拦截？** exe 当前未签名，可能出现提示；先确认它是从本仓库 Release 下载的，再核对 `SHA256SUMS.txt`。无法运行 exe 时改用方式二。
- **在线获取最新版失败？** 该模式需要能访问 GitHub API 及下载域名；网络受限、GitHub API 限流或最新 Release 资产不完整时会失败并提示原因。可继续用「安装 / 更新皮肤」离线安装，或稍后重试。
- **安装成功但看不到皮肤？** 请完全退出并重新打开 Qwen Code Desktop（不是只关闭窗口）；然后点左下角「皮肤」或按默认 `Ctrl + Shift + K`。
- **提示无写入权限？** 关闭安装器，右键 `QwenCodeSkin-Setup.exe` 选择「以管理员身份运行」，或检查 Qwen Code 安装目录的权限。
- **提示本地皮肤仓库未连接 / DIY 不可用？** 内置 7 套主题不受影响；重新运行安装器或 `install.ps1`，并确认 Qwen Code 自带的 Node 可用、端口 `127.0.0.1:43177` 未被其他程序占用。
- **升级需要先卸载旧版吗？** 不需要；安装器 / `install.ps1` 会覆盖更新现有皮肤，偏好保留。想回退到原版外观，用安装器的「卸载（恢复原版）」或 `uninstall.ps1`。

## 开发、校验与打包

改完源码后，推荐直接用一键脚本（先校验，再安装可选，最后重建发布包）：

```powershell
# 只校验 + 打包（不安装）
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1

# 校验 + 安装（不重启）
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Install

# 校验 + 安装 + 重启 Qwen Code + 打包
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Restart
# 如果 Qwen Code Desktop 10 秒内没正常退出，需要自动强杀旧进程时：
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Restart -Force
```

也可以只跑 `node validate.cjs`。它会检查 `themes.js` 里 7 套主题的 `wallpaperImage / introImage / mascotImage / mascotFull`
是否都存在、是否还有没被引用的素材、是否有内容重复的素材，以及 PowerShell 脚本是否带 UTF-8 BOM。
`build.ps1` 优先使用 Qwen Code Desktop 自带的 Node，找不到时回退到 PATH 里的 `node`。
`build.ps1` 在安装前还会自动运行 `test-skinpack.cjs`（DIY 皮肤 ID、英文开场字段、token 与中英文提示词校验，82 条断言）、`test-roundtrip.ps1`（真实 UTF-8 写盘的 HTML 注入/卸载 SHA-256 往返）、`test-install-recovery.ps1`（隔离 fixture 的安装崩溃恢复、回滚与令牌一致性，9 个场景）、`test-vault-auth.cjs`（vault 鉴权、响应头、素材/存储上限与写盘保护等 196 条断言）和 `test-ui/run-ui-tests.cjs`（无头 Edge/Chrome 的 150 条 UI 回归；找不到浏览器时自动跳过）；任何一步失败都不会继续安装。

### 构建一键安装器

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\build-installer.ps1
```

脚本会先跑 `build.ps1 -NoZip`，再用 .NET Framework 的 `csc.exe` 生成自包含的单文件 `QwenCodeSkin-Setup.exe`（内嵌安装/卸载脚本、皮肤代码与素材共 22 个文件），默认输出到仓库上级目录的 `dist\QwenCodeSkin-Setup.exe`。加 `-SkipValidate` 可跳过仓库校验。详见 [installer/README.md](installer/README.md)。

安装器默认以当前用户权限运行（不主动弹 UAC）；「安装 / 更新皮肤」不联网，另提供需主动点击的「在线获取最新版（联网）」。它支持自动定位 Qwen Code Desktop、安装/更新、卸载并恢复原版外观、可选完成后重启；无写入权限时会提示以管理员身份运行。exe 目前未做代码签名，分发给他人时可能遇到 Windows SmartScreen 提示。

### GitHub Actions 自动构建与草稿发布

推送 `vX.Y.Z` tag 会触发 [`.github/workflows/release.yml`](.github/workflows/release.yml)（也可以在 Actions 页面手动运行并填写 tag）：

1. 在 `windows-latest` 上校验 tag 与 `installer/Installer.cs` 的 `AssemblyVersion` / `AssemblyFileVersion` 及 `installer/app.manifest` 的版本一致；
2. 运行完整测试，构建 `qwen-code-skin.zip` 与 `dist\QwenCodeSkin-Setup.exe`；
3. 通过 GitHub API 创建（或复用）同 tag 的**草稿 Release**，生成 `SHA256SUMS.txt` 并上传三个资产。

工作流不会自动发布：请在 GitHub 中检查版本、Release Notes 与资产后再手动发布。CI 环境里没有 Qwen Code Desktop，真实客户端验证仍需在本机完成。如果仓库的 Actions 权限被收紧，需要允许工作流申请 `contents: write`。

## 卸载

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1
```

然后退出并重新打开 Qwen Code Desktop。卸载会按字节还原官方 index.html（并重建 gzip 副本），删除 `assets\qwen-skin`、`%USERPROFILE%\.qwen-code-skin\server\`、`vault-launcher.vbs`、`vault-token` 及自启动项；`vault\` 里的自定义皮肤数据保留。同样会自动查找安装目录；非标准位置可附加 `-AppRoot "…\runtime\qwen-code\lib\web-shell"`。

## 实现方式

- `install.ps1` 在 `index.html` 的 `</head>` 行前（行首）整行添加皮肤入口（`qwen-skin.css`、`themes.js`、`qwen-skin-ambient.js`、`skinPack.js`、`qwen-skin.js`，以及运行时生成的 `vault-config.js`），并把 `assets\qwen-skin\` 整棵复制进 Web Shell（`themes/<id>/wallpaper.jpg` 与 `shared/*`）；**不碰 Qwen Code 的 JS 业务代码**。服务器优先发 `index.html.gz`，所以脚本每次都同步重新压缩。同时把 vault 服务复制到稳定目录并启动、生成访问令牌和登录自启。写入前会刷新无皮肤原版 `index.html` 备份到 `%USERPROFILE%\.qwen-code-skin\backup-before-install\index.html`；素材与 `vault-config.js` 先暂存、校验，随后与 `index.html` / `.gz` 一起切换，失败回滚。
- vault 的所有接口都要求 `?token=<64 位十六进制>`；服务只监听 `127.0.0.1:43177`，还会检查 `Host`，并要求请求里的 `Origin`/`Referer`（若有）必须是本机 `http://127.0.0.1:<port>` 或 `localhost` 页面。少数 WebView 请求不带这两个头时，页面会把自身 loopback origin 放在 `origin` 查询参数中，服务端校验后才用于 `postMessage` 目标（不再使用 `"*"` 通配）。Qwen Code 的 `Referrer-Policy: no-referrer` 会让 Chromium 在跨端口表单 POST 时发出 `Origin: null`；vault 把 `null` 视同缺失，仍要求安装令牌且页面回传的 loopback `origin` 合法。删除皮肤走同样需要令牌与本机来源校验的 `POST /delete`；旧的、会改变状态的 GET `/delete` 仍返回 404。store 写入采用临时文件 + fsync + 原子替换，损坏的 `themes.json` 会隔离保留、写盘失败不改变内存状态；`/ping` 在写入被锁定时会带上 `locked` / `storeError`。
- CSS 全部 scope 在 `html.qwen-skinned` 下；关掉皮肤时移除这一个 class，同时撤掉本皮肤写过的 `--ty-*` / `--qw-*` inline 变量，官方外观原样恢复。
- 持久化用 Cookie（localhost Cookie 不区分端口）而不是 localStorage（每个随机端口一份），并用 localStorage 兜底。
- 兼容浅色 / 深色两套主题 palette；7 套里「云间茶会」「墨韵宣纸」为 light。
- 界面语言在 `qwen-skin.js` 由 `syncLanguage(deskCode)` 统一裁决：桌面 `general.language`（用户 + 当前工作区合并后的值；安装快照 + vault `/boot` 实时值，`auto` 视为未指定）优先，`navigator.language` 兜底；`STR` 字典每键存 `[中文, 英文]` 二元组，`L()` / `LT()`（带占位符）取词，同时把 `<html>` 写成 `data-qs-lang="zh|en"`，CSS 中含中文 `content` 的规则各配一条 `[data-qs-lang="en"]` 覆盖。每次打开面板会重取 `/boot`；带回的语言与当前不同时热重建面板文案（`modalInner` + `bindPanelNodes`），不必重开页面。

## 更新日志

### v2.0.3（2027-01-01）

- **皮肤按钮紧凑模式进入面板**：把宿主紧凑侧栏的自动圆形按钮扩展为三档设置——「跟随宿主」（默认，保留自动规则）、「始终紧凑」（桌面端也可保持圆形头像）、「始终标准」（宿主紧凑时仍保留带文字胶囊），选择会被记住；修复切回原版外观后紧凑模式不生效的问题。
- **皮肤按钮可拖动、可锁定、可还原**：按住按钮拖动即可移动，拖动不会误触打开面板；位置持久化并在窗口缩放时限制在可视范围内。面板新增「锁定皮肤按钮位置」与「还原位置」，鼠标悬停按钮时右上角显示可直接点击的锁图标（锁定 / 解锁），移开后隐藏；新增「还原皮肤按钮位置」快捷键（默认 `Ctrl + Alt + R`，可在「快捷键绑定」中重绑）；默认停靠位置与「还原位置」均为 v2.0.0 的左下角位置（左侧 66px / 底部 22px）；「恢复默认参数」同时重置紧凑模式、锁定与位置。
- **DIY 图片失败自动使用通用图片**：DIY 图片缺失或解码失败时，主题卡片 / 壁纸 / 开场背景回退到默认主题壁纸，圆形头像与看板娘按形态回退到通用 Q 版或全身立绘，开场立绘回退到通用开场图，避免空白或破图。
- **优化 AI 制作提示词**：中英文提示词增加执行契约与回复前质量清单，补充美术 / 透明底 / 手部要求；核心色统一要求不透明 `#RRGGBB` 并与自检脚本一致；自检新增 ID、`assets.wallpaper`、解压体积、字段类型与 UTF-8 BOM 等检查。`test-skinpack.cjs` 断言 69 → **82**，UI 回归 117 → **150**。
- **安装器可选在线获取最新版**：单个 exe 默认仍使用内置版本离线安装；新增「在线获取最新版（联网）」，通过 GitHub API 读取最新稳定 Release，下载官方安装器并按 GitHub 返回的 SHA-256 摘要校验后，由用户确认启动。只接受 HTTPS 与 GitHub 官方域名，限制大小、超时和重定向；下载中允许关闭窗口取消并尽力清理临时文件，不静默安装、不静默提权。Qwen 更新覆盖皮肤入口后，旧安装器仍可在线获取新版来恢复。
- **GitHub Actions 自动发布**：新增发布工作流；推送 `vX.Y.Z` tag 或手动运行时，在 Windows Runner 上测试、构建 zip/安装器、生成 `SHA256SUMS.txt`，创建或复用草稿 Release 并上传三个资产；发布仍需人工确认。

完整说明见 [v2.0.3 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.3)。

### v2.0.2（2026-12-30）

- **Qwen Code Desktop 0.35.0 兼容**：适配新版 Web Shell（`index-BYw09THk.js` / `index-C1lCK60P.css`）；欢迎页 `data-welcome-header`、侧栏、输入框与消息气泡等稳定选择器在真实 0.35.0 页面实测继续生效；`app-backup/index.html` 同步为 0.35.0 未修改原版；宿主处于紧凑侧栏布局时皮肤按钮自动收成左下角圆形悬浮按钮，避开输入框底部的工作区选择器，完整侧栏布局仍保留带「皮肤」文字的胶囊按钮；安装提示、备份基线与文档目标版本更新为 0.35.0；UI 回归套件新增紧凑侧栏/完整侧栏停靠布局断言（112 → 117 条）。

完整说明见 [v2.0.2 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.2)。

### v2.0.1（2026-12-29）

#### 安全与可靠性

- **一键安装器**：启动脚本不再落盘，改为在内存生成后以 `-EncodedCommand` 传给 PowerShell；临时工作目录收紧 ACL（仅当前用户、SYSTEM、Administrators），以管理员身份运行时还会在解压前设置高完整性标签并在启动前复核；解压时记录全部 22 个内嵌文件的 SHA-256，启动前拒绝重解析点、意外文件/目录与清单不符，并重新校验逐文件哈希。非管理员运行时同用户进程权限相同，不构成提权边界（详见 `installer/README.md`）。
- **vault 响应与素材**：所有响应带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer` 与 CSP；桥接页每次响应使用随机 nonce（无 `unsafe-inline`），仅允许本机 loopback 页面嵌入；素材只接受 PNG / JPEG / WebP，并校验声明的 MIME 与文件魔数，SVG / GIF 被拒绝。
- **vault 存储上限**：最多 64 套 DIY 皮肤、单套 34 MiB、仓库总量 128 MiB、单图 6 MiB；同时限制 token 数量、键名（仅小写 `--ty-*` / `--qw-*`）、值长度及文本字段长度。超限导入失败且磁盘与内存都不变；已有旧仓库仍可加载，删除可释放空间。
- **错误脱敏**：导入 / 删除页面错误若含绝对路径、UNC、URL、`~` 或 `..`，改为通用提示；完整详情只写本地 `vault.log`。`/ping` 的锁定信息仍只含原因与错误码。
- **安装脚本崩溃恢复**：提交前写原子 journal，记录安装前 `index.html` / `.gz`、旧素材与旧令牌的备份及阶段；进程被强杀或断电后，下次运行先恢复到安装前状态再继续。已提交完成的 journal 只清理不回滚，其他 AppRoot 的待恢复记录不会被误动；`install.ps1` 另新增 `-DataRoot` 与 `-SkipVaultStart`（测试/隔离用，默认行为不变）。
- **输入加固**：导入端、vault 与前端统一拒绝大写 token 键；token 值禁止引号、反引号及原有 CSS 注入/外链字符（现有内置主题与宿主用法均不需要这些字符）。

#### UI、DIY 与性能

- **欢迎页稳定选择器**：9 处依赖宿主构建哈希 `13krd` 的 CSS 选择器改为 `data-welcome-header` 及其稳定结构，普通模式与 `data-brand-only` 均适配，宿主升级更换哈希后不再静默失效。
- **DIY 英文开场与替换提示**：`skinPack.js` 保留可选的 `intro.kickerEn` / `titleEn` / `lineEn`（上限 80 / 60 / 160 字符，缺省或非字符串不写入、不自动翻译，英文界面沿用原有回退）；中英文制作提示词与自检片段同步更新；同一 ID 再导入时按 `replaced` 布尔值显示「已替换同名皮肤并启用」，不再显示首次导入文案。
- **可访问性与拖放**：面板打开时 Tab / Shift+Tab 焦点在对话框内循环，关闭后只回到仍可见的触发元素（dock → ✿ → 看板娘 → body 回退）；浅色主题的导入/热键错误文字、关键控件边框、开场跳过按钮与 ✿ 启动器对比度提高；文件拖放只在面板打开且目标位于 DIY 投放区时拦截，其余透传给宿主。
- **性能与清理**：滑杆拖动只更新自身读数与 CSS 变量，不再全量重写面板；壁纸仅在 `wpBlur > 0` 时附加 `blur()` 滤镜，无模糊时只保留 saturation；移除不会生成的 CSS 花瓣层、`buildPetals()` 与未使用的前景画布等死代码；ambient 引擎保留 `init/configure/burst/setFlags/pause` 公共 API、粒子与点击特效开关。

#### 测试

- `test-vault-auth.cjs`：79 → **196** 条断言（响应头与 CSP nonce、SVG/GIF/魔数、条数/字段/总量上限、旧仓库兼容与删除、错误脱敏等）。
- `test-skinpack.cjs`：**69** 条断言（英文开场字段保留与上限、ZIP 往返、大写 token 键与引号/反引号拒绝等）。
- 新增 `test-install-recovery.ps1`：隔离 fixture 下 **9 个场景、20 次** `install.ps1` 调用，覆盖全新/重复安装、素材与 index/gz 各阶段硬崩溃、完整与不完整回滚、令牌恢复一致性、其他 AppRoot 保护。
- 新增 `test-ui/run-ui-tests.cjs` 与 5 个隔离 HTML 夹具：无头 Edge / Chrome 的 **112** 条断言（欢迎页选择器、焦点陷阱、滑杆快路径、拖放范围、英文开场/替换提示、浅色对比度关键值、粒子与壁纸滤镜）；找不到浏览器时自动跳过。
- 以上测试均已接入 `build.ps1`。

完整说明见 [v2.0.1 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.1)。

### v2.0.0（2026-12-29）

#### 安全与可靠性加固

- **vault 服务**：畸形请求目标返回 400 且不会让进程崩溃；端口被占用时明确以退出码 1 失败，不向占用者发送访问令牌；`themes.json` 改为临时文件 + fsync + 原子替换，损坏的存储会隔离为 `themes.json.corrupt-<时间戳>` 保留现场（无法隔离或读取时停止写入）；导入/删除只在写盘成功后更新内存，失败时内存与页面结果不变。
- **安装脚本**：写入前刷新真正的无皮肤原版 `index.html` 备份；素材与 `vault-config.js` 先暂存并校验，再替换 `assets\qwen-skin`；`index.html` 与 `.gz` 原子写入，任一步失败自动回滚到安装前状态（包括已安装状态）。
- **前端**：切回原版外观时撤掉全部由本皮肤写入的 `--ty-*`/`--qw-*` inline 变量，重新启用会恢复当前主题；Cookie 中的数值、枚举、布尔和热键统一校验（越界钳制、非法回退默认）；未知主题的 storage 事件不再误切默认主题；视差变量改写至皮肤图层且仅在变化时更新，ambient 在效果关闭/暂停时不再空转。
- **DIY 与测试**：非 ASCII 皮肤名的回退 ID 追加稳定哈希，中文名不再互相覆盖；`test-roundtrip.ps1` 改为真实 UTF-8 写盘 + SHA-256 往返（校验无 BOM）；新增 `test-skinpack.cjs` 回归；`test-vault-auth.cjs` 扩至 79 项。
- **说明**：其余审计项（如宿主 hashed CSS 选择器、部分性能/清理项、vault 的 CSP / 存储条数与长度上限 / SVG 校验、安装器同用户临时目录加固等）留待后续版本处理。

#### 新功能与界面

- **快捷键绑定完全放开**：面板底部新增「快捷键绑定」，可重绑「打开 / 关闭换肤面板」「隐藏 / 显示界面」「隐藏 / 显示 ✿」三个动作（默认 `Ctrl + Shift + K`、`Ctrl + Shift + H`、`Ctrl + Shift + ~`）。任意按键组合均可（Shift、Ctrl / Alt / Win 等；被 Windows 系统占用的组合可能无法生效）；允许与其它动作重复，保存时会给出重复提示，按下时同时触发所有匹配动作；录制时按 `Esc` 取消，也可一键「恢复默认快捷键」；自定义键位会保存，界面提示同步更新。
- **✿ 隐藏热键与小贴士**：隐藏 ✿ 的默认快捷键改为 `Ctrl + Shift + ~`，仅在开启「隐藏皮肤按钮」后生效；勾选后设置项下方会显示当前按键的小贴士。
- **背景呼吸可调**：新增「背景呼吸缩放」滑杆（0–20%，默认 9%；0% 为静态 1.035）和「背景呼吸速度」滑杆（0.2–3.0×，默认 1.0×；周期 = 30 秒 ÷ 速度倍数）。
- **看板娘可拖动和缩放**：可直接拖动位置（限制在窗口内），在挂件上滚轮缩放（每档 5%），或用「看板娘大小」滑杆（50–150%）调整；位置和大小会被记住，点击说话保留。
- **界面与文档**：动效与视觉精调区的滑杆增至 10 个；README 配图统一存放到 `docs/images/` 并使用仓库内相对路径引用；新增英文版 README（`README_EN.md`）。
- **一键安装器**：新增 `installer/` 源码与单文件 `QwenCodeSkin-Setup.exe` 构建脚本（见 `installer/build-installer.ps1`）；自动定位 Qwen Code Desktop，支持安装 / 更新、卸载恢复原版外观、可选完成后重启与实时日志。资源内嵌、不联网，默认以当前用户权限运行（不主动弹 UAC），当前未做代码签名。

完整说明见 [v2.0.0 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.0)。

### v1.1.1（2026-12-28）

- **适配 Qwen Code Desktop 0.33.1**：输入框玻璃卡片改用稳定的 `data-web-shell-composer-content` / `data-web-shell-composer` 属性，不再绑定哈希类名；`app-backup/index.html` 同步为 0.33.1 原版（LF），安装提示与 README 版本号同步更新。
- **英文界面**：皮肤面板、DIY 区、按钮与提示文案支持英文，跟随 Qwen Code Desktop 的界面语言自动切换；优先级为系统设置 > 当前工作区 `.qwen/settings.json` > 用户 `~/.qwen/settings.json`，`auto` 回退系统语言，每次打开面板实时重读。
- **主题文案英文版**：7 套内置主题的名称、副标题、角标、简介、欢迎语、开场文案与挂件台词均提供英文；DIY 皮肤包保持作者原文。
- **README**：新增官方 Qwen Code Desktop 仓库与下载链接；补充界面语言说明。
- 完整说明见 [v1.1.1 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v1.1.1)。

### v1.1.0（2026-12-28）

- 修复 DIY 导入（`Origin: null` 鉴权）、`__QWEN_SKIN_TOKEN_ENGINE__` 对比度审计、`--qw-*` token、主题 `defaults` 与 `build.ps1` node 判空。
- DIY 自定义皮肤支持删除；新增「对话框透明度」滑杆（用户消息气泡，10–100%，默认 80%）。
- 皮肤按钮移到左下角并调整层级；隐藏按钮后左侧只留 ✿；切回原版外观后隐藏状态保持；默认主题改为第一套「帘影流光」。
- 性能：偏好写入去抖、FX 画布按需重绘、resize 合帧；打开面板时自动重探 vault。
- 完整说明见 [v1.1.0 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v1.1.0)。

### v1.0.1（2026-12-27）

- vault 鉴权加固、自启动与仓库解耦、HTML 字节级可逆安装、`-Restart` 正常退出优先与自动测试。

## 声明

- 本项目是社区非官方扩展，与 Qwen / 阿里巴巴及其关联公司无隶属关系，也未获其官方背书。
- 主题图片和文案素材来自 [NanmiCoder/qwen-skin-plugin](https://github.com/NanmiCoder/qwen-skin-plugin)，版权归原权利人所有。本项目仅供个人学习交流，请勿用于商业用途或二次分发；如有侵权请联系删除。
- 使用时风险自负。升级 Qwen Code Desktop 之后若前端类名变动，可能造成皮肤显示异常；可先用 `uninstall.ps1` 恢复。
