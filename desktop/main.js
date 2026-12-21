'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  Notification,
  session,
  shell,
} = require('electron');

const {
  DEFAULT_BASE_URL,
  normalizeBaseUrl,
  cleanDeeplink,
  isAlreadyJumpUrl,
  buildJumpUrl,
} = require('./converter');
const {
  BEANFUN_LOGIN_URL,
  BEANFUN_PORTAL_URL,
  BEANFUN_SESSION_PARTITION,
  isBeanfunCoreOrigin,
  isAllowedBeanfunWindowUrl,
  redactUriForLog,
  normalizeBeanfunDeeplink,
  normalizeQrImageDataUrl,
  extractInitLoginPayload,
  extractQrPollStatus,
  isBeanfunInspectableResponse,
  buildCleanBrowserUserAgent,
  classifyExternalProtocol,
  isBeanfunPortalLanding,
  decodeQrFromBgra,
} = require('./beanfun');
const {
  RELEASES_PAGE_URL,
  checkForUpdates,
  isValidGithubReleaseUrl,
} = require('./updater');

const DEFAULT_SETTINGS = {
  baseUrl: DEFAULT_BASE_URL,
  minimizeToTray: true,
  launchAtLogin: false,
  showNotifications: true,
  quickConvertMode: 'auto',
  autoCopyBeanfunJumpUrl: true,
  checkUpdatesOnStartup: true,
  skippedUpdateVersion: '',
};

let mainWindow = null;
let beanfunWindow = null;
let tray = null;
let isQuitting = false;
let hasShownTrayHint = false;
let lastBlurredAt = 0;
let currentSettings = { ...DEFAULT_SETTINGS };
let lastAutoCopiedDeeplink = '';
let isCheckingUpdates = false;
let lastNotifiedUpdateVersion = '';

let beanfunState = createInitialBeanfunState();
let updateState = createInitialUpdateState();

function createInitialUpdateState() {
  return {
    status: 'idle', // 'idle' | 'checking' | 'available' | 'up_to_date' | 'error'
    hasUpdate: false,
    skipped: false,
    currentVersion: '',
    latestVersion: '',
    latestDisplay: '',
    tagName: '',
    releaseName: '',
    releaseUrl: RELEASES_PAGE_URL,
    downloadUrl: '',
    assetName: '',
    summary: '',
    checkedAt: null,
    error: '',
  };
}

function createInitialBeanfunState() {
  return {
    windowOpen: false,
    status: 'idle', // 'idle' | 'loading' | 'captured' | 'expired' | 'approved' | 'logged_in' | 'error'
    statusText: '尚未開啟 Beanfun 官網視窗',
    currentUrl: '',
    deeplink: '',
    rawDeeplink: '',
    qrImage: '',
    autoUrl: '',
    manualUrl: '',
    jumpUrl: '',
    mode: currentSettings.quickConvertMode || 'auto',
    autoCopied: false,
    captureSource: '', // 'network' | 'dom'
    capturedAt: null,
  };
}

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
      autoCopyBeanfunJumpUrl:
        raw.autoCopyBeanfunJumpUrl !== undefined
          ? Boolean(raw.autoCopyBeanfunJumpUrl)
          : DEFAULT_SETTINGS.autoCopyBeanfunJumpUrl,
      checkUpdatesOnStartup:
        raw.checkUpdatesOnStartup !== undefined
          ? Boolean(raw.checkUpdatesOnStartup)
          : DEFAULT_SETTINGS.checkUpdatesOnStartup,
      skippedUpdateVersion:
        typeof raw.skippedUpdateVersion === 'string' ? raw.skippedUpdateVersion.trim() : '',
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

function broadcastBeanfunState() {
  notifyRenderer('beanfun:state', { ...beanfunState });
}

function broadcastUpdateState() {
  notifyRenderer('update:state', { ...updateState });
}

