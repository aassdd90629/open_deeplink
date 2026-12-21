# Open Deeplink

提供 **GitHub Pages 網頁跳轉端** 與 **Windows 免安裝桌面應用版（Electron）**，快速將 Deeplink 編碼成自動跳轉或手動跳轉連結並一鍵複製。

## 專案結構

- `index.html`、`autoopen_deeplink.html`、`btnopen_deeplink.html`：保留原本的 GitHub Pages 靜態網頁與跳轉頁面（原網址完全不受影響）。
- `desktop/`：Electron 桌面應用原始碼（主程序、系統匣、無邊框玻璃質感介面與自動遞增版本打包腳本）。

## 桌面版功能

- **一鍵轉換並複製**：保留「自動跳轉 (`autoopen_deeplink.html`)」與「手動跳轉 (`btnopen_deeplink.html`)」兩種模式，支援 `Ctrl+Enter`（自動跳轉）與 `Ctrl+Shift+Enter`（手動跳轉）。
- **可自訂 Base URL**：預設指向 `https://aassdd90629.github.io/open_deeplink`，可在設定頁自訂自己的 GitHub Pages 或網域。
- **系統匣常駐**：關閉視窗時自動最小化到右下角系統匣，支援右鍵快速轉換剪貼簿或切換視窗。
- **開機自動啟動**：可在設定頁開啟 Windows 登入自動啟動（使用打包後的 `.exe` 時生效）。

## 開發與打包指令

```powershell
# 安裝依賴
npm install

# 啟動桌面應用開發版
npm start

# 執行單元測試
npm test

# 打包 Windows 免安裝版（每次 build 自動遞增版本號：1.0 -> 1.1 -> 1.2 ...）
npm run build
```

每次執行 `npm run build` 會自動將版本號遞增（`1.0 -> 1.1 -> 1.2`），並於 `dist/` 目錄產出對應版本的免安裝執行檔 `Open-Deeplink-Portable-<版本>.exe`；若打包過程失敗會自動還原版本號。
