'use strict';

const state = {
  settings: null,
  defaultBaseUrl: 'https://aassdd90629.github.io/open_deeplink',
  appVersion: '1.0',
  isPackaged: false,
  lastOutputUrl: '',
  beanfun: null,
  update: null,
};

const els = {
  appVersion: document.getElementById('appVersion'),
  tabConverter: document.getElementById('tabConverter'),
  tabBeanfun: document.getElementById('tabBeanfun'),
  tabSettings: document.getElementById('tabSettings'),
  beanfunNavDot: document.getElementById('beanfunNavDot'),
  viewConverter: document.getElementById('viewConverter'),
  viewBeanfun: document.getElementById('viewBeanfun'),
  viewSettings: document.getElementById('viewSettings'),
  hideToTrayBtn: document.getElementById('hideToTrayBtn'),
  minimizeBtn: document.getElementById('minimizeBtn'),
  closeWinBtn: document.getElementById('closeWinBtn'),

  deeplinkInput: document.getElementById('deeplinkInput'),
  openBeanfunQuickBtn: document.getElementById('openBeanfunQuickBtn'),
  pasteBtn: document.getElementById('pasteBtn'),
  quickPasteConvertBtn: document.getElementById('quickPasteConvertBtn'),
  clearBtn: document.getElementById('clearBtn'),
  charCount: document.getElementById('charCount'),
  baseUrlHintBtn: document.getElementById('baseUrlHintBtn'),
  activeBaseUrlLabel: document.getElementById('activeBaseUrlLabel'),
  copyAutoBtn: document.getElementById('copyAutoBtn'),
  copyManualBtn: document.getElementById('copyManualBtn'),

  outputModeBadge: document.getElementById('outputModeBadge'),
  outputPreview: document.getElementById('outputPreview'),
  copyOutputBtn: document.getElementById('copyOutputBtn'),
  openOutputBtn: document.getElementById('openOutputBtn'),

  bfStatusBadge: document.getElementById('bfStatusBadge'),
  bfStatusText: document.getElementById('bfStatusText'),
  bfOpenBtn: document.getElementById('bfOpenBtn'),
  bfOpenBtnLabel: document.getElementById('bfOpenBtnLabel'),
  bfOpenPortalBtn: document.getElementById('bfOpenPortalBtn'),
  bfReloadBtn: document.getElementById('bfReloadBtn'),
  bfScanDomBtn: document.getElementById('bfScanDomBtn'),
  bfClearSessionBtn: document.getElementById('bfClearSessionBtn'),
  bfSourceBadge: document.getElementById('bfSourceBadge'),
  bfCopyRawBtn: document.getElementById('bfCopyRawBtn'),
  bfSendToConverterBtn: document.getElementById('bfSendToConverterBtn'),
  bfQrFrame: document.getElementById('bfQrFrame'),
  bfQrImage: document.getElementById('bfQrImage'),
  bfQrEmpty: document.getElementById('bfQrEmpty'),
  bfCopyQrBtn: document.getElementById('bfCopyQrBtn'),
  bfCopyAutoBtn: document.getElementById('bfCopyAutoBtn'),
  bfCopyManualBtn: document.getElementById('bfCopyManualBtn'),
  bfOpenJumpBtn: document.getElementById('bfOpenJumpBtn'),
  bfJumpUrlPreview: document.getElementById('bfJumpUrlPreview'),
  bfRawDeeplinkPreview: document.getElementById('bfRawDeeplinkPreview'),

  settingsForm: document.getElementById('settingsForm'),
  baseUrlInput: document.getElementById('baseUrlInput'),
  resetBaseUrlBtn: document.getElementById('resetBaseUrlBtn'),
  baseUrlPreviewText: document.getElementById('baseUrlPreviewText'),
  autoCopyBeanfunToggle: document.getElementById('autoCopyBeanfunToggle'),
  minimizeToTrayToggle: document.getElementById('minimizeToTrayToggle'),
  showNotificationsToggle: document.getElementById('showNotificationsToggle'),
  launchAtLoginToggle: document.getElementById('launchAtLoginToggle'),
  launchAtLoginDesc: document.getElementById('launchAtLoginDesc'),
  quitAppBtn: document.getElementById('quitAppBtn'),

  checkUpdatesToggle: document.getElementById('checkUpdatesToggle'),
  checkUpdateBtn: document.getElementById('checkUpdateBtn'),
  openReleasesBtn: document.getElementById('openReleasesBtn'),
  updateStatusText: document.getElementById('updateStatusText'),
  updateBanner: document.getElementById('updateBanner'),
  updateBannerTitle: document.getElementById('updateBannerTitle'),
  updateBannerSummary: document.getElementById('updateBannerSummary'),
  updateDownloadBtn: document.getElementById('updateDownloadBtn'),
  updateNotesBtn: document.getElementById('updateNotesBtn'),
  updateSkipBtn: document.getElementById('updateSkipBtn'),

  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toastMessage'),
};