async function runUpdateCheck({ silent = false } = {}) {
  if (isCheckingUpdates) {
    return { ok: true, state: { ...updateState } };
  }
  isCheckingUpdates = true;

  if (!silent) {
    updateState = {
      ...updateState,
      status: 'checking',
      error: '',
    };
    broadcastUpdateState();
  }

  try {
    const res = await checkForUpdates(app.getVersion());
    if (!res.ok) {
      if (silent) {
        return { ok: false, error: res.error, state: { ...updateState } };
      }
      updateState = {
        ...updateState,
        status: 'error',
        error: res.error || '檢查更新失敗',
        checkedAt: Date.now(),
      };
      broadcastUpdateState();
      return { ok: false, error: updateState.error, state: { ...updateState } };
    }

    if (res.hasUpdate) {
      let isSkipped = Boolean(
        silent &&
          currentSettings.skippedUpdateVersion &&
          currentSettings.skippedUpdateVersion === res.latestVersion
      );
      if (!silent && currentSettings.skippedUpdateVersion === res.latestVersion) {
        currentSettings.skippedUpdateVersion = '';
        persistSettings(currentSettings);
        isSkipped = false;
      }

      updateState = {
        status: 'available',
        hasUpdate: true,
        skipped: isSkipped,
        currentVersion: res.currentVersion,
        latestVersion: res.latestVersion,
        latestDisplay: res.latestDisplay,
        tagName: res.tagName,
        releaseName: res.releaseName,
        releaseUrl: res.releaseUrl,
        downloadUrl: res.downloadUrl,
        assetName: res.assetName,
        summary: res.summary,
        checkedAt: Date.now(),
        error: '',
      };
      broadcastUpdateState();
      updateTrayMenu();

      if (!isSkipped && lastNotifiedUpdateVersion !== res.latestVersion) {
        lastNotifiedUpdateVersion = res.latestVersion;
        if (silent) {
          showNotification(
            `發現新版本 v${res.latestDisplay}`,
            res.summary || '點擊視窗內的更新提示即可前往 GitHub 下載最新版本。'
          );
        }
      }
      return { ok: true, state: { ...updateState } };
    }

    updateState = {
      ...createInitialUpdateState(),
      status: 'up_to_date',
      hasUpdate: false,
      currentVersion: res.currentVersion,
      latestVersion: res.latestVersion,
      latestDisplay: res.latestDisplay,
      releaseUrl: res.releaseUrl || RELEASES_PAGE_URL,
      checkedAt: Date.now(),
    };
    broadcastUpdateState();
    updateTrayMenu();
    return { ok: true, state: { ...updateState } };
  } finally {
    isCheckingUpdates = false;
  }
}

function recomputeBeanfunJumpUrls() {
  if (!beanfunState.deeplink) {
    beanfunState.autoUrl = '';
    beanfunState.manualUrl = '';
    beanfunState.jumpUrl = '';
    return;
  }
  const mode = currentSettings.quickConvertMode === 'manual' ? 'manual' : 'auto';
  try {
    const autoRes = buildJumpUrl(beanfunState.deeplink, 'auto', currentSettings.baseUrl);
    const manualRes = buildJumpUrl(beanfunState.deeplink, 'manual', currentSettings.baseUrl);
    beanfunState.autoUrl = autoRes.jumpUrl;
    beanfunState.manualUrl = manualRes.jumpUrl;
    beanfunState.mode = mode;
    beanfunState.jumpUrl = mode === 'manual' ? manualRes.jumpUrl : autoRes.jumpUrl;
  } catch (err) {
    console.error('Failed to build Beanfun jump URL:', err);
  }
}

function decodeQrFromNativeImage(img) {
  if (!img || img.isEmpty()) {
    return null;
  }
  try {
    let target = img;
    let { width, height } = target.getSize();
    let bitmap = target.toBitmap({ scaleFactor: 1.0 });
    if (!width || !height || bitmap.length !== width * height * 4) {
      const png = target.toPNG();
      if (!png || !png.length) {
        return null;
      }
      target = nativeImage.createFromBuffer(png);
      ({ width, height } = target.getSize());
      bitmap = target.toBitmap();
    }
    if (!width || !height || bitmap.length !== width * height * 4) {
      return null;
    }
    return decodeQrFromBgra(bitmap, width, height);
  } catch (err) {
    console.error('QR decode from NativeImage failed:', err);
    return null;
  }
}

function decodeQrFromDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  try {
    const img = nativeImage.createFromDataURL(dataUrl);
    return decodeQrFromNativeImage(img);
  } catch {
    return null;
  }
}

