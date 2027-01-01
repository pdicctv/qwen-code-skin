[简体中文](README.md) | **English**

<img width="1920" height="1088" alt="Qwen Code Desktop skin poster" src="docs/images/poster.png" />

# Lady Qwen · Qwen Code Desktop Skins

A desktop skin for the **official Qwen Code Desktop 0.35.0 (Windows)**, porting the seven theme asset sets from [NanmiCoder/qwen-skin-plugin](https://github.com/NanmiCoder/qwen-skin-plugin) (the Qwen desktop skin plugin, `.qianwen-skins` v1.1.0).

Official Qwen Code Desktop repository: [QwenLM/qwen-code](https://github.com/QwenLM/qwen-code) · Download: [latest Qwen Code Desktop](https://github.com/QwenLM/qwen-code/releases/tag/desktop-latest).

> Unofficial project; not affiliated with Qwen / Alibaba. It modifies Qwen Code Desktop's Web Shell assets locally, so you may need to reinstall the skin after upgrading Qwen Code. The bundled `uninstall.ps1` restores the official look.

## v2.0.3 highlights

- **Skin button**: draggable and lockable (hover to reveal a small lock badge at its top-right) with one-click position reset; "Reset position", `Ctrl + Alt + R` and "Reset to defaults" all return to the **v2.0.0 bottom-left position** (`left: 66px` / `bottom: 22px`).
- **Compact mode**: under "Motion & visual fine-tuning" → "Skin button" choose `Auto (host)` / `Always compact` / `Always standard`; it keeps working after switching back to the default look.
- **DIY and authoring prompt**: missing or undecodable DIY images fall back to generic artwork; the Chinese and English AI authoring prompts now include an execution contract and a stronger self-check.
- **Installer and releases**: the installer can optionally fetch the latest stable installer online (SHA-256 verified, cancel by closing the window); GitHub Actions now tests, builds and uploads a draft Release.

## How to use it right now

- Click the round **"Skin"** avatar button at the bottom-left of Qwen Code (or press the default `Ctrl + Shift + K`) to open the skin panel. Starting in v2.0.3 the button can be dragged and locked, and "Reset position" returns it to the v2.0.0 bottom-left position.
- Seven themes: Velvet Veil, Porcelain Starlight, Cloud Milk-Tea, Neon Cyber, Sakura Twilight, Ink & Jade, and Amber Atelier. Wallpapers, intro portraits, chibi avatars, and chibi / full-body artwork all come from the original Qwen skin plugin assets; the color palettes, badges, welcome messages, intro copy, and mascot lines also come from the original themes. The round avatar on the bottom-left "Skin" button now correctly shows the active theme's chibi portrait (fixing an earlier fallback that cropped the wallpaper). The wide intro art (Velvet Veil, Porcelain Starlight) is now full-bleed and fades into the copy instead of showing as a rectangular card; intro titles no longer wrap, and the bottom skip hint is back on screen.
- Velvet Veil is used by default. Clicking a card switches instantly, and **the current selection is remembered** (in a browser cookie, so it survives Qwen Code's port change on every restart).
- The **"Switch to default look"** button at the bottom-right of the panel immediately restores the official UI; the "Skin" button stays (if "Hide the bottom-left 'Skin' button" is enabled, it stays hidden after switching as well; bring it back with the ✿ icon on the left or the default `Ctrl + Shift + K`).
- `Esc` closes the panel. The default `Ctrl + Shift + K` reopens it at any time (you can rebind it under "Keyboard shortcuts").
- **Keyboard shortcuts**: defaults are `Ctrl + Shift + K` for the skin panel, `Ctrl + Shift + H` to hide / show the interface, `Ctrl + Shift + ~` to hide / show the ✿ icon (requiring "Hide the bottom-left 'Skin' button"), and `Ctrl + Alt + R` to reset the skin button position. The "Keyboard shortcuts" section at the bottom of the panel lets you click each shortcut to rebind it: any key combination is accepted (including Shift-only combos and combos with or without Ctrl/Alt/Win; combos reserved by Windows may not reach the app), duplicate bindings are allowed — saving shows a duplicate notice, and pressing the key fires every matching action; press `Esc` to cancel while recording. Use "Reset shortcuts" to restore the defaults; custom bindings are remembered.

<img width="1190" height="253" alt="Keyboard shortcuts panel" src="docs/images/keyboard-shortcuts.png" />

- `Ctrl + Shift + 0` is the original Qwen plugin shortcut, but it is captured by the browser inside Qwen Code's WebView2, so this project does not promise it; use the "Switch to default look" button in the panel instead.
- **Hide interface (focus mode)**: expand "Motion & visual fine-tuning" at the bottom of the panel → check "Hide interface (focus mode)" (default `Ctrl + Shift + H`, rebindable under "Keyboard shortcuts"; the shortcut is also shown next to the toggle). This hides Qwen Code's main UI, leaving only the wallpaper, falling petals, the bottom-left "Skin" button (or the ✿ icon if the button is hidden), and the bottom hint. Use the "Show UI" button in the bottom hint, or press the same shortcut again, to bring it back. This setting lives only in the Lady Qwen skin panel and **does not modify Qwen Code's native settings page**.
- **Hide the "Skin" button**: the "Hide the bottom-left 'Skin' button" toggle in the same row tucks the bottom-left button away for a completely unobstructed wallpaper. When hidden, a small **✿** icon appears in the left icon rail (just above the settings gear) without the word "Skin"; click it to open the skin panel, or use the panel shortcut (default `Ctrl + Shift + K`); uncheck the toggle to restore the button. The preference is remembered, and the button stays hidden after switching to the default look. With the button hidden, the default **`Ctrl + Shift + ~`** (rebindable under "Keyboard shortcuts") hides / restores this ✿ icon; when the toggle is checked, a tip appears next to it with the current shortcut. The state is remembered (the panel shortcut still opens the panel while the icon is hidden; the ✿ shortcut does nothing when "Hide the bottom-left 'Skin' button" is off).

- **Compact skin button mode**: expand "Motion & visual fine-tuning" → "Skin button" at the bottom of the panel to choose `Auto (host)` (default; keeps the host's compact-sidebar rule that collapses the button to a round avatar), `Always compact` (round avatar even on the desktop layout), or `Always standard` (keeps the labelled "Skin" pill even in the host's compact layout). Compact mode applies to the button itself and keeps working after switching back to the default look.
- **Drag, lock and reset the skin button**: drag the button to move it; the position is remembered, dragging does not accidentally open the panel, and the button is clamped inside the viewport when the window shrinks or is resized. Hover over the button to reveal a small lock badge at its top-right corner — click it to lock and click again to unlock; the badge tucks away when the pointer leaves. You can also use "Lock skin button position" in the panel, click "Reset position", or press the default `Ctrl + Alt + R` (rebindable under "Keyboard shortcuts") to reset the position. Locking prevents dragging (clicking still opens the panel); "Reset position" returns the button to the v2.0.0 bottom-left position (66px from the left and 22px from the bottom). "Reset to defaults" also resets compact mode, locking and position.

<img width="1176" height="433" alt="Theme gallery" src="docs/images/themes.png" />

- **DIY custom skin packs**: the "Custom & external skin packs (DIY)" area at the top of the panel offers three entry points: "Copy AI authoring prompt" (copies a complete prompt for generating a `.qwskin.zip`, ready to send to Qwen / Claude Code / Codex / Antigravity or any other AI), "＋ Import skin pack" (choose `.qwskin.zip` / `.zip` / `.json`), and "Paste JSON" (paste AI-generated skin-pack JSON into the expanded box, then use "Parse & preview" or `Ctrl+Enter` to import). You can also drag a skin pack directly onto the DIY area; it highlights while dragging. After import it is applied automatically and appears in the theme grid with a `DIY ·` badge, and it remains available after restarts. Custom skin cards have a "Delete" button in the top-left corner; after confirmation the pack is removed from the local vault. If you delete the active theme, it falls back to a built-in theme. A pack's `defaults` (wallpaper opacity, alignment, corner style, etc.) apply when switching to or importing that theme; both `--ty-*` and `--qw-*` tokens are written to the page root (switching themes clears tokens left over from the previous theme). Custom skins are stored in `%USERPROFILE%\.qwen-code-skin\vault\`; the local vault listens on `127.0.0.1:43177` and only accepts Qwen Code page requests carrying the install token. `install.ps1` copies the server files to `%USERPROFILE%\.qwen-code-skin\server\` and starts them from that stable directory, and writes `QwenCodeSkinVault` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` for logon autostart (so moving or deleting the downloaded repository later does not break autostart). When DIY is unavailable (service not running or token invalid), the panel shows "Local skin vault is offline or the token is invalid — re-run install.ps1." If the service was not running when the page loaded, opening the panel rechecks and reconnects once, with no page refresh needed.

- **Automatic DIY image fallback**: when a DIY pack image is missing or fails to decode, theme cards, the wallpaper and the intro backdrop fall back to the default built-in wallpaper; the round avatar and mascot fall back to the generic chibi or full-body art for their mode; and the intro art falls back to the generic intro image, so nothing appears blank or broken. Correctly loaded DIY images are still shown as designed.
- **Improved AI authoring prompt**: the Chinese and English "Copy AI authoring prompt" texts now include an execution contract, art / transparency / hand checks, a single opaque `#RRGGBB` rule for core colors, a more complete packaging self-check, and a final quality checklist.

<img width="1167" height="155" alt="DIY custom skin packs" src="docs/images/diy.png" />

## UI language (follows Qwen Code Desktop / the system)

The skin UI detects its language automatically using the following priority; there is no manual switch (none is needed):

1. **Qwen Code Desktop's UI language** — Qwen Code's merged `general.language` setting (the same as `/language ui` or Language on the settings page; built-in locales `en / zh-CN / zh-TW / ru / ar`; precedence: system settings > current workspace `.qwen/settings.json` > user `~/.qwen/settings.json` > default `auto`). Qwen Code Desktop's settings page usually writes the selection into the **workspace** settings, so both places are read; `auto` or an empty value counts as unset. `zh*` displays Chinese; anything else displays English. A snapshot is stored in `vault-config.js` at install time; after that, every time the skin panel opens, the local vault **re-reads the merged value in real time**. Changing the desktop language and reopening the panel takes effect immediately — no skin reinstall needed.
2. **System language** — when the desktop has no `general.language`, the skin uses `navigator.language` (`zh*` → Chinese, otherwise English).
3. Fallback when neither the desktop nor the system language is available: English.

   <img width="580" height="146" alt="Chinese UI" src="docs/images/language-cn.png" />

   <img width="577" height="159" alt="English UI" src="docs/images/language-en.png" />

The "Copy AI authoring prompt" output follows the same rule (Chinese / English versions). English names, subtitles, badges, descriptions, welcome messages, intro copy, and mascot lines are provided for the seven built-in themes (`THEME_EN` in `qwen-skin.js`); DIY skin packs display the author's original text and are not machine-translated.

## Cursor tracking, motion, and adjustable options

- **Cursor tracking**: moving the pointer makes the wallpaper and soft glow drift slightly in 2.5D parallax; along the cursor trail, the active theme's falling petals / stardust / gold foil are sprinkled. **There is no cursor halo** (the glow circle has been completely removed).
- **Click effects**: clicking the page (outside the skin panel) produces a single expanding ripple and a theme-colored particle burst.
- **Ambient motion**: the wallpaper slowly "breathes" every 30 seconds by default, scaling between 1.035 ↔ 1.125. Use "Wallpaper breathing zoom" under "Motion & visual fine-tuning" to adjust the amplitude (0–20%, default 9%, corresponding to 0.09 extra zoom; at 0% it stays at the static baseline of 1.035), and "Wallpaper breathing speed" to adjust the speed (0.2–3.0×, default 1.0×; period = 30 seconds ÷ speed multiplier). The aurora pulses every 7.5 seconds; background petals use the original `ambientEngine.js` sakura setup from the Qwen plugin (original petal sprites, 30 particles, 3 colors, cursor nudging / sway / spin / loop-and-respawn), instead of the old hand-drawn top-right→bottom-left wind field. All colors come from the active theme's `particleTheme`.

   <img width="600" height="300" alt="Motion demo" src="docs/images/motion-demo.gif" />

- **Full-screen intro**: launching Qwen Code shows the active theme's portrait + badge + large title + welcome message, then dismisses after about 5 seconds; click anywhere or press `Esc` to skip. It plays once per launch by default; you can change it to once a day / every refresh / off, or click "▶ Preview intro animation" in the panel. Tall portraits remain centered and floating; 16:9 wide portraits are full-bleed and fade from the left into the copy.

<img width="1920" height="1001" alt="QwenCode cover image" src="docs/images/cover.png" />

- **Bottom-right companion mascot**: three states — Hidden / Chibi / Full-body; click it and it says a random line from the active theme's `mascotLines`. You can drag the mascot's position directly (clamped to the window), resize it with the mouse wheel over the mascot (5% per step), or use the "Mascot size" slider (50–150%); its position and size are remembered.
- **Motion & visual fine-tuning** (expand at the bottom of the skin panel): 7 toggles (Click sparkles, Ambient particles & cursor trail, 2.5D parallax & breathing motion, Full-screen intro on startup, Hide interface (focus mode), Hide the bottom-left "Skin" button, Lock skin button position); 10 sliders (Wallpaper opacity 10–100%, Wallpaper depth blur 0–14px, Wallpaper breathing zoom 0–20% (default 9%), Wallpaper breathing speed 0.2–3.0× (default 1.0×), Sidebar & input frosted glass 45–98%, Message bubble opacity 10–100% (default 80%), Center reading scrim 0–100%, Wallpaper horizontal framing 20–100%, Mascot opacity 20–100%, Mascot size 50–150% (default 100%)); Corner style (Soft & cute / Classic balance / Sharp tech); Bottom-right companion mascot (Hidden / Chibi / Full-body); Intro playback (Every launch / Once a day / Every refresh); Skin button (Compact mode: Auto (host) / Always compact / Always standard; lock position; reset position); "Preview intro animation" and "Reset to defaults" (restore the current theme's `defaults`).
- All preferences are stored in cookies and persist across a Qwen Code restart; "Switch to default look" only disables the skin and does not lose preferences. When the skin is off or the system has reduced motion enabled, animations stop automatically and no background loops are kept running.

<img width="1175" height="575" alt="Panel options" src="docs/images/menu.png" />

## What's in the package

| File | Purpose |
| --- | --- |
| `qwen-skin.css` | Skin styles: wallpaper layer, frosted sidebar, translucent composer card, gradient headings, wallpaper breathing / aurora animation, variables for all 7 themes, skin panel, fine-tuning widgets, full-screen intro, companion mascot, skin button (compact / standard, locked / dragging states), and three corner styles |
| `qwen-skin-ambient.js` | The original Ambient Engine from the Qwen plugin (ported as-is, 18.6 KB): original sakura petal lifecycle, cursor nudging, sway and spin; drives the ambient background particles |
| `qwen-skin.js` | Theme switching, skin panel, fine-tuning widgets, Cookie persistence, skin-button dragging / locking / position reset and compact mode, generic fallback for DIY images, pointer parallax / trailing particles / click ripples, full-screen intro and mascot interaction; passes the active theme's `particleTheme` and toggles to the original Ambient Engine |
| `themes.js` | Metadata for 7 themes generated from Qwen's `skin.json` (names, subtitles, badges, welcome messages, intro copy, mascot lines, `--ty-*` color tokens); the three asset fields point to deduplicated relative paths |
| `assets/themes/<id>/` | One `wallpaper.jpg` per theme (7 files) |
| `assets/shared/` | Five deduplicated portraits: `mascot-chibi.png` (chibi, shared by all 7 themes), `mascot-fullbody.png`, `mascot-fullbody-alt.png`, `intro-porcelain.png`, `intro-velvet.jpg` |
| `skinPack.js` | Qwen's original skin-pack parser / validator (supports `.qwskin.zip` / `.json`) and the Chinese/English AI authoring prompt |
| `skin-vault.cjs` | Local DIY skin vault (`127.0.0.1:43177`): imports, deletes and persists custom skins across restarts; writes `themes.json` atomically and quarantines corrupt stores; validates Host / Origin / Referer and the install token |
| `install.ps1` | Generates index.html / gzip, copies the skin files, creates the vault token and `vault-config.js`, installs the vault service into a stable directory and registers logon autostart; refreshes an unskinned backup first, stages assets and swaps page/assets with rollback on failure; `-Restart` prefers a graceful restart, `-Force` allows force-killing |
| `uninstall.ps1` | Restores index.html byte-for-byte and rebuilds gzip; removes the skin files, the vault autostart entry and installer-generated stable copies (custom skin data is kept) |
| `html-patch.ps1` | Shared install/uninstall helpers for inserting and removing the skin HTML block (line-based insertion keeps it byte-reversible) |
| `test-roundtrip.ps1` | Automated check: original index.html (LF/CRLF variants) is written to disk as UTF-8, installed, then uninstalled with the SHA-256 matching the original; repeated installs hash identically; no BOM is written |
| `test-vault-auth.cjs` | Automated check: vault token, Host, Origin and Referer checks; import → delete round trip (including `defaults` passthrough); malformed requests, port conflicts, corrupt stores and write-failure safeguards; the old GET `/delete` still returns 404 |
| `test-skinpack.cjs` | Automated check: fallback IDs for non-ASCII skin names are unique and stable, while ordinary ASCII slugs are unchanged |
| `locate.ps1` | Auto-locates Qwen Code Desktop's Web Shell (registry uninstall info + common install directories) |
| `app-backup/index.html` | Untouched official original index.html (Qwen Code Desktop 0.35.0, LF) used as the round-trip test baseline |
| `validate.cjs` | Dependency-free static validation: JS syntax, CSS braces, asset references for 7 themes, orphan / duplicate asset / BOM checks |
| `build.ps1` | One-command validation → optional install → rebuild the release package `qwen-code-skin.zip` in the repository's parent directory and print its size and SHA-256 |
| `installer/` | One-click installer source (C# WinForms): embedded skin payload, `build-installer.ps1`, icon and [notes](installer/README.md) (currently Chinese); builds the single-file `QwenCodeSkin-Setup.exe` (output outside the repository) |
| `.github/` | GitHub Actions release workflow and script: runs tests, builds the zip/installer and checksums, and uploads them to a draft Release |
| `docs/images/` | README documentation images (9 files, about 4.5 MiB, including the keyboard-shortcut panel); not used by the skin at runtime |

## Install / update

Requirements: **Windows 10/11** with the official **Qwen Code Desktop 0.35.0** installed. The built-in PowerShell 5.1 and .NET Framework 4.x are sufficient. Administrator rights are usually not required; if Qwen Code Desktop is installed in a protected directory, or the installer reports that it lacks write permission, run the installer as administrator.

### Option 1: one-click installer (recommended)

1. Open the [latest Release](https://github.com/pdicctv/qwen-code-skin/releases/latest) and download [QwenCodeSkin-Setup.exe](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/QwenCodeSkin-Setup.exe). For checksum verification, also download [SHA256SUMS.txt](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/SHA256SUMS.txt).
2. Double-click `QwenCodeSkin-Setup.exe`. It locates Qwen Code Desktop's Web Shell automatically; if it cannot find it, click "Browse…" and choose the installation directory or its `runtime\qwen-code\lib\web-shell` folder.
3. By default, click "Install / Update skin" to install offline from the embedded payload. You can also click "Fetch latest version online (network)" to load the latest stable Release from GitHub, download the official installer, verify its SHA-256 digest, and then be asked whether to launch it; you can close the window to cancel during the download. "Restart Qwen Code Desktop after installation (recommended)" is checked by default; the installer shows progress and live logs and reports success or failure when done.
4. When it finishes, click the "Skin" button at the bottom-left of Qwen Code, or press the default `Ctrl + Shift + K`, then choose a theme.

Notes:

- The installer is a single executable (.NET Framework WinForms) with the install scripts, skin code, and assets embedded. "Install / Update skin" is fully offline and needs no network. Only the optional "Fetch latest version online (network)" action contacts the GitHub API; it downloads the official installer, verifies its SHA-256 digest, enforces size limits and timeouts, and asks for confirmation before launching. Closing the window during the download cancels it; a failed online fetch leaves offline installation available. Run it again to update an existing installation. The current latest Release is **v2.0.3**.
- The online action uses the unauthenticated GitHub API; the 60 requests-per-hour limit per IP may apply. If exhausted, it suggests retrying later, and offline installation remains available.
- The exe is not code-signed yet, so Windows SmartScreen may warn on the first launch. Confirm the file came from this repository's Release and verify its SHA-256 against `SHA256SUMS.txt`. Check command: `Get-FileHash .\QwenCodeSkin-Setup.exe -Algorithm SHA256`.
- If Qwen Code is running and you have not enabled automatic restart, the installer asks for confirmation first. "Force-close old processes if they do not exit within 10 seconds" can lose unsaved work and is off by default.
- The installer also provides "Uninstall (restore original look)"; see the "Uninstall" section below.
- If you cannot run the exe or prefer a manual install, use the zip / script method below.

### Option 2: zip + script (for manual installs / troubleshooting)

Download [qwen-code-skin.zip](https://github.com/pdicctv/qwen-code-skin/releases/latest/download/qwen-code-skin.zip) from the [latest Release](https://github.com/pdicctv/qwen-code-skin/releases/latest) and extract it. In the extracted project directory, open PowerShell and run (the scripts are UTF-8 with BOM; `-ExecutionPolicy Bypass` bypasses the default script execution policy):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restart
```

`install.ps1` automatically locates Qwen Code Desktop's Web Shell (`...\runtime\qwen-code\lib\web-shell`). If it is installed in a non-standard location, specify it explicitly:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -AppRoot "D:\Apps\Qwen Code Desktop\runtime\qwen-code\lib\web-shell" -Restart
```

The install script is idempotent: it first removes any old `QWEN_CODE_SKIN_START … END` block from index.html, then writes the new block at the start of the line containing `</head>`; the original bytes (including the two-space indentation before `</head>`) are preserved, so uninstall restores index.html byte-for-byte (gzip is compressed again, so only the decompressed content is guaranteed identical). Before installing, it also backs up the unskinned original `index.html` to `%USERPROFILE%\.qwen-code-skin\backup-before-install\index.html`.

`install.ps1` copies `skin-vault.cjs` and `skinPack.js` to `%USERPROFILE%\.qwen-code-skin\server\` and starts them with Qwen Code's bundled Node from that stable directory, then writes `QwenCodeSkinVault` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` for logon autostart. It also creates (or reuses) `%USERPROFILE%\.qwen-code-skin\vault-token` and writes a token-bearing `vault-config.js` into the Web Shell. **Moving or deleting the downloaded repository afterwards does not affect autostart.**

`-Restart` asks Qwen Code Desktop to exit gracefully and waits 10 seconds; if it still has not exited, it does not force-kill by default and instead tells you to fully quit and reopen it manually. To force-kill the old process automatically, use `-Restart -Force` (useful when migrating from the older force-kill behaviour). You can also finish the install and fully quit and reopen Qwen Code Desktop manually.

### After upgrading Qwen Code Desktop

> **After a Qwen Code update, the official installer overwrites `runtime\qwen-code\lib\web-shell\index.html`, so the skin entry is lost.** Whichever method you used before, just run the installer or `install.ps1 -Restart` again; major versions that change frontend class names may also require style adjustments.

Skin preferences and DIY skin data survive reinstalling / upgrading Qwen Code: preferences live in cookies, and custom skins live in `%USERPROFILE%\.qwen-code-skin\vault\`.

### Troubleshooting

- **The installer cannot find Qwen Code Desktop?** Click "Browse…" and choose the Qwen Code Desktop installation directory, or its `runtime\qwen-code\lib\web-shell` folder.
- **SmartScreen / antivirus warning?** The exe is currently unsigned, so a warning may appear. First confirm it came from this repository's Release, then verify it against `SHA256SUMS.txt`. If you cannot run the exe, use Option 2.
- **Online fetch failed?** The action needs access to the GitHub API and download hosts; a restricted network, GitHub API rate limiting, or incomplete assets on the latest Release will produce an error with the reason. Continue with the offline "Install / Update skin" action or retry later.
- **Installed successfully but the skin does not show?** Fully quit and reopen Qwen Code Desktop (not just close the window), then click the bottom-left "Skin" button or press the default `Ctrl + Shift + K`.
- **No write permission?** Close the installer, right-click `QwenCodeSkin-Setup.exe` and choose "Run as administrator", or check the permissions on the Qwen Code installation directory.
- **Local skin vault offline / DIY unavailable?** The seven built-in themes still work. Re-run the installer or `install.ps1`, confirm Qwen Code's bundled Node is available, and check that port `127.0.0.1:43177` is not in use by another program.
- **Do I need to uninstall the old version before upgrading?** No. The installer / `install.ps1` updates the existing skin in place and keeps preferences. To go back to the official look, use "Uninstall (restore original look)" in the installer or `uninstall.ps1`.

## Development, validation, and packaging

After changing the source, the recommended path is the one-command script (validate, optionally install, then rebuild the release package):

```powershell
# Validate + package only (do not install)
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1

# Validate + install (no restart)
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Install

# Validate + install + restart Qwen Code + package
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Restart
# If Qwen Code Desktop does not exit gracefully within 10 seconds and should be force-killed:
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Restart -Force
```

You can also run just `node validate.cjs`. It checks that all seven themes' `wallpaperImage / introImage / mascotImage / mascotFull` in `themes.js` exist, that no assets are left unreferenced, that no assets have duplicate content, and that PowerShell scripts carry a UTF-8 BOM.
`build.ps1` prefers Qwen Code Desktop's bundled Node and falls back to `node` on PATH.
Before installing, `build.ps1` also runs `test-skinpack.cjs` (DIY skin IDs, English intro fields, token validation and the Chinese/English authoring prompts, 82 assertions), `test-roundtrip.ps1` (a real UTF-8 disk HTML injection/uninstall SHA-256 round trip), `test-install-recovery.ps1` (isolated-fixture install crash recovery, rollback and token consistency, 9 scenarios), `test-vault-auth.cjs` (vault authentication, response headers, asset/storage limits and store-write safeguards, 196 assertions) and `test-ui/run-ui-tests.cjs` (150 headless Edge/Chrome UI checks; skipped automatically when no browser is found); if any step fails, installation does not proceed.

### Building the one-click installer

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\build-installer.ps1
```

The script runs `build.ps1 -NoZip` first, then uses the .NET Framework `csc.exe` to build the self-contained single-file `QwenCodeSkin-Setup.exe` (embedding the install/uninstall scripts, skin code and assets — 22 files). It defaults to `dist\QwenCodeSkin-Setup.exe` in the repository's parent directory. Add `-SkipValidate` to skip repository validation. See [installer/README.md](installer/README.md) for more detail (currently Chinese).

The installer runs with current-user privileges by default (no UAC prompt). "Install / Update skin" needs no network; the additional "Fetch latest version online (network)" action only runs after the user clicks it. It auto-detects Qwen Code Desktop and supports install / update, uninstall with restoration of the official look, optional restart after completion, and live logs; if it lacks write permission it tells you to run it as administrator. The exe is currently unsigned, so distributing it may trigger a Windows SmartScreen warning.

### GitHub Actions automated build and draft release

Pushing a `vX.Y.Z` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) (you can also run it manually from the Actions page with a tag input):

1. On `windows-latest`, it checks that the tag matches `AssemblyVersion` / `AssemblyFileVersion` in `installer/Installer.cs` and the version in `installer/app.manifest`;
2. It runs the full test suite and builds `qwen-code-skin.zip` and `dist\QwenCodeSkin-Setup.exe`;
3. Through the GitHub API it creates (or reuses) a **draft Release** for the tag, generates `SHA256SUMS.txt`, and uploads all three assets.

The workflow never publishes the release: review the version, release notes, and assets on GitHub, then publish manually. CI has no Qwen Code Desktop installation, so real-client validation still happens locally. If repository Actions permissions are restricted, allow the workflow to request `contents: write`.

## Uninstall

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1
```

Then quit and reopen Qwen Code Desktop. Uninstall restores the official index.html byte-for-byte (and rebuilds the gzip copy), and removes `assets\qwen-skin`, `%USERPROFILE%\.qwen-code-skin\server\`, `vault-launcher.vbs`, `vault-token`, and the autostart entry; custom skin data in `vault\` is preserved. It also auto-detects the install directory; for non-standard locations add `-AppRoot "…\runtime\qwen-code\lib\web-shell"`.

## How it works

- `install.ps1` adds the skin entry lines (for `qwen-skin.css`, `themes.js`, `qwen-skin-ambient.js`, `skinPack.js`, `qwen-skin.js`, and the runtime-generated `vault-config.js`) as whole lines before the line containing `</head>` in `index.html`, and copies the whole `assets\qwen-skin\` tree into the Web Shell (`themes/<id>/wallpaper.jpg` and `shared/*`); **it does not touch Qwen Code's own JavaScript code**. The server prefers `index.html.gz`, so the script recompresses it every time. It also copies the vault service to a stable directory, starts it, generates the access token, and registers logon autostart. Before writing anything, it refreshes the genuine unskinned original `index.html` backup at `%USERPROFILE%\.qwen-code-skin\backup-before-install\index.html`; assets and `vault-config.js` are staged and validated first, then swapped together with `index.html` / `.gz`, rolling back on failure.
- Every vault endpoint requires `?token=<64 hex characters>`. The service listens only on `127.0.0.1:43177`, also checks `Host`, and requires the request's `Origin` / `Referer` (if present) to be a local `http://127.0.0.1:<port>` or `localhost` page. Some WebView requests omit those headers; in that case the page puts its own loopback origin in the `origin` query parameter, and the server validates it before using it as a `postMessage` target (it no longer uses the `"*"` wildcard). Qwen Code's `Referrer-Policy: no-referrer` makes Chromium send `Origin: null` on cross-port form POSTs; the vault treats `null` as missing and still requires the install token plus a valid loopback `origin` sent back by the page. Deleting a skin uses `POST /delete`, with the same token and local-origin checks; the old state-changing GET `/delete` still returns 404. The store is written via temp file + fsync + atomic replace, corrupt `themes.json` files are quarantined without being overwritten, and a failed write leaves memory unchanged; `/ping` reports `locked` / `storeError` when writes are locked.
- All CSS is scoped under `html.qwen-skinned`; disabling the skin removes that class and also removes every inline `--ty-*` / `--qw-*` variable applied by the skin, leaving the official look intact.
- Persistence uses cookies (localhost cookies ignore the port) instead of localStorage (which would be separate for every random port), with localStorage as a fallback.
- Compatible with both light and dark palettes; among the 7 themes, Cloud Milk-Tea and Ink & Jade are light.
- UI language is decided in `qwen-skin.js` by `syncLanguage(deskCode)`: the desktop's `general.language` (the merged user + current-workspace value; install snapshot + live `/boot` value from the vault; `auto` means unset) takes precedence, with `navigator.language` as the fallback. The `STR` dictionary stores a `[Chinese, English]` pair per key; `L()` / `LT()` (with placeholders) pick the language, and `<html>` is set to `data-qs-lang="zh|en"`. CSS rules containing Chinese `content` each have a matching `[data-qs-lang="en"]` override. Every time the panel opens it re-fetches `/boot`; if the returned language differs from the current one, the panel text is rebuilt live (`modalInner` + `bindPanelNodes`) without reloading the page.

## Changelog

### v2.0.3 (2027-01-01)

- **Compact skin button mode in the panel**: the host compact-sidebar auto-collapse is now a three-way setting — `Auto (host)` (default; keeps the automatic rule), `Always compact` (round avatar even on desktop), and `Always standard` (keeps the labelled pill in the host's compact layout); the choice is remembered. Fixed compact mode not applying after switching back to the default look.
- **Draggable, lockable and resettable skin button**: drag the button to move it without accidentally opening the panel; its position is persisted and clamped inside the viewport on resize. The panel adds "Lock skin button position" and "Reset position"; a clickable lock badge appears at the button's top-right corner only while the dock is hovered and toggles locking, and a new "Reset skin button position" shortcut (default `Ctrl + Alt + R`, rebindable under "Keyboard shortcuts") resets the position. The default resting position and "Reset position" both use the v2.0.0 bottom-left position (66px from the left and 22px from the bottom); "Reset to defaults" also resets compact mode, locking and position.
- **Generic fallback for failed DIY images**: when a DIY image is missing or fails to decode, theme cards / wallpaper / intro backdrop use the default built-in wallpaper, the round avatar and mascot use the generic chibi or full-body art for their mode, and intro art uses the generic intro image — no blank or broken images.
- **Improved AI authoring prompt**: the Chinese and English prompts add an execution contract and final quality checklist, stronger art / alpha / hand guidance, a consistent opaque `#RRGGBB` core-color rule, and a more complete self-check (ID, `assets.wallpaper`, uncompressed size, field types, UTF-8 BOM, etc.). `test-skinpack.cjs` assertions: 69 → **82**; UI regressions: 117 → **150**.
- **Optional online fetch in the installer**: the single exe still defaults to the embedded offline install. The new "Fetch latest version online (network)" action loads the latest stable Release through the GitHub API, downloads the official installer, verifies GitHub's SHA-256 asset digest, and asks for confirmation before launching it. Only HTTPS and official GitHub hosts are accepted; size, timeout, and redirect limits apply; closing the window during the download cancels it and attempts to clean temporary files, and there is no silent installation or elevation. An older installer can still fetch the current release to recover after a Qwen update replaces the skin entry.
- **GitHub Actions release automation**: a tag push of `vX.Y.Z` or a manual run tests and builds the zip/installer/checksums on a Windows runner, then creates or reuses a draft Release and uploads the three assets. Publishing remains manual.

Full details: [v2.0.3 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.3).

### v2.0.2 (2026-12-30)

- **Qwen Code Desktop 0.35.0 compatibility**: updated for the new Web Shell bundles (`index-BYw09THk.js` / `index-C1lCK60P.css`); the welcome-header `data-welcome-header`, sidebar, composer and bubble hooks and styles were verified on the real 0.35.0 page; `app-backup/index.html` is synced to the untouched 0.35.0 original; in the host's compact-sidebar layout the skin button collapses into a round bottom-left floating button so it no longer covers the composer's Workspace selector, while the full-sidebar layout keeps the labelled "Skin" pill; install hints, backup baseline and documentation now target 0.35.0; the UI regression suite adds compact/full-sidebar dock-layout assertions (112 → 117).

Full details: [v2.0.2 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.2).

### v2.0.1 (2026-12-29)

#### Security & reliability

- **One-click installer**: the launcher script is no longer written to disk; it is generated in memory and passed to PowerShell via `-EncodedCommand`. The temp work directory gets a restricted DACL (current user, SYSTEM, Administrators only); when running elevated it also receives a High mandatory integrity label before extraction and is re-verified before launch. SHA-256 digests for all 22 embedded files are recorded during extraction; before launch, reparse points, unexpected files/directories and digest mismatches abort the run. A non-elevated same-user process already has equal rights, so that case is not a privilege boundary (see `installer/README.md`).
- **Vault responses and assets**: every response now sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and CSP; the bridge page uses a fresh per-response nonce (no `unsafe-inline`) and may only be framed by loopback pages; assets are limited to PNG / JPEG / WebP with declared-MIME vs magic-byte validation; SVG / GIF are rejected.
- **Vault storage limits**: at most 64 DIY skins, 34 MiB per skin, 128 MiB total store, 6 MiB per image; token count, key names (lowercase `--ty-*` / `--qw-*` only), value lengths and text fields are bounded. Imports over a limit fail without changing disk or memory; existing older stores still load, and deletion can free space.
- **Error redaction**: import/delete errors are replaced with a generic message when they contain absolute/UNC/POSIX paths, URLs, `~` or `..`; full details stay in the local `vault.log`. `/ping` lock information still exposes only reasons and error codes.
- **Install crash recovery**: an atomic journal written before commit records pre-install `index.html` / `.gz`, old assets and old-token backups with the phase; after a hard kill or power loss the next run restores the pre-install state before continuing. A completed journal is only cleaned up, never rolled back, and a pending journal for another AppRoot is left untouched. `install.ps1` also gains `-DataRoot` and `-SkipVaultStart` (for tests/isolation; defaults unchanged).
- **Input hardening**: importer, vault and frontend consistently reject uppercase token keys; token values reject quotes, backticks and the existing CSS-injection/external-URL characters (none of the built-in themes or host usage need them).

#### UI, DIY & performance

- **Stable welcome selectors**: nine CSS selectors bound to the host build hash `13krd` now use `data-welcome-header` and stable child structure, working in both normal and `data-brand-only` modes so a host upgrade that changes the hash no longer silently loses the welcome styling.
- **DIY English intro and replacement notice**: `skinPack.js` keeps optional `intro.kickerEn` / `titleEn` / `lineEn` (caps 80 / 60 / 160 chars; absent or non-string values are not stored or machine-translated, and the English UI keeps its existing fallbacks); the Chinese/English authoring prompts and validation snippets are updated. Re-importing an existing id now shows "Replaced existing skin and applied" based on the boolean `replaced` instead of the first-import message.
- **Accessibility and drag-and-drop**: focus is trapped within the open dialog for Tab / Shift+Tab and restored only to a still-visible trigger on close (dock → ✿ → mascot → body fallback); light-theme contrast is improved for import/hotkey error text, key control borders, the intro skip button and the ✿ launcher. File drags are intercepted only when the panel is open and the target is inside the DIY drop zone; everything else passes through to the host.
- **Performance and cleanup**: dragging a slider updates only its own readout and CSS variable instead of rewriting the whole panel; the wallpaper gets a `blur()` filter only while `wpBlur > 0` (saturation remains otherwise); dead CSS petals, `buildPetals()` and the unused foreground canvas are removed; the ambient engine keeps its public `init/configure/burst/setFlags/pause` API plus particle and click-effect switches.

#### Tests

- `test-vault-auth.cjs`: 79 → **196** assertions (response headers/CSP nonce, SVG/GIF/magic bytes, skin/field/store limits, legacy-store compatibility and deletion, error redaction, etc.).
- `test-skinpack.cjs`: **69** assertions (English intro fields/caps, ZIP round trip, uppercase token keys and quote/backtick rejection, etc.).
- New `test-install-recovery.ps1`: **9 scenarios, 20** `install.ps1` invocations in an isolated fixture, covering fresh/repeat installs, hard crashes around asset and index/gz swaps, full/incomplete rollback, token restoration consistency and another AppRoot's journal protection.
- New `test-ui/run-ui-tests.cjs` and five isolated HTML fixtures: **112** headless Edge/Chrome assertions (stable welcome selectors, focus trap, slider fast path, drag-and-drop scope, English intro/replacement notice, key light-theme contrast values, particles and wallpaper filter); skipped automatically when no browser is found.
- All of the above are wired into `build.ps1`.

Full details: [v2.0.1 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.1).

### v2.0.0 (2026-12-29)

#### Security & reliability hardening

- **Vault service**: malformed request targets now get a 400 and can no longer crash the process; if the port is already in use the vault fails with exit code 1 instead of pretending to run, and never sends its access token to the port occupant; `themes.json` is written via a temp file + fsync + atomic replace, corrupt stores are quarantined as `themes.json.corrupt-<timestamp>` to preserve the evidence (writes lock if quarantine/read fails); import/delete update memory only after a successful disk write, so a failure leaves memory and the page result unchanged.
- **Install script**: refreshes a genuine unskinned `index.html` backup before writing; stages and validates assets plus `vault-config.js` before replacing `assets\qwen-skin`; `index.html` and `.gz` are written atomically and any failed step rolls back to the pre-install state (including an already-installed state).
- **Frontend**: switching back to the default look now removes every inline `--ty-*` / `--qw-*` variable the skin applied, and re-enabling restores the current theme; cookie-loaded numbers, enums, booleans and hotkeys are all validated (clamped or reset to defaults); unknown theme ids in storage events no longer switch to the default theme; parallax variables now live on the skin layer and update only on change, and the ambient engine no longer spins when all effects are off or paused.
- **DIY and tests**: fallback IDs for non-ASCII skin names now get a stable hash suffix, so Chinese names no longer overwrite each other; `test-roundtrip.ps1` now performs a real UTF-8 disk round trip with SHA-256 verification (and checks that no BOM is written); added the `test-skinpack.cjs` regression; `test-vault-auth.cjs` grew to 79 checks.
- **Note**: other audit items (host hashed CSS selectors, some performance/cleanup items, vault CSP / storage count and length caps / SVG validation, installer same-user temp-directory hardening, etc.) are left for a follow-up release.

#### New features & UI

- **Keyboard shortcuts fully unlocked**: "Keyboard shortcuts" at the bottom of the panel lets you rebind "Open / close skin panel", "Hide / show interface (focus mode)", and "Hide / show the ✿ icon" (defaults `Ctrl + Shift + K`, `Ctrl + Shift + H`, `Ctrl + Shift + ~`). Any key combination works (Shift, Ctrl / Alt / Win, etc.; combos reserved by Windows may not work); bindings may duplicate other actions — saving shows a duplicate notice, and pressing the key fires every matching action; press `Esc` while recording to cancel, and use "Reset shortcuts" to restore defaults; custom bindings are saved and UI hints update with them.
- **✿ hotkey and tip**: the default shortcut for hiding the ✿ icon is now `Ctrl + Shift + ~`; it only applies while the "Hide the bottom-left 'Skin' button" option is enabled. When checked, a tip below the option shows the current shortcut.
- **Adjustable wallpaper breathing**: added the "Wallpaper breathing zoom" slider (0–20%, default 9%; 0% is a static 1.035) and the "Wallpaper breathing speed" slider (0.2–3.0×, default 1.0×; period = 30 seconds ÷ speed multiplier).
- **Draggable, resizable mascot**: drag to move within the window, resize with the mouse wheel over the mascot (5% per step), or use the "Mascot size" slider (50–150%); position and size are remembered, and clicking to talk is preserved.
- **Interface and docs**: the "Motion & visual fine-tuning" section now has 10 sliders; README images now live in `docs/images/` and are referenced with repository-relative paths; added an English README (`README_EN.md`).
- **One-click installer**: added `installer/` source and a single-file `QwenCodeSkin-Setup.exe` build (see `installer/build-installer.ps1`); auto-detects Qwen Code Desktop and supports install / update, uninstall with restoration of the official look, optional restart after completion, and live logs. Assets are embedded and no network is required; it runs with current-user privileges by default (no UAC prompt) and is currently unsigned.

Full details: [v2.0.0 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v2.0.0).

### v1.1.1 (2026-12-28)

- **Qwen Code Desktop 0.33.1 support**: the composer glass card now uses the stable `data-web-shell-composer-content` / `data-web-shell-composer` attributes instead of hashed class names; `app-backup/index.html` is synced to the untouched 0.33.1 original (LF); install hints and README version references are updated.
- **English UI**: skin panel, DIY area, buttons, and hints support English and follow Qwen Code Desktop's UI language automatically; precedence is system settings > current workspace `.qwen/settings.json` > user `~/.qwen/settings.json`; `auto` falls back to the system language, and the merged value is re-read live whenever the panel opens.
- **English theme copy**: names, subtitles, badges, descriptions, welcome messages, intro copy, and mascot lines for all 7 built-in themes are available in English; DIY skin packs keep the author's original text.
- **README**: added official Qwen Code Desktop repository and download links; documented UI language.
- Full details: [v1.1.1 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v1.1.1).

### v1.1.0 (2026-12-28)

- Fixed DIY import (`Origin: null` authentication), the `__QWEN_SKIN_TOKEN_ENGINE__` contrast audit, `--qw-*` tokens, theme `defaults`, and the `build.ps1` Node null check.
- DIY custom skins can be deleted; added the "Message bubble opacity" slider (user message bubble, 10–100%, default 80%).
- Moved the skin button to the bottom-left and adjusted stacking; when the button is hidden, only ✿ remains on the left rail; the hidden state persists after switching to the default look; the default theme is now Velvet Veil.
- Performance: debounced preference writes, on-demand FX canvas redraws, coalesced resize frames; the panel automatically re-probes the vault when opened.
- Full details: [v1.1.0 Release](https://github.com/pdicctv/qwen-code-skin/releases/tag/v1.1.0).

### v1.0.1 (2026-12-27)

- Vault authentication hardening, decoupled autostart and repository, byte-reversible HTML installation, graceful exit preferred in `-Restart`, and automated tests.

## Disclaimer

- This is an unofficial community extension; it is not affiliated with Qwen / Alibaba or their affiliates and has not been endorsed by them.
- Theme images and copy come from [NanmiCoder/qwen-skin-plugin](https://github.com/NanmiCoder/qwen-skin-plugin); copyright remains with the original rights holders. This project is for personal learning and exchange only — please do not use it commercially or redistribute it; if it infringes your rights, please contact us for removal.
- Use at your own risk. If frontend class names change after upgrading Qwen Code Desktop, the skin may render incorrectly; run `uninstall.ps1` first to restore the official look.