let toastTimer = null;
const copyButtonTimers = new WeakMap();

function showToast(message, type = 'info') {
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  els.toastMessage.textContent = message;
  els.toast.className = 'toast is-visible';
  if (type === 'success') els.toast.classList.add('is-success');
  if (type === 'error') els.toast.classList.add('is-error');

  toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 2400);
}

function flashActionButton(buttonEl) {
  if (!buttonEl) return;
  const existing = copyButtonTimers.get(buttonEl);
  if (existing) clearTimeout(existing);

  const titleEl = buttonEl.querySelector('.action-title');
  buttonEl.classList.add('is-copied');
  if (titleEl && titleEl.dataset.copied) {
    titleEl.textContent = titleEl.dataset.copied;
  }

  const timer = setTimeout(() => {
    buttonEl.classList.remove('is-copied');
    if (titleEl && titleEl.dataset.default) {
      titleEl.textContent = titleEl.dataset.default;
    }
  }, 1500);
  copyButtonTimers.set(buttonEl, timer);
}

function switchView(viewName) {
  const isConverter = viewName === 'converter';
  const isBeanfun = viewName === 'beanfun';
  const isSettings = viewName === 'settings';

  els.tabConverter.classList.toggle('is-active', isConverter);
  els.tabConverter.setAttribute('aria-selected', String(isConverter));
  els.tabBeanfun.classList.toggle('is-active', isBeanfun);
  els.tabBeanfun.setAttribute('aria-selected', String(isBeanfun));
  els.tabSettings.classList.toggle('is-active', isSettings);
  els.tabSettings.setAttribute('aria-selected', String(isSettings));

  els.viewConverter.classList.toggle('is-active', isConverter);
  els.viewBeanfun.classList.toggle('is-active', isBeanfun);
  els.viewSettings.classList.toggle('is-active', isSettings);
}

const BF_STATUS_META = {
  idle: { label: '未開啟', badgeClass: '' },
  loading: { label: '載入官網中', badgeClass: 'is-auto' },
  captured: { label: '已擷取 DeepLink', badgeClass: 'is-success' },
  expired: { label: 'QR 已過期', badgeClass: 'is-warn' },
  approved: { label: '已確認登入', badgeClass: 'is-success' },
  logged_in: { label: '已登入官網', badgeClass: 'is-success' },
  error: { label: '載入失敗', badgeClass: 'is-error' },
};