function applyCapturedBeanfunPayload(payload, captureSource = 'network') {
  if (!payload || (!payload.deeplink && !payload.qrImage)) {
    return;
  }

  let effectiveDeeplink = payload.deeplink || '';
  let effectiveRawDeeplink = payload.rawDeeplink || '';
  let effectiveSource = captureSource;

  // Layer 3 fallback: if DeepLink was absent from API/DOM, decode directly from QR image pixels
  if (!effectiveDeeplink && payload.qrImage) {
    const decoded = decodeQrFromDataUrl(payload.qrImage);
    if (decoded && decoded.deeplink) {
      effectiveDeeplink = decoded.deeplink;
      effectiveRawDeeplink = decoded.rawDeeplink;
      effectiveSource = 'qr-decode';
    }
  }

  const nextDeeplink = effectiveDeeplink || beanfunState.deeplink;
  const nextRawDeeplink = effectiveRawDeeplink || beanfunState.rawDeeplink;
  const nextQrImage = payload.qrImage || beanfunState.qrImage;

  const isNewDeeplink = Boolean(effectiveDeeplink && effectiveDeeplink !== beanfunState.deeplink);
  const isNewQr = Boolean(payload.qrImage && payload.qrImage !== beanfunState.qrImage);

  if (!isNewDeeplink && !isNewQr && beanfunState.status === 'captured') {
    return;
  }

  beanfunState.deeplink = nextDeeplink;
  beanfunState.rawDeeplink = nextRawDeeplink;
  beanfunState.qrImage = nextQrImage;
  beanfunState.captureSource = effectiveSource;
  beanfunState.capturedAt = Date.now();
  beanfunState.status = 'captured';

  recomputeBeanfunJumpUrls();

  let autoCopied = false;
  if (
    beanfunState.deeplink &&
    beanfunState.jumpUrl &&
    currentSettings.autoCopyBeanfunJumpUrl &&
    beanfunState.deeplink !== lastAutoCopiedDeeplink
  ) {
    clipboard.writeText(beanfunState.jumpUrl);
    lastAutoCopiedDeeplink = beanfunState.deeplink;
    autoCopied = true;
    const modeLabel = beanfunState.mode === 'manual' ? '手動跳轉' : '自動跳轉';
    const sourceLabel = effectiveSource === 'qr-decode' ? 'QR 圖片反解' : '官網擷取';
    showNotification(
      `已從${sourceLabel} DeepLink（已複製${modeLabel}）`,
      '可直接在手機貼上開啟 Beanfun APP 確認登入，完成後於官網視窗啟動遊戲。'
    );
  } else if (beanfunState.deeplink) {
    beanfunState.autoCopied = false;
  }

  beanfunState.autoCopied = autoCopied;
  if (beanfunState.deeplink) {
    if (effectiveSource === 'qr-decode') {
      beanfunState.statusText = autoCopied
        ? '已從官網 QR 圖片反解 DeepLink 並自動複製 https 跳轉網址'
        : '已從官網 QR 圖片反解 DeepLink，等待手機 APP 確認登入';
    } else {
      beanfunState.statusText = autoCopied
        ? '已從官網擷取 DeepLink 並自動複製 https 跳轉網址'
        : '已從官網擷取 DeepLink，等待手機 APP 確認登入';
    }
  } else {
    beanfunState.statusText = '已從官網頁面擷取 QR 圖片（無法反解出 DeepLink）';
  }

  broadcastBeanfunState();
  notifyRenderer('beanfun:captured', { ...beanfunState });
}

async function handleBeanfunExternalProtocol(targetUrl, parentWin) {
  const info = classifyExternalProtocol(targetUrl);
  if (!info.isExternal) {
    return false;
  }
  if (info.blocked) {
    return true;
  }

  if (!info.autoAllow) {
    const owner = parentWin && !parentWin.isDestroyed() ? parentWin : beanfunWindow || mainWindow;
    const choice = await dialog.showMessageBox(owner || undefined, {
      type: 'question',
      buttons: ['開啟應用程式', '取消'],
      defaultId: 0,
      cancelId: 1,
      title: '開啟外部應用程式',
      message: `Beanfun 官網要求開啟外部協定 (${info.protocol})`,
      detail: `目標：${redactUriForLog(targetUrl)}`,
    });
    if (choice.response !== 0) {
      return true;
    }
  }

  try {
    await shell.openExternal(targetUrl);
  } catch (err) {
    console.error('Failed to open external game protocol:', redactUriForLog(targetUrl), err);
    showNotification('無法喚起外部啟動器', `請確認已安裝官方遊戲啟動器 (${info.protocol})`);
  }
  return true;
}

function openUnlistedHttpsExternally(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'https:') {
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Ignore malformed external URLs
  }
}

