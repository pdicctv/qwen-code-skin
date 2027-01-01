# 一键安装器（QwenCodeSkin-Setup.exe）

`installer/` 是 Windows 一键安装器的源码目录。构建产物是一个单文件 exe（约 4.6 MB）：皮肤文件与安装/卸载脚本都内嵌在 exe 中，默认离线安装、不需要额外的运行时或安装器框架；界面另提供可选的在线获取最新版（需要联网）。它使用 Windows 10/11 自带的 .NET Framework 4.x WinForms 与 PowerShell 5.1。

## 功能

- **自动定位**：按注册表卸载项（`DisplayName = Qwen Code Desktop`）、常见安装目录和运行中的进程查找 `...\runtime\qwen-code\lib\web-shell`；支持「浏览…」「重新检测」，也可用命令行参数强制指定：`QwenCodeSkin-Setup.exe --app-root "<web-shell 路径>"`。
- **安装 / 更新皮肤**：把内嵌 payload 解压到经过权限加固、逐文件 SHA-256 校验的随机临时目录，在内存中生成 PowerShell 启动脚本（不落盘）并调用现有 `install.ps1 -AppRoot …`；界面实时显示步骤与日志，完成后校验 `index.html` 中的 `QWEN_CODE_SKIN_START` 标记和 `assets\qwen-skin\qwen-skin.js`。
- **在线获取最新版（联网，可选）**：点击后才访问 GitHub API，读取最新稳定 Release 中 `QwenCodeSkin-Setup.exe` 的资产信息，下载到加固的临时目录，按 GitHub 返回的 SHA-256 摘要校验后，显示版本并询问是否启动下载的新安装器。它下载的是官方完整安装器（不是单独发布的引导器），不直接执行远端脚本，不静默安装；旧安装器可用它在 Qwen 更新覆盖入口后恢复。下载中关闭窗口会取消请求并尽力清理临时文件。
- **重启选项**：默认勾选「安装完成后重新启动 Qwen Code Desktop」，等价于给 `install.ps1` 加 `-Restart`；取消后等价于不加 `-Restart`。勾选「若 10 秒内未退出，自动强制结束旧进程」等价于追加 `-Force`（该选项会自动勾上重启；可能丢失未保存内容，默认关闭）。
- **卸载并恢复原版外观**：调用现有 `uninstall.ps1 -AppRoot …`，校验标记已移除；若勾选了重启选项，会请求 Qwen Code Desktop 正常退出并重新打开。
- **安全与提示**：exe 清单为 `asInvoker`，默认不触发 UAC；如果当前用户对 Qwen Code 安装目录没有写权限，会提示右键「以管理员身份运行」。以管理员身份运行时，安装器会先给临时工作目录设置 High 完整性标签；ACL 收紧、管理员运行时的完整性标签或哈希校验任何一项失败都会中止并写入日志。若 Qwen Code Desktop 正在运行且没有勾选重启，会先弹出确认。安装/卸载进行中禁止关闭窗口。
- **界面**：深紫/粉色主题；显示检测到的 Web Shell 路径、当前是否已安装皮肤、安装进度、实时日志与成功/失败状态；提供「安装 / 更新皮肤」「卸载（恢复原版）」「在线获取最新版（联网）」三个操作按钮。中文界面，使用看板娘 Q 版素材生成图标与横幅。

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

- 安装/卸载在后台线程中执行：创建随机临时目录 →（管理员运行时先加 High 完整性标签）→ 收紧 DACL → 解压内嵌 `payload.zip` 并同时计算每个文件的 SHA-256 → 在内存中生成 PowerShell 启动脚本（不落盘，改用 `-EncodedCommand` 传入）→ 启动前再次枚举目录并校验 ACL、完整性标签、文件清单与逐文件 SHA-256 → 捕获 stdout/stderr（按 UTF-8 解码）→ 在 `finally` 中删除临时目录。细节见下文「安全加固」。
- 进度条优先按安装脚本输出的 `[n/5]` 步骤更新；卸载时使用跑马灯进度。日志里的脚本输出原样显示。
- 安装成功/失败以脚本退出码加结果校验为准：退出码为 0 且 `index.html` 含皮肤标记、目标皮肤文件存在才算成功；卸载则要求标记已被移除。
- 卸载流程的重启由安装器自己完成（`CloseMainWindow` → 最多等待 10 秒 → 可选强杀 → 启动 `qwen-code-desktop.exe`），逻辑与 `install.ps1 -Restart` 对齐。
- 截图/视觉检查：WinForms 无边框自绘的标题区、按钮和进度条都使用 GDI+ 自绘；UI 字体为 Microsoft YaHei UI，日志为 Consolas。