function renderBeanfunState() {
  const bf = state.beanfun;
  if (!bf) return;

  const meta = BF_STATUS_META[bf.status] || BF_STATUS_META.idle;
  els.bfStatusBadge.textContent = meta.label;
  els.bfStatusBadge.className = `mode-badge ${meta.badgeClass}`.trim();

  if (bf.statusText) {
    els.bfStatusText.textContent = bf.statusText;
  }

  els.bfOpenBtnLabel.textContent = bf.windowOpen ? '切換到官網視窗' : '開啟官網登入頁';
  els.bfReloadBtn.disabled = !bf.windowOpen;
  els.bfScanDomBtn.disabled = !bf.windowOpen;

  const dotActive = bf.status === 'captured' || bf.status === 'approved' || bf.status === 'logged_in';
  const dotWarn = bf.status === 'expired' || bf.status === 'error';
  els.beanfunNavDot.className = 'nav-status-dot';
  if (dotActive) els.beanfunNavDot.classList.add('is-live');
  if (dotWarn) els.beanfunNavDot.classList.add('is-warn');

  const hasQr = Boolean(bf.qrImage);
  if (hasQr) {
    els.bfQrImage.src = bf.qrImage;
    els.bfQrFrame.classList.add('has-qr');
  } else {
    els.bfQrImage.removeAttribute('src');
    els.bfQrFrame.classList.remove('has-qr');
  }
  els.bfCopyQrBtn.disabled = !hasQr;

  const hasDeeplink = Boolean(bf.deeplink);
  const hasJumpUrl = Boolean(bf.jumpUrl);
  els.bfCopyRawBtn.disabled = !hasDeeplink;
  els.bfSendToConverterBtn.disabled = !hasDeeplink;
  els.bfCopyAutoBtn.disabled = !bf.autoUrl;
  els.bfCopyManualBtn.disabled = !bf.manualUrl;
  els.bfOpenJumpBtn.disabled = !hasJumpUrl;

  if (bf.captureSource === 'network') {
    els.bfSourceBadge.textContent = bf.autoCopied ? '網路攔截・已自動複製' : '網路攔截';
    els.bfSourceBadge.className = 'mode-badge is-success';
  } else if (bf.captureSource === 'qr-decode') {
    els.bfSourceBadge.textContent = bf.autoCopied ? 'QR 圖片反解・已自動複製' : 'QR 圖片反解';
    els.bfSourceBadge.className = 'mode-badge is-success';
  } else if (bf.captureSource === 'dom') {
    els.bfSourceBadge.textContent = '頁面掃描';
    els.bfSourceBadge.className = 'mode-badge is-manual';
  } else {
    els.bfSourceBadge.textContent = '待擷取';
    els.bfSourceBadge.className = 'mode-badge';
  }

  if (hasJumpUrl) {
    els.bfJumpUrlPreview.textContent = bf.jumpUrl;
    els.bfJumpUrlPreview.className = `output-well bf-url-well has-value ${
      bf.mode === 'manual' ? 'is-manual' : ''
    }`;
  } else {
    els.bfJumpUrlPreview.textContent =
      '打開官網登入頁後，系統會自動攔截 DeepLink 並產生可點擊的 https:// 連結。';
    els.bfJumpUrlPreview.className = 'output-well bf-url-well';
  }

  els.bfRawDeeplinkPreview.textContent = hasDeeplink ? bf.deeplink : '尚無資料';
}

function syncBeanfunToConverter(bf, showMessage = false) {
  if (!bf || !bf.deeplink) return;
  els.deeplinkInput.value = bf.deeplink;
  updateCharCount();
  if (bf.jumpUrl) {
    const modeLabel = bf.mode === 'manual' ? '手動跳轉' : '自動跳轉';
    const suffix = bf.autoCopied ? '官網擷取・已複製' : '官網擷取';
    setOutputDisplay(bf.jumpUrl, bf.mode || 'auto', `${modeLabel}・${suffix}`);
  }
  if (showMessage) {
    showToast('已將官網 DeepLink 帶入轉換頁', 'success');
  }
}

function renderUpdateState() {
  const upd = state.update;
  const curLabel = `v${state.appVersion}`;
  if (!upd) {
    els.appVersion.textContent = curLabel;
    els.appVersion.classList.remove('has-update');
    els.updateBanner.hidden = true;
    els.updateStatusText.textContent = `目前版本：${curLabel}`;
    return;
  }

  const showBanner = Boolean(upd.hasUpdate && !upd.skipped);
  els.updateBanner.hidden = !showBanner;

  if (showBanner) {
    els.appVersion.textContent = `${curLabel} → v${upd.latestDisplay}`;
    els.appVersion.classList.add('has-update');
    els.appVersion.title = `有新版本 v${upd.latestDisplay}，點擊前往下載`;
    els.updateBannerTitle.textContent = `發現新版本 v${upd.latestDisplay}`;
    els.updateBannerSummary.textContent =
      upd.summary || '已有新版本發佈於 GitHub Releases，建議下載新版免安裝程式。';
    els.updateDownloadBtn.textContent = upd.downloadUrl ? '直接下載 .exe' : '前往下載頁';
  } else {
    els.appVersion.textContent = curLabel;
    els.appVersion.classList.remove('has-update');
    els.appVersion.title = '點擊查看版本與更新';
  }

  els.checkUpdateBtn.disabled = upd.status === 'checking';
  els.checkUpdateBtn.textContent = upd.status === 'checking' ? '檢查中...' : '立即檢查更新';

  if (upd.status === 'checking') {
    els.updateStatusText.textContent = `目前版本：${curLabel}（正在向 GitHub 查詢最新版本...）`;
  } else if (upd.status === 'available') {
    const skippedTag = upd.skipped ? '（已略過提醒）' : '';
    els.updateStatusText.textContent = `目前版本：${curLabel}・最新正式版：v${upd.latestDisplay}${skippedTag}`;
  } else if (upd.status === 'up_to_date') {
    els.updateStatusText.textContent = `目前版本：${curLabel}（已是最新版本）`;
  } else if (upd.status === 'error') {
    els.updateStatusText.textContent = `目前版本：${curLabel}・${upd.error || '檢查更新失敗'}`;
  } else {
    els.updateStatusText.textContent = `目前版本：${curLabel}`;
  }
}

