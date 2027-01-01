# UI 回归测试（隔离无头浏览器）

`run-ui-tests.cjs` 用本机 Edge / Chrome 的无头模式（CDP）加载仓库当前的 `qwen-skin.css`、`qwen-skin.js`、`qwen-skin-ambient.js`、`themes.js` 与 `fixture-*.html`，验证前端行为。它不会启动或修改真实的 Qwen Code Desktop、已安装皮肤或用户偏好；浏览器配置目录建在系统临时目录，结束后删除。

## 运行

需要 Node.js 22+（全局 `WebSocket` / `fetch`）以及 Microsoft Edge 或 Google Chrome。仓库的 `build.ps1 -NoZip` 会自动调用本测试；找不到浏览器时会打印跳过信息并退出 0。

```powershell
# 全部（约数十秒）
node test-ui/run-ui-tests.cjs

# 只跑某一组：selectors | a11y | prefs | vault | drag | layout | dock | fallback
node test-ui/run-ui-tests.cjs a11y
```

可用环境变量：`QWEN_SKIN_REPO`（默认为仓库根目录）、`QWEN_SKIN_EDGE`（浏览器 exe 路径，自动探测常见 Edge/Chrome 安装位置）、`QWEN_SKIN_FIXTURE_PORT`（默认 18765）、`QWEN_SKIN_CDP_PORT`（默认 9334）。两张证据截图写到系统临时目录（`qwen-skin-ui-*.png`）。

## 覆盖范围

- `fixture-selectors.html` — 宿主欢迎页真实结构（`data-welcome-header`、普通模式与 `data-brand-only`）以及旧 `13krd` 哈希类名诱饵：验证稳定选择器命中、标题/副标题/::before/::after、中英文案与 ≤760px 响应式规则，旧哈希类名不再生效。
- `fixture-a11y.html` — 真实键盘事件（`Ctrl+Shift+K`、Tab / Shift+Tab、Escape、`Ctrl+Shift+~`、热键录制模式）：焦点陷阱与循环、跳过隐藏控件、录入模式不被破坏、关闭后恢复到可见触发元素、回退到可见 dock / ✿ / 看板娘或 body，以及语言热重建后的焦点。
- `fixture-prefs.html` — 滑杆快路径（只更新自身读数/CSS 变量，不重写面板）、持久化（localStorage + Cookie + 重载）、复选项/分段按钮/热键/重置/切主题、壁纸滤镜类（无模糊时不挂 filter）、环境粒子画布的开关与清空、浅色/深色主题对比度关键值；皮肤按钮拖动后不误触打开面板、位置持久化 / 重载恢复 / 窗口缩放夹紧、锁图标默认隐藏且仅悬停显示、点击锁定 / 解锁且不打开面板、锁定后忽略拖动、位置还原按钮与 `Ctrl+Alt+R` 快捷键、原版外观下紧凑模式仍生效、「恢复默认参数」重置紧凑 / 锁定 / 位置。
- `fixture-vault.html` — 同源 `/boot` 桩页通过真实 iframe 发回 vault 消息：首次导入与 `replaced:true` 的不同提示（严格布尔判断）、英文开场 `kickerEn/titleEn/lineEn`、语言重建后焦点、大小写 token 键过滤；DIY 图片损坏或缺失时主题卡 / 壁纸 / 开场背景、圆形头像、Q 版 / 正比挂件与开场立绘的通用图片回退。
- `fixture-drag.html` — 文件拖放仅在面板打开且目标位于 DIY 投放区时拦截；其他区域透传；拖入/离开/结束/关闭面板的 `.qs-dragover` 清理；DIY 内 drop 才真正发起 vault 导入。
- `fixture-layout.html` — 复刻 Qwen Code Desktop 0.35.0 的紧凑侧栏/完整侧栏几何（720×480 与 1280×960）：紧凑侧栏下皮肤按钮收为图标圆形且不遮挡输入的 Workspace 选择器与 composer；完整侧栏下保留带文字的胶囊且不遮挡 composer；面板三档紧凑模式（跟随宿主 / 始终紧凑 / 始终标准）在两种宿主布局下的外观切换。

`contrast-calc.cjs` 是计算 WCAG 对比度的辅助脚本，用于核对浅色主题修正前后的关键颜色；不参与自动门禁。

当前回归套件共 150 条 UI 断言（含每组页面的未捕获异常检查）。