function wireBeanfunNavigationGuards(win) {
  const { webContents } = win;

  webContents.on('will-navigate', (event, targetUrl) => {
    const info = classifyExternalProtocol(targetUrl);
    if (info.isExternal) {
      event.preventDefault();
      void handleBeanfunExternalProtocol(targetUrl, win);
      return;
    }
    if (!isAllowedBeanfunWindowUrl(targetUrl)) {
      event.preventDefault();
      openUnlistedHttpsExternally(targetUrl);
    }
  });

  webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    const info = classifyExternalProtocol(targetUrl);
    if (info.isExternal) {
      void handleBeanfunExternalProtocol(targetUrl, win);
      return { action: 'deny' };
    }
    if (!isAllowedBeanfunWindowUrl(targetUrl)) {
      openUnlistedHttpsExternally(targetUrl);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 960,
        height: 700,
        autoHideMenuBar: true,
        webPreferences: {
          partition: BEANFUN_SESSION_PARTITION,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      },
    };
  });

  webContents.on('did-create-window', (childWin) => {
    const cleanUa = buildCleanBrowserUserAgent(childWin.webContents.getUserAgent());
    childWin.webContents.setUserAgent(cleanUa);
    wireBeanfunNavigationGuards(childWin);
  });
}

function attachBeanfunNetworkCapture(win) {
  const { webContents } = win;
  const pendingRequests = new Map();

  try {
    if (!webContents.debugger.isAttached()) {
      webContents.debugger.attach('1.3');
    }
  } catch (err) {
    console.error('Failed to attach CDP debugger to Beanfun window:', err);
    return;
  }

  webContents.debugger.sendCommand('Network.enable').catch((err) => {
    console.error('Failed to enable CDP Network domain:', err);
  });

  webContents.debugger.on('message', async (_event, method, params) => {
    if (method === 'Network.responseReceived') {
      const respUrl = params?.response?.url || '';
      const mimeType = params?.response?.mimeType || '';
      if (params?.requestId && isBeanfunInspectableResponse(respUrl, mimeType)) {
        pendingRequests.set(params.requestId, respUrl);
        if (pendingRequests.size > 100) {
          const oldestKey = pendingRequests.keys().next().value;
          pendingRequests.delete(oldestKey);
        }
      }
      return;
    }

    if (method === 'Network.loadingFailed') {
      if (params?.requestId) {
        pendingRequests.delete(params.requestId);
      }
      return;
    }

    if (method === 'Network.loadingFinished') {
      const requestId = params?.requestId;
      if (!requestId || !pendingRequests.has(requestId)) {
        return;
      }
      const respUrl = pendingRequests.get(requestId);
      pendingRequests.delete(requestId);

      if (win.isDestroyed() || !webContents.debugger.isAttached()) {
        return;
      }

      try {
        const res = await webContents.debugger.sendCommand('Network.getResponseBody', {
          requestId,
        });
        if (!res || typeof res.body !== 'string') {
          return;
        }
        const bodyText = res.base64Encoded
          ? Buffer.from(res.body, 'base64').toString('utf8')
          : res.body;

        const lowerUrl = respUrl.toLowerCase();
        if (lowerUrl.includes('checkloginstatus')) {
          const pollStatus = extractQrPollStatus(bodyText);
          if (pollStatus === 'approved' && beanfunState.status !== 'logged_in') {
            beanfunState.status = 'approved';
            beanfunState.statusText = '手機已確認登入，正在跳轉至 Beanfun 官網...';
            broadcastBeanfunState();
            showNotification('Beanfun 登入已確認', '正在進入官網，您可以直接啟動遊戲。');
            if (!win.isDestroyed()) {
              if (win.isMinimized()) win.restore();
              win.focus();
            }
          } else if (pollStatus === 'expired' && beanfunState.status === 'captured') {
            beanfunState.status = 'expired';
            beanfunState.statusText = '目前 QR / DeepLink 已過期，請點「重新整理」取得新的連結';
            broadcastBeanfunState();
          }
          return;
        }

        const payload = extractInitLoginPayload(bodyText);
        if (payload) {
          applyCapturedBeanfunPayload(payload, 'network');
        }
      } catch {
        // Response body may be evicted if navigation occurred immediately; ignore silently.
      }
    }
  });

  webContents.debugger.on('detach', () => {
    pendingRequests.clear();
  });
}