function updateCharCount() {
  const cleanedLen = els.deeplinkInput.value.replace(/\s/g, '').length;
  els.charCount.textContent = `${cleanedLen} 字元`;
}

function renderEmptyOutputHint() {
  els.outputPreview.textContent = '';
  els.outputPreview.append('貼上 Deeplink 後點擊上方按鈕，或按 ');
  const k1 = document.createElement('kbd');
  k1.className = 'inline-kbd';
  k1.textContent = 'Ctrl';
  const k2 = document.createElement('kbd');
  k2.className = 'inline-kbd';
  k2.textContent = 'Enter';
  els.outputPreview.append(k1, '+', k2, ' 快速產生並複製。');
}

function setOutputDisplay(jumpUrl, mode, labelOverride) {
  state.lastOutputUrl = jumpUrl || '';
  if (!jumpUrl) {
    renderEmptyOutputHint();
    els.outputPreview.className = 'output-well';
    els.outputModeBadge.textContent = '待命';
    els.outputModeBadge.className = 'mode-badge';
    els.copyOutputBtn.disabled = true;
    els.openOutputBtn.disabled = true;
    return;
  }

  els.outputPreview.textContent = jumpUrl;
  els.outputPreview.className = `output-well has-value ${mode === 'manual' ? 'is-manual' : ''}`;
  els.outputModeBadge.textContent =
    labelOverride || (mode === 'auto' ? '自動跳轉・已複製' : '手動跳轉・已複製');
  els.outputModeBadge.className = `mode-badge ${mode === 'auto' ? 'is-auto' : 'is-manual'}`;
  els.copyOutputBtn.disabled = false;
  els.openOutputBtn.disabled = false;
}

function updateBaseUrlPreview() {
  const raw = els.baseUrlInput.value.trim().replace(/\/+$/, '') || state.defaultBaseUrl;
  els.baseUrlPreviewText.textContent = `自動跳轉將指向：${raw}/autoopen_deeplink.html?token=...`;
}

