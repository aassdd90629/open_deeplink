'use strict';

const DEFAULT_BASE_URL = 'https://aassdd90629.github.io/open_deeplink';

const MODE_PAGES = {
  auto: 'autoopen_deeplink.html',
  manual: 'btnopen_deeplink.html',
};

const BLOCKED_DEEPLINK_SCHEMES = new Set([
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
  'blob:',
  'about:',
  'chrome:',
  'edge:',
  'devtools:',
  'filesystem:',
  'cmd:',
  'ms-msdt:',
  'search-ms:',
  'shell:',
]);

function isSafeDeeplinkUrl(rawInput) {
  if (typeof rawInput !== 'string') {
    return false;
  }
  const cleaned = rawInput.replace(/\s/g, '');
  if (!cleaned || /[\u0000-\u001f\u007f]/.test(cleaned)) {
    return false;
  }
  const schemeMatch = cleaned.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:)/);
  if (!schemeMatch) {
    return false;
  }
  const protocol = schemeMatch[1].toLowerCase();
  return !BLOCKED_DEEPLINK_SCHEMES.has(protocol);
}

function normalizeBaseUrl(rawBaseUrl) {
  const trimmed = typeof rawBaseUrl === 'string' ? rawBaseUrl.trim() : '';
  const candidate = trimmed || DEFAULT_BASE_URL;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Base URL 格式無效，請輸入完整的 http:// 或 https:// 網址');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 僅支援 http:// 或 https:// 協定');
  }

  // Strip trailing slashes and query/hash for a clean base path
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function cleanDeeplink(rawInput) {
  if (typeof rawInput !== 'string') {
    return '';
  }
  return rawInput.replace(/\s/g, '');
}

function isAlreadyJumpUrl(text) {
  const cleaned = cleanDeeplink(text);
  if (!cleaned) {
    return false;
  }
  try {
    const parsed = new URL(cleaned);
    const pathname = parsed.pathname.toLowerCase();
    return (
      (pathname.endsWith('/autoopen_deeplink.html') ||
        pathname.endsWith('/btnopen_deeplink.html')) &&
      parsed.searchParams.has('token')
    );
  } catch {
    return false;
  }
}

function buildJumpUrl(rawDeeplink, mode = 'auto', baseUrl = DEFAULT_BASE_URL) {
  const page = MODE_PAGES[mode];
  if (!page) {
    throw new Error(`不支援的跳轉模式：${mode}`);
  }

  const deeplink = cleanDeeplink(rawDeeplink);
  if (!deeplink) {
    throw new Error('請輸入 deeplink');
  }
  if (!isSafeDeeplinkUrl(deeplink)) {
    throw new Error('Deeplink 協定無效或不安全（已封鎖 javascript: / data: / file: 等危險協定）');
  }

  const normalizedBase = normalizeBaseUrl(baseUrl);
  const encoded = Buffer.from(deeplink, 'utf8').toString('base64');
  // encodeURIComponent ensures '+' in Base64 is not interpreted as a space by URLSearchParams.get('token')
  const jumpUrl = `${normalizedBase}/${page}?token=${encodeURIComponent(encoded)}`;

  return {
    deeplink,
    encoded,
    jumpUrl,
    mode,
    page,
    baseUrl: normalizedBase,
  };
}

function decodeJumpUrl(jumpUrl) {
  const parsed = new URL(jumpUrl);
  const token = parsed.searchParams.get('token');
  if (!token) {
    throw new Error('網址中找不到 token 參數');
  }
  return Buffer.from(token, 'base64').toString('utf8');
}

module.exports = {
  DEFAULT_BASE_URL,
  MODE_PAGES,
  BLOCKED_DEEPLINK_SCHEMES,
  isSafeDeeplinkUrl,
  normalizeBaseUrl,
  cleanDeeplink,
  isAlreadyJumpUrl,
  buildJumpUrl,
  decodeJumpUrl,
};
