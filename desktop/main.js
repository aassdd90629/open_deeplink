'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  clipboard,
  ipcMain,
  nativeImage,
  Notification,
  shell,
} = require('electron');

const {
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  cleanDeeplink,
  isAlreadyJumpUrl,
  buildJumpUrl,
} = require('./converter');

const DEFAULT_SETTINGS = {
  baseUrl: DEFAULT_BASE_URL,
  minimizeToTray: true,
  launchAtLogin: false,
  showNotifications: true,
  quickConvertMode: 'auto',
};

let mainWindow = null;
let tray = null;
let isQuitting = false;
let hasShownTrayHint = false;
let lastBlurredAt = 0;
let currentSettings = { ...DEFAULT_SETTINGS };

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  const settingsPath = getSettingsPath();
  try {
    if (!fs.existsSync(settingsPath)) {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    return {
      baseUrl: normalizeBaseUrl(raw.baseUrl),
      minimizeToTray:
        raw.minimizeToTray !== undefined ? Boolean(raw.minimizeToTray) : DEFAULT_SETTINGS.minimizeToTray,
      launchAtLogin:
        raw.launchAtLogin !== undefined ? Boolean(raw.launchAtLogin) : DEFAULT_SETTINGS.launchAtLogin,
      showNotifications:
        raw.showNotifications !== undefined
          ? Boolean(raw.showNotifications)
          : DEFAULT_SETTINGS.showNotifications,
      quickConvertMode: raw.quickConvertMode === 'manual' ? 'manual' : 'auto',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings(nextSettings) {
  const settingsPath = getSettingsPath();
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(nextSettings, null, 2), 'utf8');
}

function applyLoginItemSettings(launchAtLogin) {
  if (!app.isPackaged) {
    return;
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(launchAtLogin),
      path: process.execPath,
    });
  } catch (err) {
    console.error('Failed to update login item settings:', err);
  }
}

function showNotification(title, body) {
  if (!currentSettings.showNotifications) {
    return;
  }
  if (!Notification.isSupported()) {
    return;
  }
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    const notification = new Notification({
      title,
      body,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      silent: false,
    });
    notification.on('click', () => {
      showMainWindow();
    });
    notification.show();
  } catch (err) {
    console.error('Notification error:', err);
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('window:shown');
}

function toggleMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  const wasRecentlyFocused = mainWindow.isFocused() || Date.now() - lastBlurredAt < 300;
  if (mainWindow.isVisible() && !mainWindow.isMinimized() && wasRecentlyFocused) {
    mainWindow.hide();
  } else {
    showMainWindow();
  }
}

function notifyRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function handleQuickConvertClipboard(mode = currentSettings.quickConvertMode, source = 'tray') {
  const raw = clipboard.readText();
  const cleaned = cleanDeeplink(raw);

  if (!cleaned) {
    const message = '剪貼簿目前沒有文字內容，請先複製 Deeplink。';
    if (source !== 'ui') {
      showNotification('無法快速轉換', message);
    }
    const failure = { ok: false, error: message, source };
    notifyRenderer('quick-convert:result', failure);
    return failure;
  }

  if (isAlreadyJumpUrl(cleaned)) {
    const message = '剪貼簿內容已經是跳轉網址，未重複編碼。';
    if (source !== 'ui') {
      showNotification('略過重複轉換', message);
    }
    const failure = { ok: false, error: message, source };
    notifyRenderer('quick-convert:result', failure);
    return failure;
  }

  try {
    const result = buildJumpUrl(cleaned, mode, currentSettings.baseUrl);
    clipboard.writeText(result.jumpUrl);

    const modeLabel = mode === 'auto' ? '自動跳轉' : '手動跳轉';
    const preview =
      result.deeplink.length > 88 ? `${result.deeplink.slice(0, 88)}...` : result.deeplink;

    if (source !== 'ui') {
      showNotification(`已複製${modeLabel}網址`, preview);
    }

    const payload = {
      ok: true,
      ...result,
      source,
      timestamp: Date.now(),
    };
    notifyRenderer('quick-convert:result', payload);
    return payload;
  } catch (err) {
    const message = err instanceof Error ? err.message : '轉換失敗';
    if (source !== 'ui') {
      showNotification('快速轉換失敗', message);
    }
    const failure = { ok: false, error: message, source };
    notifyRenderer('quick-convert:result', failure);
    return failure;
  }
}