async function scanBeanfunPageDom() {
  if (!beanfunWindow || beanfunWindow.isDestroyed()) {
    return { ok: false, error: '請先開啟 Beanfun 官網視窗' };
  }
  const activeUrl = beanfunWindow.webContents.getURL();
  if (!isBeanfunCoreOrigin(activeUrl)) {
    return {
      ok: false,
      error: '目前視窗不在 Beanfun / Gamania 官方 HTTPS 網域，基於資安考量已略過頁面掃描',
    };
  }

  const script = `(() => {
    let rawDeeplink = '';
    const candidates = [];

    const anchors = Array.from(document.querySelectorAll('a[href]'));
    for (const a of anchors) {
      const href = (a.getAttribute('href') || '').trim();
      const lower = href.toLowerCase();
      if (
        lower.startsWith('beanfun') ||
        (lower.includes('play.games.gamania.com') && lower.includes('deeplink'))
      ) {
        rawDeeplink = href;
        break;
      }
    }

    const viewportW = window.innerWidth || 1080;
    const viewportH = window.innerHeight || 760;

    function computeRect(el) {
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 60) return null;
      const x = Math.max(0, Math.floor(r.left));
      const y = Math.max(0, Math.floor(r.top));
      const right = Math.min(viewportW, Math.ceil(r.right));
      const bottom = Math.min(viewportH, Math.ceil(r.bottom));
      const width = right - x;
      const height = bottom - y;
      if (width < 60 || height < 60) return null;
      return { x, y, width, height };
    }

    function hasQrHint(el, extraText = '') {
      const text = [
        el.id || '',
        typeof el.className === 'string' ? el.className : '',
        el.getAttribute ? (el.getAttribute('alt') || '') : '',
        el.getAttribute ? (el.getAttribute('aria-label') || '') : '',
        extraText || '',
      ].join(' ').toLowerCase();
      return text.includes('qr');
    }

    // 1. Scan <img> elements (both data: URLs and remote http/https images)
    const imgs = Array.from(document.querySelectorAll('img[src]'));
    for (const img of imgs) {
      const src = (img.getAttribute('src') || '').trim();
      const rect = computeRect(img);
      const w = (rect && rect.width) || img.naturalWidth || 0;
      const h = (rect && rect.height) || img.naturalHeight || 0;
      const isSquare = w >= 80 && h >= 80 && w <= 700 && Math.abs(w - h) <= Math.max(w, h) * 0.25;
      const qrHint = hasQrHint(img, src.slice(0, 120));
      if (!isSquare && !qrHint) continue;

      let dataUrl = '';
      if (src.startsWith('data:image/')) {
        dataUrl = src;
      } else if (img.complete && img.naturalWidth >= 60 && img.naturalHeight >= 60) {
        try {
          const off = document.createElement('canvas');
          off.width = img.naturalWidth;
          off.height = img.naturalHeight;
          const ctx = off.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, off.width, off.height);
          ctx.drawImage(img, 0, 0);
          dataUrl = off.toDataURL('image/png');
        } catch {
          // Cross-origin tainted canvas; main process will use capturePage(rect)
        }
      }

      if (dataUrl || rect) {
        candidates.push({
          priority: (qrHint ? 10 : 0) + (src.startsWith('data:image/') ? 5 : 2),
          dataUrl,
          rect,
        });
      }
    }

    // 2. Scan <canvas> elements
    const canvases = Array.from(document.querySelectorAll('canvas'));
    for (const canvas of canvases) {
      const rect = computeRect(canvas);
      const w = (rect && rect.width) || canvas.width || 0;
      const h = (rect && rect.height) || canvas.height || 0;
      const isSquare = w >= 80 && h >= 80 && w <= 700 && Math.abs(w - h) <= Math.max(w, h) * 0.25;
      const qrHint = hasQrHint(canvas);
      if (!isSquare && !qrHint) continue;

      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch {}

      if (dataUrl || rect) {
        candidates.push({
          priority: (qrHint ? 10 : 0) + 4,
          dataUrl,
          rect,
        });
      }
    }

    // 3. Scan square <svg> elements (in case QR is rendered as inline SVG)
    const svgs = Array.from(document.querySelectorAll('svg'));
    for (const svg of svgs) {
      const rect = computeRect(svg);
      if (!rect) continue;
      const isSquare =
        rect.width >= 90 &&
        rect.height >= 90 &&
        rect.width <= 600 &&
        Math.abs(rect.width - rect.height) <= Math.max(rect.width, rect.height) * 0.2;
      const qrHint = hasQrHint(svg);
      if (!isSquare && !qrHint) continue;
      candidates.push({
        priority: (qrHint ? 9 : 1),
        dataUrl: '',
        rect,
      });
    }

    candidates.sort((a, b) => b.priority - a.priority);
    return {
      rawDeeplink,
      candidates: candidates.slice(0, 10),
    };
  })()`;

  try {
    const result = await beanfunWindow.webContents.executeJavaScript(script, true);
    let deeplink = result?.rawDeeplink ? normalizeBeanfunDeeplink(result.rawDeeplink) : '';
    let rawDeeplink = result?.rawDeeplink || '';
    let qrImage = '';
    let source = 'dom';

    const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
    for (const candidate of candidates) {
      let img = null;
      let candidateDataUrl = candidate.dataUrl ? normalizeQrImageDataUrl(candidate.dataUrl) : '';

      if (candidateDataUrl) {
        img = nativeImage.createFromDataURL(candidateDataUrl);
      } else if (candidate.rect && !beanfunWindow.isDestroyed()) {
        try {
          img = await beanfunWindow.webContents.capturePage(candidate.rect);
          if (img && !img.isEmpty()) {
            candidateDataUrl = img.toDataURL();
          }
        } catch {
          img = null;
        }
      }

      if (!img || img.isEmpty()) {
        continue;
      }

      if (!qrImage && candidateDataUrl) {
        qrImage = candidateDataUrl;
      }

      // Layer 3: decode QR pixels directly to extract the embedded DeepLink
      const decoded = decodeQrFromNativeImage(img);
      if (decoded && decoded.deeplink) {
        qrImage = candidateDataUrl || img.toDataURL();
        if (!deeplink) {
          deeplink = decoded.deeplink;
          rawDeeplink = decoded.rawDeeplink;
          source = 'qr-decode';
        }
        break;
      }
    }

    if (!deeplink && !qrImage) {
      return {
        ok: false,
        error: '目前頁面尚未偵測到 QR Code 或 DeepLink，請確認已切換到 QR 登入頁',
      };
    }

    applyCapturedBeanfunPayload(
      {
        deeplink,
        rawDeeplink,
        qrImage,
      },
      source
    );
    return { ok: true, state: { ...beanfunState } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '頁面掃描失敗',
    };
  }
}