function syncUiFromState() {
  if (!state.settings) return;

  const { settings } = state;

  els.activeBaseUrlLabel.textContent = settings.baseUrl.replace(/^https?:\/\//i, '');
  els.closeWinBtn.title = settings.minimizeToTray ? '縮小至系統匣' : '結束程式';

  els.baseUrlInput.value = settings.baseUrl;
  updateBaseUrlPreview();

  const modeRadios = els.settingsForm.querySelectorAll('input[name="quickConvertMode"]');
  modeRadios.forEach((radio) => {
    radio.checked = radio.value === settings.quickConvertMode;
  });

  els.checkUpdatesToggle.checked = settings.checkUpdatesOnStartup !== false;
  els.autoCopyBeanfunToggle.checked = settings.autoCopyBeanfunJumpUrl !== false;
  els.minimizeToTrayToggle.checked = Boolean(settings.minimizeToTray);
  els.showNotificationsToggle.checked = Boolean(settings.showNotifications);
  els.launchAtLoginToggle.checked = Boolean(settings.launchAtLogin);

  if (!state.isPackaged) {
    els.launchAtLoginDesc.textContent = '登入系統時自動啟動（使用打包後的 .exe 時生效）';
  }
}

async function handleConvert(mode) {
  const raw = els.deeplinkInput.value;
  const result = await window.desktopAPI.convertAndCopy(raw, mode);
  if (!result.ok) {
    showToast(result.error || '轉換失敗', 'error');
    els.deeplinkInput.focus();
    return;
  }

  setOutputDisplay(result.jumpUrl, mode);
  flashActionButton(mode === 'auto' ? els.copyAutoBtn : els.copyManualBtn);
  const label = mode === 'auto' ? '自動跳轉網址' : '手動跳轉網址';
  showToast(`已複製${label}`, 'success');
}

async function handlePaste() {
  const text = await window.desktopAPI.readClipboard();
  if (!text || !text.trim()) {
    showToast('剪貼簿目前沒有文字內容', 'error');
    return;
  }
  els.deeplinkInput.value = text;
  updateCharCount();
  showToast('已貼上剪貼簿內容');
}

async function handleQuickPasteConvert() {
  const mode = state.settings?.quickConvertMode || 'auto';
  const result = await window.desktopAPI.quickConvertClipboard(mode);
  if (!result.ok) {
    showToast(result.error || '快速轉換失敗', 'error');
    return;
  }
  els.deeplinkInput.value = result.deeplink;
  updateCharCount();
  setOutputDisplay(result.jumpUrl, result.mode);
  flashActionButton(result.mode === 'auto' ? els.copyAutoBtn : els.copyManualBtn);
  const label = result.mode === 'auto' ? '自動跳轉網址' : '手動跳轉網址';
  showToast(`已快速轉換並複製${label}`, 'success');
}

async function handleSaveSettings(event) {
  event.preventDefault();

  const checkedMode = els.settingsForm.querySelector('input[name="quickConvertMode"]:checked');
  const payload = {
    baseUrl: els.baseUrlInput.value.trim() || state.defaultBaseUrl,
    quickConvertMode: checkedMode ? checkedMode.value : 'auto',
    checkUpdatesOnStartup: els.checkUpdatesToggle.checked,
    autoCopyBeanfunJumpUrl: els.autoCopyBeanfunToggle.checked,
    minimizeToTray: els.minimizeToTrayToggle.checked,
    showNotifications: els.showNotificationsToggle.checked,
    launchAtLogin: els.launchAtLoginToggle.checked,
  };

  const res = await window.desktopAPI.saveSettings(payload);
  if (!res.ok) {
    showToast(res.error || '儲存設定失敗', 'error');
    return;
  }

  state.settings = res.settings;
  syncUiFromState();
  showToast('設定已儲存並立即套用', 'success');
}

function bindEvents() {
  els.tabConverter.addEventListener('click', () => switchView('converter'));
  els.tabBeanfun.addEventListener('click', () => switchView('beanfun'));
  els.tabSettings.addEventListener('click', () => switchView('settings'));
  els.baseUrlHintBtn.addEventListener('click', () => switchView('settings'));

  els.openBeanfunQuickBtn.addEventListener('click', async () => {
    switchView('beanfun');
    const res = await window.desktopAPI.openBeanfun('login');
    if (res?.state) {
      state.beanfun = res.state;
      renderBeanfunState();
    }
  });

  els.bfOpenBtn.addEventListener('click', async () => {
    const res = state.beanfun?.windowOpen
      ? await window.desktopAPI.focusBeanfun()
      : await window.desktopAPI.openBeanfun('login');
    if (res?.state) {
      state.beanfun = res.state;
      renderBeanfunState();
    }
  });

  els.bfOpenPortalBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.openBeanfun('portal');
    if (res?.state) {
      state.beanfun = res.state;
      renderBeanfunState();
    }
  });

  els.bfReloadBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.reloadBeanfun();
    if (res?.state) {
      state.beanfun = res.state;
      renderBeanfunState();
    }
    showToast('已重新整理官網頁面');
  });

  els.bfScanDomBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.scanBeanfunDom();
    if (!res.ok) {
      showToast(res.error || '頁面掃描未發現 QR 或 DeepLink', 'error');
      return;
    }
    if (res.state) {
      state.beanfun = res.state;
      renderBeanfunState();
      syncBeanfunToConverter(res.state, false);
    }
    showToast('已從官網頁面掃描到 QR / DeepLink', 'success');
  });

  els.bfClearSessionBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.clearBeanfunSession();
    if (res?.state) {
      state.beanfun = res.state;
      renderBeanfunState();
    }
    showToast('已清除官網登入狀態');
  });

  els.bfCopyQrBtn.addEventListener('click', async () => {
    if (!state.beanfun?.qrImage) return;
    const res = await window.desktopAPI.writeClipboardImage(state.beanfun.qrImage);
    if (!res.ok) {
      showToast(res.error || '複製 QR 圖片失敗', 'error');
      return;
    }
    showToast('已複製 QR Code 圖片到剪貼簿', 'success');
  });

  els.bfCopyAutoBtn.addEventListener('click', async () => {
    const url = state.beanfun?.autoUrl;
    if (!url) return;
    await window.desktopAPI.writeClipboard(url);
    state.beanfun.jumpUrl = url;
    state.beanfun.mode = 'auto';
    renderBeanfunState();
    setOutputDisplay(url, 'auto', '自動跳轉・官網擷取');
    showToast('已複製自動跳轉 https:// 網址', 'success');
  });

  els.bfCopyManualBtn.addEventListener('click', async () => {
    const url = state.beanfun?.manualUrl;
    if (!url) return;
    await window.desktopAPI.writeClipboard(url);
    state.beanfun.jumpUrl = url;
    state.beanfun.mode = 'manual';
    renderBeanfunState();
    setOutputDisplay(url, 'manual', '手動跳轉・官網擷取');
    showToast('已複製手動跳轉 https:// 網址', 'success');
  });

  els.bfCopyRawBtn.addEventListener('click', async () => {
    const raw = state.beanfun?.deeplink;
    if (!raw) return;
    await window.desktopAPI.writeClipboard(raw);
    showToast('已複製原始 DeepLink', 'success');
  });

  els.bfSendToConverterBtn.addEventListener('click', () => {
    if (!state.beanfun?.deeplink) return;
    syncBeanfunToConverter(state.beanfun, true);
    switchView('converter');
  });

  els.bfOpenJumpBtn.addEventListener('click', async () => {
    const url = state.beanfun?.jumpUrl;
    if (!url) return;
    const res = await window.desktopAPI.openExternal(url);
    if (!res.ok) {
      showToast(res.error || '無法開啟瀏覽器', 'error');
    }
  });

  els.hideToTrayBtn.addEventListener('click', () => window.desktopAPI.hideToTray());
  els.minimizeBtn.addEventListener('click', () => window.desktopAPI.minimizeWindow());
  els.closeWinBtn.addEventListener('click', () => window.desktopAPI.closeWindow());

  els.deeplinkInput.addEventListener('input', updateCharCount);
  els.deeplinkInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      handleConvert(event.shiftKey ? 'manual' : 'auto');
    }
  });

  els.pasteBtn.addEventListener('click', handlePaste);
  els.quickPasteConvertBtn.addEventListener('click', handleQuickPasteConvert);
  els.clearBtn.addEventListener('click', () => {
    els.deeplinkInput.value = '';
    updateCharCount();
    setOutputDisplay('', 'auto');
    els.deeplinkInput.focus();
  });

  els.copyAutoBtn.addEventListener('click', () => handleConvert('auto'));
  els.copyManualBtn.addEventListener('click', () => handleConvert('manual'));

  els.copyOutputBtn.addEventListener('click', async () => {
    if (!state.lastOutputUrl) return;
    await window.desktopAPI.writeClipboard(state.lastOutputUrl);
    showToast('已再次複製跳轉網址', 'success');
  });

  els.openOutputBtn.addEventListener('click', async () => {
    if (!state.lastOutputUrl) return;
    const res = await window.desktopAPI.openExternal(state.lastOutputUrl);
    if (!res.ok) {
      showToast(res.error || '無法開啟瀏覽器', 'error');
    }
  });

  els.baseUrlInput.addEventListener('input', updateBaseUrlPreview);
  els.resetBaseUrlBtn.addEventListener('click', () => {
    els.baseUrlInput.value = state.defaultBaseUrl;
    updateBaseUrlPreview();
  });

  els.settingsForm.addEventListener('submit', handleSaveSettings);
  els.quitAppBtn.addEventListener('click', () => window.desktopAPI.quitApp());

  els.appVersion.addEventListener('click', async () => {
    if (state.update?.hasUpdate && !state.update?.skipped) {
      const target = state.update.releaseUrl || 'https://github.com/aassdd90629/open_deeplink/releases/latest';
      await window.desktopAPI.openExternal(target);
      return;
    }
    switchView('settings');
  });

  els.updateDownloadBtn.addEventListener('click', async () => {
    const target =
      state.update?.downloadUrl ||
      state.update?.releaseUrl ||
      'https://github.com/aassdd90629/open_deeplink/releases/latest';
    const res = await window.desktopAPI.openExternal(target);
    if (!res.ok) {
      showToast(res.error || '無法開啟下載連結', 'error');
    }
  });

  els.updateNotesBtn.addEventListener('click', async () => {
    const target =
      state.update?.releaseUrl || 'https://github.com/aassdd90629/open_deeplink/releases/latest';
    const res = await window.desktopAPI.openExternal(target);
    if (!res.ok) {
      showToast(res.error || '無法開啟更新頁面', 'error');
    }
  });

  els.updateSkipBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.skipUpdateVersion(state.update?.latestVersion || '');
    if (res?.state) {
      state.update = res.state;
      renderUpdateState();
    }
    showToast('已略過此版本更新提醒');
  });

  els.checkUpdateBtn.addEventListener('click', async () => {
    const res = await window.desktopAPI.checkForUpdates();
    if (res?.state) {
      state.update = res.state;
      renderUpdateState();
    }
    if (!res.ok) {
      showToast(res.error || '檢查更新失敗', 'error');
    } else if (res.state?.hasUpdate) {
      showToast(`發現新版本 v${res.state.latestDisplay}`, 'success');
    } else {
      showToast('目前已是最新版本', 'success');
    }
  });

  els.openReleasesBtn.addEventListener('click', async () => {
    const target =
      state.update?.releaseUrl || 'https://github.com/aassdd90629/open_deeplink/releases/latest';
    await window.desktopAPI.openExternal(target);
  });

  window.desktopAPI.onQuickConvertResult((payload) => {
    if (!payload.ok) {
      if (payload.source !== 'ui') {
        showToast(payload.error || '背景快速轉換失敗', 'error');
      }
      return;
    }
    els.deeplinkInput.value = payload.deeplink;
    updateCharCount();
    const badgeText =
      payload.mode === 'auto' ? '自動跳轉・快速轉換' : '手動跳轉・快速轉換';
    setOutputDisplay(payload.jumpUrl, payload.mode, badgeText);
  });

  window.desktopAPI.onSettingsUpdated(({ settings }) => {
    state.settings = settings;
    syncUiFromState();
  });

  window.desktopAPI.onWindowShown(() => {
    if (els.viewConverter.classList.contains('is-active')) {
      els.deeplinkInput.focus();
    }
  });

  window.desktopAPI.onBeanfunState((bfState) => {
    state.beanfun = bfState;
    renderBeanfunState();
  });

  window.desktopAPI.onBeanfunCaptured((bfState) => {
    state.beanfun = bfState;
    renderBeanfunState();
    if (bfState.deeplink) {
      syncBeanfunToConverter(bfState, false);
      const fromQr = bfState.captureSource === 'qr-decode';
      showToast(
        bfState.autoCopied
          ? fromQr
            ? '已從 QR 圖片反解 DeepLink 並自動複製 https 網址'
            : '已從官網擷取 DeepLink 並自動複製 https 網址'
          : fromQr
            ? '已從 QR 圖片反解 DeepLink 並轉成 https 網址'
            : '已從官網擷取 DeepLink 並轉成 https 網址',
        'success'
      );
    } else if (bfState.qrImage) {
      showToast('已從官網擷取 QR Code 圖片', 'success');
    }
  });

  window.desktopAPI.onUpdateState((updState) => {
    state.update = updState;
    renderUpdateState();
  });
}

async function init() {
  bindEvents();
  const [initial, bfInitial, updInitial] = await Promise.all([
    window.desktopAPI.getState(),
    window.desktopAPI.getBeanfunState(),
    window.desktopAPI.getUpdateState(),
  ]);
  state.settings = initial.settings;
  state.defaultBaseUrl = initial.defaultBaseUrl || state.defaultBaseUrl;
  state.appVersion = initial.appVersion || '1.0';
  state.isPackaged = Boolean(initial.isPackaged);
  state.beanfun = bfInitial;
  state.update = updInitial;
  syncUiFromState();
  renderBeanfunState();
  renderUpdateState();
  updateCharCount();
}

init();
