# Open Deeplink

將各式 APP DeepLink（例如 `beanfunapp://...`）轉換成在 LINE、Discord、瀏覽器中可直接點擊的 **`https://` 跳轉網址**，提供 **GitHub Pages 網頁跳轉端** 與 **Windows 免安裝桌面應用版（Electron）**，並內建 **Beanfun 官網 QR / DeepLink 三層自動擷取**功能。

---

## 快速下載與使用

- **Windows 免安裝桌面版**：前往 [GitHub Releases](https://github.com/aassdd90629/open_deeplink/releases/latest) 下載最新版本的 `Open-Deeplink-Portable-<版本>.exe`，雙擊即可執行（免安裝）。
- **線上轉換頁（GitHub Pages）**：`https://aassdd90629.github.io/open_deeplink/`
  - 自動跳轉頁：`autoopen_deeplink.html?token=<Base64>`
  - 手動跳轉頁：`btnopen_deeplink.html?token=<Base64>`

---

## 核心功能

### 1. DeepLink 轉可點擊 `https://` 跳轉網址
- **雙模式支援**：
  - **自動跳轉（`autoopen_deeplink.html`）**：開啟網址後立即嘗試喚起目標 APP，並保留手動點擊按鈕備用（快捷鍵 `Ctrl+Enter`）。
  - **手動跳轉（`btnopen_deeplink.html`）**：進入頁面後顯示解碼後的內容，由使用者手動點擊按鈕喚起 APP（快捷鍵 `Ctrl+Shift+Enter`）。
- **自動清理與相容編碼**：自動移除輸入中的空白與換行字元，並對 Base64 Token 做 URL 編碼，避免 `+` 號在 Discord / 瀏覽器解析時遺失。
- **系統匣常駐與快速轉換**：關閉視窗可最小化到右下角系統匣，透過右鍵選單直接一鍵轉換剪貼簿或開啟 Beanfun 官網。
- **可自訂設定**：支援自訂跳轉頁 Base URL（預設指向 `https://aassdd90629.github.io/open_deeplink`）、切換預設模式、開關桌面通知與 Windows 開機自動啟動。

### 2. Beanfun 官網 QR / DeepLink 自動擷取（抗改版備援登入）
當第三方純協定登入器因 Beanfun 改版而無法登入時，可直接透過本工具開啟真實 Beanfun 官網登入頁，自動提取 DeepLink 並轉成可點的 `https://` 連結：

- **直接跑官網最新頁面**：使用 Electron 內嵌真實 Chromium 視窗載入官網，登入跳轉、防機器人驗證、輪詢確認與啟動遊戲全由官網自行處理，不依賴硬寫死後端內部協定，改版抗性高。
- **三層保底擷取機制**：
  1. **網路層旁聽（CDP）**：靜默攔截官網登入 API 回應，直接取得 `DeepLink`（自動解包 `play.games.gamania.com/.../deeplink/?url=...`）與 `QRImage`。
  2. **頁面 DOM 與元素截圖**：若官方調整 API 路徑，自動備援掃描頁面的 DeepLink 連結、`<img>`（含遠端圖片）、`<canvas>` 與 `<svg>`。
  3. **離線 QR 圖片像素反解（`jsqr`）**：即使官方完全隱藏 JSON 中的 `DeepLink` 欄位，只要官網能畫出 QR Code，就能直接對 QR 圖片像素解碼反推出 DeepLink（自動處理透明底白化、高 DPI 對齊與自動補白邊）。
- **無縫接入轉換器**：擷取到 DeepLink 後，自動轉換成可點的 `https://...` 跳轉網址並複製到剪貼簿（可在設定頁開關），同時顯示 QR 預覽（支援一鍵複製 QR 圖片）並同步帶入主轉換頁。
- **操作流程**：
  1. 點擊 **`官網抓 QR`**（或切換至 **`官網 QR`** 分頁 → 點 **`開啟官網登入頁`**）。
  2. 官網載入後自動擷取 DeepLink，並將轉換好的 `https://...` 連結複製到剪貼簿。
  3. 將連結傳到手機點開，於 Beanfun APP 確認登入。
  4. 確認完成後官網視窗會自動跳轉進官網並切到前景，直接在官網點擊「啟動遊戲」即可。

---

## 資安防護設計

- **遠端網頁權限隔離**：Beanfun 官網視窗未載入任何 `preload`，且啟用 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false` 與獨立 Session partition（`persist:beanfun-official`），遠端頁面完全無法存取 Electron IPC 或本機 API。
- **嚴格網域白名單與強制 HTTPS**：官網視窗僅允許在官方與驗證相關 HTTPS 網域（`*.gamania.com`、`*.beanfun.com`、`*.gashpoint.com`、Google reCAPTCHA / 第三方登入）內導航，並採用前導點比對防止相似網域偽造（如 `evil-beanfun.com`），非白名單 `https://` 連結改交由系統預設瀏覽器開啟，拒絕明文 `http:` 降級與內嵌帳密 URL。
- **危險協定封鎖（防 XSS 與本機檔案誤開）**：桌面版轉換器、QR 反解層，以及公開在 GitHub Pages 的 `autoopen_deeplink.html` / `btnopen_deeplink.html` 均強制封鎖 `javascript:`、`data:`、`vbscript:`、`file:`、`cmd:`、`ms-msdt:` 等危險協定。
- **外部遊戲啟動協定管控**：已知遊戲啟動協定交由 Windows 開啟，其餘未列管自訂協定會先彈出確認對話框由使用者決定。
- **日誌去敏與零帳密儲存**：本工具不儲存任何帳號與密碼；錯誤日誌與對話框會自動剝除 URL 的 Query / Fragment 並遮蔽自訂協定 Token；Release 同步提供 `SHA256SUMS.txt` 供驗證執行檔完整性。

---

## 專案結構

```text
open_deeplink/
├── index.html                  # GitHub Pages 線上轉換頁
├── autoopen_deeplink.html      # 自動跳轉頁（含安全協定檢查）
├── btnopen_deeplink.html       # 手動點擊跳轉頁（含安全協定檢查）
├── .github/
│   └── workflows/
│       └── release.yml         # GitHub Actions 自動測試、打包與發佈 Release
├── desktop/
│   ├── main.js                 # Electron 主程序、系統匣、Beanfun 視窗與三層擷取
│   ├── preload.js              # 主視窗安全 IPC 橋接
│   ├── converter.js            # DeepLink 清理、協定檢查與跳轉網址轉換
│   ├── beanfun.js              # Beanfun 網域驗證、回應解析、去敏與 QR 像素反解
│   ├── converter.test.js       # 轉換器與版本號單元測試
│   ├── beanfun.test.js         # Beanfun 擷取、QR 反解與資安規則單元測試
│   ├── start.js                # 桌面版開發啟動腳本
│   ├── build.js                # 本機打包與版本號自動遞增腳本
│   ├── assets/                 # 應用程式與系統匣圖示
│   └── renderer/               # 主視窗介面（HTML / CSS / JS）
└── package.json
```

---

## 開發、測試與打包

### 本機開發指令

```powershell
# 安裝依賴
npm install

# 啟動桌面應用開發版
npm start

# 執行全部單元測試（轉換器、Beanfun 擷取、QR 反解與資安檢查）
npm test

# 本機打包 Windows 免安裝版（自動遞增版本號並輸出至 dist/）
npm run build
```

每次本機執行 `npm run build` 會自動將版本號遞增（`1.0 -> 1.1 -> 1.2 ...`），並於 `dist/` 產出 `Open-Deeplink-Portable-<版本>.exe`；若打包過程失敗會自動還原版本號。

### GitHub Actions 一鍵自動發佈 Release

專案已內建 [.github/workflows/release.yml](.github/workflows/release.yml)（無須在本機手動建立 `git tag`）：

1. 進入 Repo 上方的 **Actions** 分頁 → 左側選擇 **Build and Release** → 點擊 **Run workflow**。
2. 選擇要發佈的分支與參數：
   - **發佈類型**：`release`（正式版）或 `prerelease`（測試版）
   - **版本遞增方式**：`none`（沿用目前版本）、`patch`、`minor` 或 `major`
   - **Release 標題**：留空自動使用 `vX.Y.Z`
3. 工作流會自動在 Windows Runner 完成：
   - 自動產生帶 UTC 時間戳記的唯一 Tag（如 `v1.4.0.2612210730`）
   - 執行 `npm test` 全部單元測試
   - 打包 `Open-Deeplink-Portable-<版本>.exe`、產生 `SHA256SUMS.txt` 與 GitHub 官方建置來源證明（Build Provenance Attestation）
   - 自動整理前次 Release 以來的 Commit 清單、下載表格與 `<details>` 技術細節，先以 Draft 上傳完所有檔案後再正式發佈
   - 若有遞增版本，自動將 `package.json` / `package-lock.json` 版本號 commit 回原分支