function buildBeanfunWindowMenu(win) {
  return Menu.buildFromTemplate([
    {
      label: '回到登入頁（抓 QR）',
      click: () => {
        if (!win.isDestroyed()) {
          lastAutoCopiedDeeplink = '';
          beanfunState.status = 'loading';
          beanfunState.statusText = '正在開啟 Beanfun 官網登入頁...';
          broadcastBeanfunState();
          win.loadURL(BEANFUN_LOGIN_URL);
        }
      },
    },
    {
      label: '前往官網首頁',
      click: () => {
        if (!win.isDestroyed()) {
          win.loadURL(BEANFUN_PORTAL_URL);
        }
      },
    },
    {
      label: '重新整理',
      accelerator: 'F5',
      click: () => {
        if (!win.isDestroyed()) {
          win.webContents.reload();
        }
      },
    },
    {
      label: '掃描頁面 QR（備援）',
      click: () => {
        void scanBeanfunPageDom();
      },
    },
    {
      label: '清除登入狀態（切換帳號）',
      click: () => {
        void clearBeanfunSessionAndReload();
      },
    },
  ]);
}

async function clearBeanfunSessionAndReload() {
  try {
    const bfSession = session.fromPartition(BEANFUN_SESSION_PARTITION);
    await bfSession.clearStorageData({
      storages: ['cookies', 'localstorage', 'sessionstorage', 'serviceworkers', 'cachestorage'],
    });
  } catch (err) {
    console.error('Failed to clear Beanfun session:', err);
  }

  lastAutoCopiedDeeplink = '';
  const wasOpen = Boolean(beanfunWindow && !beanfunWindow.isDestroyed());
  beanfunState = {
    ...createInitialBeanfunState(),
    windowOpen: wasOpen,
    status: wasOpen ? 'loading' : 'idle',
    statusText: wasOpen
      ? '已清除登入狀態，正在重新載入官網登入頁...'
      : '已清除 Beanfun 官網登入狀態',
  };
  broadcastBeanfunState();

  if (wasOpen) {
    beanfunWindow.loadURL(BEANFUN_LOGIN_URL);
    beanfunWindow.focus();
  }
  return { ok: true, state: { ...beanfunState } };
}