## 安全加固（临时目录、ACL 与完整性校验）

针对「安装器把内嵌脚本解压到 `%TEMP%` 后再执行，同用户进程可能在这个时间窗内篡改脚本；如果安装器恰好以管理员身份运行，就可能被用来提权」这一类审计风险，安装器（2.0.2.0 起）做了以下处理：

- **启动脚本不再落盘**：发给 PowerShell 的启动脚本只在内存中生成，通过 `powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand <Base64(UTF-16LE)>` 传入，临时目录里不会出现 `run-wrapper.ps1`。脚本语义不变：用绝对路径调用解压出来的 `install.ps1` / `uninstall.ps1`，传入 `-AppRoot`，按选项追加 `-Restart` / `-Force`，保留 `try/catch`、失败时把异常写到 stderr、`exit 0` / `exit 1`；stdout/stderr 仍按 UTF-8 流式读取并显示在日志里。
- **每次运行一个随机目录**：`%TEMP%\QwenCodeSkinSetup-<12 位随机十六进制>`。目录创建并加固后、解压前会检查它为空；解压时用“仅新建”方式写文件，遇到已有同名文件会直接报错。
- **受限 DACL**：关闭工作目录的 ACL 继承（等同于 `icacls <目录> /inheritance:r`），只保留三个显式允许项：当前用户 SID、`NT AUTHORITY\SYSTEM`（`S-1-5-18`）、`BUILTIN\Administrators`（`S-1-5-32-544`），均为完全控制，并带 `(OI)(CI)` 让子对象继承。实现使用 .NET 的 `DirectorySecurity` 和 SID，不依赖本地化的账户名，中文/英文系统行为一致。
- **逐文件 SHA-256 与解压后复核**：解压每个 zip 条目时直接从条目流计算 SHA-256；解压阶段拒绝越界路径、重复条目、带 `:` 的路径和符号链接条目。启动 PowerShell 之前会再次遍历整个工作目录：拒绝重解析点（junction/符号链接），拒绝清单之外的任何文件或目录，要求内嵌的 22 个文件全部存在并逐个重算磁盘上的 SHA-256 与解压时的摘要比较，同时重新校验根目录和每个子对象的 DACL。任何一项不符都会中止，不会启动脚本。
- **管理员运行时强制 High 完整性标签**：当 `WindowsPrincipal.IsInRole(Administrator)` 为真时（右键「以管理员身份运行」的典型情况，进程为高完整性级别），在解压任何内容之前给工作目录设置 High 强制完整性标签并带 `(OI)(CI)` 继承（SDDL `S:(ML;OICI;NW;;;HI)`，等同于 `icacls <目录> /setintegritylevel "(OI)(CI)H"`）。随后创建的所有文件和子目录都会继承 High 标签；安装器会校验根目录的标签带继承，并且每个子对象实际生效的标签都不低于 High。标签设置或校验失败、或目录加固失败时，安装器会直接报错中止并删除目录，不会在没有保护的情况下继续运行。按 Windows 强制完整性控制（MIC）的 no-write-up 规则，中等完整性（Medium IL）的同用户进程不能写入、替换或删除这些 High 标签的临时脚本和资源（即使 DACL 中当前用户有完全控制）；这堵住了「管理员安装器读取被同用户篡改的临时脚本」的提权路径。安装器自身保持高完整性，可以在 `finally` 中正常清理这些文件。
- **清理**：无论成功、失败还是校验中止，`finally` 都会尝试递归删除工作目录；如果因文件被占用等原因删除失败会被忽略，极端情况下目录可能残留在 `%TEMP%`。

### 残留风险与边界

- **校验到启动之间的 TOCTOU**：从最后一次复核完成到 PowerShell 打开并读取脚本之间仍有极短的时间窗。**管理员运行时**，该时间窗由 High 完整性标签兜底：工作目录及其中文件都是 High，Medium 完整性的同用户进程无法修改；能修改它们的进程已经是 High/管理员级别，不存在额外提权。**非管理员运行时**不设置 High 标签（普通权限也设置不了高于自身的标签），同用户的其他 Medium 进程本来就有同等权限，可以在复核之后、PowerShell 读取之前替换临时文件。此时篡改不能给攻击者带来超出其现有权限的能力，所以这个场景**不是权限边界**；随机目录、受限 DACL（对当前用户 SID 仍授予完全控制，拦不住同用户进程）和哈希复核只能降低误改/抢改概率，不构成对同用户攻击者的防御。
- **管理员运行时的目录创建窗口**：工作目录从创建到打上 High 标签之间存在一个很短的窗口；随后解压前会检查目录为空，抢放内容会导致中止。理论上预先在该窗口内打开目录句柄的竞态没有做额外的原子化处理，而且需要精确命中随机目录名，不在本次加固的保证范围内。
- **不在本次加固范围**：操作系统、.NET Framework 或 PowerShell 自身被攻破；已经以 High 完整性或管理员权限运行的恶意进程；`install.ps1` / `uninstall.ps1` 自身逻辑的缺陷。若 `%TEMP%` 所在文件系统不支持 ACL 或完整性标签，安装器会中止（而不是降级为无保护运行）。
- `-EncodedCommand` 的脚本只存在于安装器进程内存和传给 PowerShell 子进程的命令行参数中，不写入磁盘；能读取高完整性进程内存或命令行的攻击者已经拥有更高权限。

