# 一键安装器（QwenCodeSkin-Setup.exe）

`installer/` 是 Windows 一键安装器的源码目录。构建产物是一个自包含的单文件 exe（约 4.5 MB）：皮肤文件与安装/卸载脚本都内嵌在 exe 中，不联网、不需要额外的运行时或安装器框架；它使用 Windows 10/11 自带的 .NET Framework 4.x WinForms 与 PowerShell 5.1。

## 功能

- **自动定位**：按注册表卸载项（`DisplayName = Qwen Code Desktop`）、常见安装目录和运行中的进程查找 `...\runtime\qwen-code\lib\web-shell`；支持「浏览…」「重新检测」，也可用命令行参数强制指定：`QwenCodeSkin-Setup.exe --app-root "<web-shell 路径>"`。
- **安装 / 更新皮肤**：把内嵌 payload 解压到临时目录，调用现有 `install.ps1 -AppRoot …`；界面实时显示步骤与日志，完成后校验 `index.html` 中的 `QWEN_CODE_SKIN_START` 标记和 `assets\qwen-skin\qwen-skin.js`。
- **重启选项**：默认勾选「安装完成后重新启动 Qwen Code Desktop」，等价于给 `install.ps1` 加 `-Restart`；取消后等价于不加 `-Restart`。勾选「若 10 秒内未退出，自动强制结束旧进程」等价于追加 `-Force`（该选项会自动勾上重启；可能丢失未保存内容，默认关闭）。
- **卸载并恢复原版外观**：调用现有 `uninstall.ps1 -AppRoot …`，校验标记已移除；若勾选了重启选项，会请求 Qwen Code Desktop 正常退出并重新打开。
- **安全与提示**：exe 清单为 `asInvoker`，默认不触发 UAC；如果当前用户对 Qwen Code 安装目录没有写权限，会提示右键「以管理员身份运行」。若 Qwen Code Desktop 正在运行且没有勾选重启，会先弹出确认。安装/卸载进行中禁止关闭窗口。
- **界面**：深紫/粉色主题；显示检测到的 Web Shell 路径、当前是否已安装皮肤、安装进度、实时日志与成功/失败状态。中文界面，使用看板娘 Q 版素材生成图标与横幅。

## 构建

在仓库根目录运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\installer\build-installer.ps1
```

脚本会先运行 `build.ps1 -NoZip` 做完整静态/往返/vault 校验，然后用 .NET Framework 4.x 的 `csc.exe` 编译（C# 源码含中文，编译时用 `/codepage:65001`），默认输出到**仓库上级**的：

```
<仓库的上一级目录>\dist\QwenCodeSkin-Setup.exe
```

输出文件不放进仓库，因此不会随 `build.ps1` 生成的发布 zip 一起打包；发布时再单独上传即可。

可用参数：

- `-Output <路径>`：自定义输出 exe 路径（相对路径按当前目录解析）。
- `-SkipValidate`：跳过 `build.ps1 -NoZip` 校验。
- `-KeepStaging`：保留临时 staging 目录（payload 与 `payload.zip`）用于检查。

需要本机有 Windows 的 .NET Framework 4.x `csc.exe`（通常位于 `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`）。

## 内嵌 payload

构建时只打包运行安装/卸载所必需的文件（22 个，原始约 4.5 MB）：

- 脚本：`install.ps1`、`uninstall.ps1`、`locate.ps1`、`html-patch.ps1`
- 皮肤程序：`qwen-skin.css`、`qwen-skin.js`、`qwen-skin-ambient.js`、`themes.js`、`skinPack.js`、`skin-vault.cjs`
- 资源：`assets/**`（7 张主题壁纸 + 5 张共享立绘）

**不包含** README、`docs/`、`app-backup/`、测试脚本、`installer/` 自身或构建产物。皮肤代码或资源更新后，需要重新构建 exe，它才会带上最新文件。

## 图标与横幅

`app.ico`（多尺寸 PNG 压缩 ICO）与 `banner.png` 由 `make-icon.ps1` 从 `assets/shared/mascot-chibi.png` 生成。需要重画时：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\installer\make-icon.ps1
```

## 实现说明

- 安装/卸载在后台线程中执行：先按固定白名单写出临时 zip，再解压到随机命名的临时目录，生成带 UTF-8 输出的 PowerShell wrapper，执行后捕获 stdout/stderr（按 UTF-8 解码）并删除临时目录。
- 进度条优先按安装脚本输出的 `[n/5]` 步骤更新；卸载时使用跑马灯进度。日志里的脚本输出原样显示。
- 安装成功/失败以脚本退出码加结果校验为准：退出码为 0 且 `index.html` 含皮肤标记、目标皮肤文件存在才算成功；卸载则要求标记已被移除。
- 卸载流程的重启由安装器自己完成（`CloseMainWindow` → 最多等待 10 秒 → 可选强杀 → 启动 `qwen-code-desktop.exe`），逻辑与 `install.ps1 -Restart` 对齐。
- 截图/视觉检查：WinForms 无边框自绘的标题区、按钮和进度条都使用 GDI+ 自绘；UI 字体为 Microsoft YaHei UI，日志为 Consolas。

## 已知限制

- **没有代码签名**：分发给别人时 Windows SmartScreen 可能提示「Windows 已保护你的电脑」；需要购买/配置代码签名证书后才能消除该提示。
- **不主动提权**：若 Qwen Code Desktop 装在 `Program Files` 等受保护目录，用户需要右键「以管理员身份运行」安装器。
- **仅中文界面**：安装脚本输出也是中文；英文界面留待后续。
- **依赖系统 PowerShell 5.1 与 .NET Framework 4.x**：Windows 10/11 默认具备；若被组策略限制 `ExecutionPolicy Bypass` 或 PowerShell 不可用，安装器会报错并在日志中显示。
- 安装器不包含 Qwen Code Desktop 本身，只负责给已安装的 0.33.1 皮肤入口打补丁并部署皮肤资源。