function openBeanfunWindow(target = 'login') {
  const targetUrl = target === 'portal' ? BEANFUN_PORTAL_URL : BEANFUN_LOGIN_URL;

  if (beanfunWindow && !beanfunWindow.isDestroyed()) {
    if (beanfunWindow.isMinimized()) {
      beanfunWindow.restore();
    }
    beanfunWindow.show();
    beanfunWindow.focus();
    if (target === 'login' && !beanfunState.currentUrl.toLowerCase().includes('login.games.gamania.com')) {
      beanfunState.status = 'loading';
      beanfunState.statusText = '正在開啟 Beanfun 官網登入頁...';
      broadcastBeanfunState();
      beanfunWindow.loadURL(targetUrl);
    } else if (target === 'portal') {
      beanfunWindow.loadURL(targetUrl);
    }
    return { ok: true, state: { ...beanfunState } };
  }

  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    title: 'Beanfun 官網登入（自動擷取 QR / DeepLink）',
    icon: iconPath,
    backgroundColor: '#ffffff',
    webPreferences: {
      partition: BEANFUN_SESSION_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const cleanUa = buildCleanBrowserUserAgent(win.webContents.getUserAgent());
  win.webContents.setUserAgent(cleanUa);
  win.setMenu(buildBeanfunWindowMenu(win));

  beanfunWindow = win;
  lastAutoCopiedDeeplink = '';
  beanfunState = {
    ...createInitialBeanfunState(),
    windowOpen: true,
    status: 'loading',
    statusText: '正在載入 Beanfun 官網登入頁，載入後將自動擷取 QR / DeepLink...',
    currentUrl: targetUrl,
  };
  broadcastBeanfunState();

  wireBeanfunNavigationGuards(win);
  attachBeanfunNetworkCapture(win);

  const handleNavUpdate = (navUrl) => {
    beanfunState.currentUrl = navUrl;
    if (isBeanfunPortalLanding(navUrl)) {
      if (
        beanfunState.status === 'approved' ||
        beanfunState.status === 'captured' ||
        beanfunState.status === 'logged_in'
      ) {
        beanfunState.status = 'logged_in';
        beanfunState.statusText = '已登入 Beanfun 官網，可直接於官網視窗啟動遊戲';
      } else {
        beanfunState.statusText = '目前位於 Beanfun 官網首頁（若尚未登入請點「回到登入頁」）';
      }
    } else if (navUrl.toLowerCase().includes('login.games.gamania.com')) {
      if (beanfunState.status === 'loading' || beanfunState.status === 'logged_in') {
        beanfunState.status = 'loading';
        beanfunState.statusText = '已進入官網登入頁，等待官網取得 QR / DeepLink...';
      }
    }
    broadcastBeanfunState();
  };

  win.webContents.on('did-navigate', (_event, navUrl) => {
    handleNavUpdate(navUrl);
  });

  win.webContents.on('did-navigate-in-page', (_event, navUrl) => {
    handleNavUpdate(navUrl);
  });

  win.webContents.on('did-finish-load', () => {
    const current = win.webContents.getURL();
    beanfunState.currentUrl = current;
    if (current.toLowerCase().includes('login.games.gamania.com')) {
      setTimeout(() => {
        if (
          !win.isDestroyed() &&
          beanfunState.windowOpen &&
          !beanfunState.deeplink &&
          !beanfunState.qrImage
        ) {
          void scanBeanfunPageDom();
        }
      }, 2800);
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) {
      return;
    }
    beanfunState.status = 'error';
    beanfunState.statusText = `官網載入失敗 (${errorCode})：${errorDescription || redactUriForLog(validatedURL)}`;
    broadcastBeanfunState();
  });

  win.on('closed', () => {
    beanfunWindow = null;
    beanfunState.windowOpen = false;
    if (beanfunState.status === 'loading') {
      beanfunState.status = 'idle';
      beanfunState.statusText = '官網視窗已關閉';
    }
    broadcastBeanfunState();
  });

  win.loadURL(targetUrl).catch((err) => {
    console.error('Failed to load Beanfun URL:', err);
  });

  return { ok: true, state: { ...beanfunState } };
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
    {
      label: '開啟 Beanfun 官網（抓 QR / DeepLink）',
      click: () => openBeanfunWindow('login'),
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
    updateState.hasUpdate && !updateState.skipped
      ? {
          label: `發現新版本 v${updateState.latestDisplay}（前往下載）`,
          click: () => {
            const target =
              (isValidGithubReleaseUrl(updateState.releaseUrl) && updateState.releaseUrl) ||
              RELEASES_PAGE_URL;
            void shell.openExternal(target);
          },
        }
      : {
          label: '檢查更新',
          click: async () => {
            showMainWindow();
            await runUpdateCheck({ silent: false });
          },
        },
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
    width: 600,
    height: 650,
    minWidth: 520,
    minHeight: 560,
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
      next.autoCopyBeanfunJumpUrl =
        next.autoCopyBeanfunJumpUrl !== undefined
          ? Boolean(next.autoCopyBeanfunJumpUrl)
          : currentSettings.autoCopyBeanfunJumpUrl;
      next.checkUpdatesOnStartup =
        next.checkUpdatesOnStartup !== undefined
          ? Boolean(next.checkUpdatesOnStartup)
          : currentSettings.checkUpdatesOnStartup;
      next.skippedUpdateVersion =
        typeof next.skippedUpdateVersion === 'string'
          ? next.skippedUpdateVersion.trim()
          : currentSettings.skippedUpdateVersion;

      currentSettings = next;
      persistSettings(currentSettings);
      applyLoginItemSettings(currentSettings.launchAtLogin);
      updateTrayMenu();
      recomputeBeanfunJumpUrls();
      broadcastBeanfunState();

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

  ipcMain.handle('clipboard:write-image', (_event, dataUrl) => {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return { ok: false, error: '無效的圖片資料' };
    }
    const img = nativeImage.createFromDataURL(dataUrl);
    if (img.isEmpty()) {
      return { ok: false, error: '無法解析 QR 圖片' };
    }
    clipboard.writeImage(img);
    return { ok: true };
  });

  ipcMain.handle('beanfun:get-state', () => ({ ...beanfunState }));

  ipcMain.handle('beanfun:open', (_event, options) => {
    const target = options && options.target === 'portal' ? 'portal' : 'login';
    return openBeanfunWindow(target);
  });

  ipcMain.handle('beanfun:focus', () => {
    if (!beanfunWindow || beanfunWindow.isDestroyed()) {
      return openBeanfunWindow('login');
    }
    if (beanfunWindow.isMinimized()) {
      beanfunWindow.restore();
    }
    beanfunWindow.show();
    beanfunWindow.focus();
    return { ok: true, state: { ...beanfunState } };
  });

  ipcMain.handle('beanfun:reload', () => {
    if (!beanfunWindow || beanfunWindow.isDestroyed()) {
      return openBeanfunWindow('login');
    }
    lastAutoCopiedDeeplink = '';
    beanfunWindow.webContents.reload();
    return { ok: true, state: { ...beanfunState } };
  });

  ipcMain.handle('beanfun:scan-dom', () => scanBeanfunPageDom());

  ipcMain.handle('beanfun:clear-session', () => clearBeanfunSessionAndReload());

  ipcMain.handle('beanfun:close', () => {
    if (beanfunWindow && !beanfunWindow.isDestroyed()) {
      beanfunWindow.close();
    }
    return { ok: true, state: { ...beanfunState } };
  });

  ipcMain.handle('update:get-state', () => ({ ...updateState }));

  ipcMain.handle('update:check', () => runUpdateCheck({ silent: false }));

  ipcMain.handle('update:skip', (_event, version) => {
    const targetVer =
      typeof version === 'string' && version.trim() ? version.trim() : updateState.latestVersion;
    if (targetVer) {
      currentSettings.skippedUpdateVersion = targetVer;
      persistSettings(currentSettings);
    }
    updateState = {
      ...updateState,
      skipped: true,
    };
    broadcastUpdateState();
    updateTrayMenu();
    return { ok: true, state: { ...updateState } };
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

    if (currentSettings.checkUpdatesOnStartup) {
      setTimeout(() => {
        if (!isQuitting) {
          void runUpdateCheck({ silent: true });
        }
      }, 3500);
    }

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (beanfunWindow && !beanfunWindow.isDestroyed()) {
      beanfunWindow.destroy();
    }
  });

  app.on('window-all-closed', () => {
    if (!currentSettings.minimizeToTray && process.platform !== 'darwin') {
      app.quit();
    }
  });
}