function updateTrayMenu() {
  if (!tray) {
    return;
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '顯示 / 隱藏視窗',
      click: () => toggleMainWindow(),
    },
    { type: 'separator' },
    {
      label: '轉換剪貼簿 → 自動跳轉',
      click: () => handleQuickConvertClipboard('auto', 'tray'),
    },
    {
      label: '轉換剪貼簿 → 手動跳轉',
      click: () => handleQuickConvertClipboard('manual', 'tray'),
    },
    { type: 'separator' },
    {
      label: '關閉視窗時最小化到系統匣',
      type: 'checkbox',
      checked: currentSettings.minimizeToTray,
      click: (menuItem) => {
        currentSettings.minimizeToTray = menuItem.checked;
        persistSettings(currentSettings);
        notifyRenderer('settings:updated', {
          settings: currentSettings,
        });
      },
    },
    { type: 'separator' },
    {
      label: '結束 Open Deeplink',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function createTray() {
  const trayIconPath = path.join(__dirname, 'assets', 'tray-icon.png');
  const icon = nativeImage.createFromPath(trayIconPath);

  tray = new Tray(icon);
  tray.setToolTip('Open Deeplink 桌面版');
  updateTrayMenu();

  tray.on('click', () => {
    toggleMainWindow();
  });
  tray.on('double-click', () => {
    showMainWindow();
  });
}

function createMainWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 560,
    height: 610,
    minWidth: 480,
    minHeight: 540,
    title: 'Open Deeplink 桌面版',
    backgroundColor: '#070b14',
    icon: iconPath,
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('blur', () => {
    lastBlurredAt = Date.now();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && currentSettings.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
      if (!hasShownTrayHint) {
        hasShownTrayHint = true;
        showNotification(
          'Open Deeplink 已最小化到系統匣',
          '點擊右下角系統匣圖示可重新開啟，或透過右鍵選單快速轉換剪貼簿。'
        );
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('app:get-state', () => {
    const rawVersion = app.getVersion();
    const displayVersion = rawVersion.replace(/^(\d+\.\d+)\.0$/, '$1');
    return {
      settings: currentSettings,
      appVersion: displayVersion,
      rawVersion,
      isPackaged: app.isPackaged,
      defaultBaseUrl: DEFAULT_BASE_URL,
    };
  });

  ipcMain.handle('app:save-settings', (_event, partialSettings) => {
    try {
      const next = {
        ...currentSettings,
        ...partialSettings,
      };
      next.baseUrl = normalizeBaseUrl(next.baseUrl);
      next.minimizeToTray = Boolean(next.minimizeToTray);
      next.launchAtLogin = Boolean(next.launchAtLogin);
      next.showNotifications = Boolean(next.showNotifications);
      next.quickConvertMode = next.quickConvertMode === 'manual' ? 'manual' : 'auto';

      currentSettings = next;
      persistSettings(currentSettings);
      applyLoginItemSettings(currentSettings.launchAtLogin);
      updateTrayMenu();

      notifyRenderer('settings:updated', {
        settings: currentSettings,
      });

      return {
        ok: true,
        settings: currentSettings,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '儲存設定失敗',
      };
    }
  });

  ipcMain.handle('deeplink:convert-copy', (_event, { deeplink, mode }) => {
    try {
      const result = buildJumpUrl(deeplink, mode, currentSettings.baseUrl);
      clipboard.writeText(result.jumpUrl);
      return { ok: true, ...result };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '轉換失敗',
      };
    }
  });

  ipcMain.handle('deeplink:preview', (_event, { deeplink }) => {
    const cleaned = cleanDeeplink(deeplink);
    if (!cleaned) {
      return { ok: true, empty: true, cleaned: '', autoUrl: '', manualUrl: '' };
    }
    try {
      const auto = buildJumpUrl(cleaned, 'auto', currentSettings.baseUrl);
      const manual = buildJumpUrl(cleaned, 'manual', currentSettings.baseUrl);
      return {
        ok: true,
        empty: false,
        cleaned,
        autoUrl: auto.jumpUrl,
        manualUrl: manual.jumpUrl,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : '預覽失敗',
      };
    }
  });

  ipcMain.handle('clipboard:read', () => clipboard.readText());

  ipcMain.handle('clipboard:write', (_event, text) => {
    clipboard.writeText(typeof text === 'string' ? text : '');
    return { ok: true };
  });

  ipcMain.handle('clipboard:quick-convert', (_event, mode) => {
    return handleQuickConvertClipboard(mode || currentSettings.quickConvertMode, 'ui');
  });

  ipcMain.handle('window:hide-to-tray', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
    return { ok: true };
  });

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
    return { ok: true };
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
    return { ok: true };
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
    return { ok: true };
  });

  ipcMain.handle('shell:open-external', async (_event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: '僅支援開啟 http:// 或 https:// 網址' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false, error: '無效的網址' };
    }
  });
}

// Ensure single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.open-deeplink.desktop');
    }

    currentSettings = loadSettings();
    applyLoginItemSettings(currentSettings.launchAtLogin);
    registerIpcHandlers();
    createTray();
    createMainWindow();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('window-all-closed', () => {
    if (!currentSettings.minimizeToTray && process.platform !== 'darwin') {
      app.quit();
    }
  });
}