## 在线获取最新版（可选）

在线模式独立于离线安装路径：不点击「在线获取最新版（联网）」时，安装器不会发起任何网络请求。点击后的流程：

1. 通过 `https://api.github.com/repos/pdicctv/qwen-code-skin/releases/latest` 获取最新稳定 Release 与资产列表；
2. 找到名称严格为 `QwenCodeSkin-Setup.exe` 的资产，读取大小与 GitHub 计算并返回的 `sha256:` 摘要；
3. 用 `Accept: application/octet-stream` 下载该资产，保存到本次的加固临时目录；
4. 下载完成后重新计算文件 SHA-256；与摘要不一致、大小不符或超时都会中止并删除文件；
5. 在界面上显示 GitHub Release 标签、下载文件版本和当前内置版本，用户选择「是」才启动下载的新安装器。

网络与文件限制：

- 只允许 HTTPS；只允许 `api.github.com`、`github.com` 和 `*.githubusercontent.com` 域名；拒绝带凭据或非默认端口的地址；手动处理重定向，最多 6 次。
- Release JSON 最多 2 MiB；安装器最大 64 MiB，且必须与 API 返回的资产大小一致；请求超时与读取超时分别为 30 秒 / 60 秒（下载头）与 120 秒（下载读取）。
- 下载到与离线安装相同的受限 ACL / 管理员 High 完整性标签临时目录；失败或用户取消时尝试删除该目录，若目录正被系统扫描/占用则可能暂时残留。
- 在线模式不请求或保存 GitHub 凭据，使用未登录 API；同一 IP 每小时 60 次的限额可能触发，届时提示稍后重试并保留离线安装。
- 下载过程中可直接关闭窗口取消：会取消请求、中止当前连接并尽力清理本次下载；实际安装 / 卸载期间仍禁止关闭。

信任边界：

- 在线模式目前没有额外的发布签名；它依赖 GitHub 账号 / HTTPS 以及 GitHub API 返回的 SHA-256 摘要。若需要“即使 GitHub 发布端被篡改也能识别”的来源认证，应另行引入发布签名。
- 校验通过后启动的仍是下载的安装器，它会在自己的进程内重新解压、逐文件校验内嵌 payload 并执行安装逻辑；本安装器不会直接执行下载的 zip 或脚本。
- 成功启动下载的新安装器后，其临时副本会留在 `%TEMP%\QwenCodeSkinSetup-…`，本次不强行删除正在运行的文件，交给系统临时目录清理。

## 已知限制

- **没有代码签名**：分发给别人时 Windows SmartScreen 可能提示「Windows 已保护你的电脑」；需要购买/配置代码签名证书后才能消除该提示。
- **在线模式依赖 GitHub 网络与 API**：无法访问 `api.github.com` / 下载域名、触发未登录 API 限流，或最新 Release 没有完整的安装器资产时会失败；请改用离线安装。在线模式没有独立发布签名，信任基础仍是 GitHub 账号与 HTTPS。
- **在线成功后可能留下临时副本**：新安装器启动后，其下载时的临时 exe 无法在仍运行时删除；系统临时目录可能保留一个约 4.6 MB 的文件，待系统清理。
- **不主动提权**：若 Qwen Code Desktop 装在 `Program Files` 等受保护目录，用户需要右键「以管理员身份运行」安装器。
- **非管理员运行时的临时目录不是安全边界**：同用户进程在复核之后替换脚本无法防御（见上文「残留风险与边界」），但安装器本身也只有该用户的权限，不会因此提权。
- **仅中文界面**：安装脚本输出也是中文；英文界面留待后续。
- **依赖系统 PowerShell 5.1 与 .NET Framework 4.x**：Windows 10/11 默认具备；若被组策略限制 `ExecutionPolicy Bypass` 或 PowerShell 不可用，安装器会报错并在日志中显示。
- 安装器不包含 Qwen Code Desktop 本身，只负责给已安装的 0.35.0 皮肤入口打补丁并部署皮肤资源。
