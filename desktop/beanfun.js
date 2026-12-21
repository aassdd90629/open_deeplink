'use strict';

const jsQR = require('jsqr');
const { isSafeDeeplinkUrl } = require('./converter');

const BEANFUN_LOGIN_URL =
  'https://tw.games.gamania.com/beanfun_block/bflogin/default.aspx?service=999999_T0';
const BEANFUN_PORTAL_URL = 'https://tw.games.gamania.com/';
const BEANFUN_SESSION_PARTITION = 'persist:beanfun-official';

const BEANFUN_CORE_DOMAINS = ['gamania.com', 'beanfun.com'];
const BEANFUN_WINDOW_ALLOWED_DOMAINS = [
  'gamania.com',
  'beanfun.com',
  'gashpoint.com',
  'google.com',
  'gstatic.com',
  'recaptcha.net',
  'facebook.com',
  'apple.com',
  'line.me',
];

function matchesDomainSuffix(hostname, domain) {
  if (typeof hostname !== 'string' || typeof domain !== 'string') {
    return false;
  }
  const h = hostname.toLowerCase();
  const d = domain.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

function hasEmbeddedCredentials(parsedUrl) {
  return Boolean(parsedUrl && (parsedUrl.username || parsedUrl.password));
}

function isBeanfunCoreOrigin(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || hasEmbeddedCredentials(parsed)) {
    return false;
  }
  return BEANFUN_CORE_DOMAINS.some((domain) => matchesDomainSuffix(parsed.hostname, domain));
}

/**
 * Restrict in-window navigation to HTTPS on official Beanfun / Gamania and
 * verification/OAuth domains (reCAPTCHA, Google, etc.), plus `about:blank`.
 */
function isAllowedBeanfunWindowUrl(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return false;
  }
  const trimmed = urlString.trim();
  if (trimmed === 'about:blank') {
    return true;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || hasEmbeddedCredentials(parsed)) {
    return false;
  }
  return BEANFUN_WINDOW_ALLOWED_DOMAINS.some((domain) =>
    matchesDomainSuffix(parsed.hostname, domain)
  );
}

/**
 * Redact sensitive query/fragment/path tokens from URLs before logging.
 * Mirrors Beanfun-code's `core::redact::redact_uri`.
 */
function redactUriForLog(raw) {
  if (typeof raw !== 'string' || !raw) {
    return '[REDACTED](0)';
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return `[REDACTED](${raw.length})`;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `${parsed.protocol}//[REDACTED](${raw.length})`;
  }
  const hadSecretParts = Boolean(parsed.search || parsed.hash || parsed.username || parsed.password);
  const base = `${parsed.origin}${parsed.pathname}`;
  return hadSecretParts ? `${base}?[REDACTED]` : base;
}

const KNOWN_GAME_PROTOCOLS = new Set([
  'beanfun:',
  'beanfunapp:',
  'beanfunplugin:',
  'bf:',
  'ggm:',
  'gamania:',
  'gash:',
  'maple:',
  'maplestory:',
]);

const NON_EXTERNAL_PROTOCOLS = new Set([
  'http:',
  'https:',
  'about:',
  'blob:',
  'data:',
  'javascript:',
  'file:',
  'chrome:',
  'devtools:',
  'view-source:',
]);

const BLOCKED_EXTERNAL_PROTOCOLS = new Set([
  'cmd:',
  'ms-msdt:',
  'search-ms:',
  'shell:',
  'vbscript:',
]);

/**
 * Unwrap Beanfun's `play.games.gamania.com/.../deeplink/?url=...` redirect wrapper.
 * Mirrors `normalize_beanfun_app_deeplink` from Beanfun-code.
 */
function normalizeBeanfunDeeplink(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  let uri;
  try {
    uri = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (uri.hostname.toLowerCase() !== 'play.games.gamania.com') {
    return trimmed;
  }

  if (!uri.pathname.toLowerCase().includes('deeplink')) {
    return trimmed;
  }

  for (const [key, value] of uri.searchParams.entries()) {
    if (key.toLowerCase() === 'url' && value.trim()) {
      return value.trim();
    }
  }

  return trimmed;
}

/**
 * Ensure a raw base64 PNG or data URL becomes a usable `data:image/...` URL.
 */
function normalizeQrImageDataUrl(rawImage) {
  if (typeof rawImage !== 'string') {
    return '';
  }
  const trimmed = rawImage.trim();
  if (!trimmed) {
    return '';
  }
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed) && trimmed.replace(/\s+/g, '').length >= 64) {
    return `data:image/png;base64,${trimmed.replace(/\s+/g, '')}`;
  }
  return '';
}

function isLikelyUrlOrScheme(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return /^[a-z][a-z0-9+.-]*:\/\/\S+/i.test(trimmed) && isSafeDeeplinkUrl(trimmed);
}

function findFieldsRecursively(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 5) {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      findFieldsRecursively(item, out, depth + 1);
    }
    return;
  }

  for (const [key, value] of Object.entries(node)) {
    const lower = key.toLowerCase();
    if (typeof value === 'string') {
      if (!out.rawDeeplink && lower.includes('deeplink') && isLikelyUrlOrScheme(value)) {
        out.rawDeeplink = value.trim();
      } else if (
        !out.qrImage &&
        (lower === 'qrimage' || lower === 'qrcodeimage' || lower === 'qrcode')
      ) {
        const normalizedImg = normalizeQrImageDataUrl(value);
        if (normalizedImg) {
          out.qrImage = normalizedImg;
        }
      }
    } else if (value && typeof value === 'object') {
      findFieldsRecursively(value, out, depth + 1);
    }
  }
}

/**
 * Parse a `Login/InitLogin` (or similar JSON) response body and extract
 * `{ deeplink, rawDeeplink, qrImage }`.
 */
function extractInitLoginPayload(bodyText) {
  if (typeof bodyText !== 'string' || !bodyText.trim()) {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  // Official InitLogin returns `{ Result: 0, ResultData: { QRImage, DeepLink } }`.
  // If Result is explicitly a non-zero number, treat as error response.
  if (typeof parsed.Result === 'number' && parsed.Result !== 0) {
    return null;
  }

  const out = {
    rawDeeplink: '',
    qrImage: '',
  };

  const resultData = parsed.ResultData;
  if (resultData && typeof resultData === 'object') {
    if (typeof resultData.DeepLink === 'string' && resultData.DeepLink.trim()) {
      out.rawDeeplink = resultData.DeepLink.trim();
    }
    if (typeof resultData.QRImage === 'string' && resultData.QRImage.trim()) {
      out.qrImage = normalizeQrImageDataUrl(resultData.QRImage);
    }
  }

  // Fallback recursive scan if official field nesting or casing changes in future updates
  if (!out.rawDeeplink || !out.qrImage) {
    findFieldsRecursively(parsed, out);
  }

  const rawCandidate = out.rawDeeplink ? normalizeBeanfunDeeplink(out.rawDeeplink) : '';
  const deeplink = rawCandidate && isSafeDeeplinkUrl(rawCandidate) ? rawCandidate : '';
  if (!deeplink && !out.qrImage) {
    return null;
  }

  return {
    deeplink,
    rawDeeplink: out.rawDeeplink,
    qrImage: out.qrImage,
  };
}

/**
 * Parse `QRLogin/CheckLoginStatus` response body to detect login status changes.
 * Returns `'approved' | 'expired' | 'pending' | 'failed' | null`.
 */
function extractQrPollStatus(bodyText) {
  if (typeof bodyText !== 'string' || !bodyText.trim()) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return null;
  }
  const msg = typeof parsed?.ResultMessage === 'string' ? parsed.ResultMessage.trim() : '';
  if (!msg) {
    return null;
  }
  if (msg === 'Success') return 'approved';
  if (msg === 'Token Expired') return 'expired';
  if (msg === 'Wait Login') return 'pending';
  if (msg === 'Failed') return 'failed';
  return null;
}

/**
 * Decide whether a network response URL is worth inspecting via CDP.
 */
function isBeanfunInspectableResponse(urlString, mimeType = '') {
  if (!isBeanfunCoreOrigin(urlString)) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const lowerPath = parsed.pathname.toLowerCase();
  const isLoginEndpoint =
    lowerPath.includes('initlogin') ||
    lowerPath.includes('checkloginstatus') ||
    lowerPath.includes('qrlogin') ||
    lowerPath.includes('qrcode');

  if (isLoginEndpoint) {
    return true;
  }

  // Future-proofing: inspect JSON responses on login.* host even if endpoint path changes
  const lowerMime = String(mimeType || '').toLowerCase();
  return host.startsWith('login.') && lowerMime.includes('json');
}

/**
 * Build a genuine Chrome-like User-Agent by removing Electron/app tokens from Chromium's UA.
 */
function buildCleanBrowserUserAgent(defaultUa) {
  if (typeof defaultUa !== 'string' || !defaultUa.trim()) {
    return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  }
  return defaultUa
    .replace(/\s+Electron\/\S+/gi, '')
    .replace(/\s+open-deeplink-desktop\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Classify whether a navigation URL is an external custom protocol (e.g. game launcher).
 * Returns `{ isExternal: boolean, autoAllow: boolean, blocked: boolean, protocol: string }`.
 */
function classifyExternalProtocol(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return { isExternal: false, autoAllow: false, blocked: false, protocol: '' };
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return { isExternal: false, autoAllow: false, blocked: false, protocol: '' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (NON_EXTERNAL_PROTOCOLS.has(protocol)) {
    return { isExternal: false, autoAllow: false, blocked: false, protocol };
  }
  if (BLOCKED_EXTERNAL_PROTOCOLS.has(protocol)) {
    return { isExternal: true, autoAllow: false, blocked: true, protocol };
  }
  return {
    isExternal: true,
    autoAllow: KNOWN_GAME_PROTOCOLS.has(protocol),
    blocked: false,
    protocol,
  };
}

/**
 * Check whether the Beanfun window has landed on the logged-in portal page.
 */
function isBeanfunPortalLanding(urlString) {
  if (typeof urlString !== 'string') {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }
  if (parsed.hostname.toLowerCase() !== 'tw.games.gamania.com') {
    return false;
  }
  const lowerPath = parsed.pathname.toLowerCase();
  if (lowerPath.includes('/bflogin/default.aspx')) {
    return false;
  }
  return (
    lowerPath === '/' ||
    lowerPath === '/tw/' ||
    lowerPath === '/index.aspx' ||
    lowerPath === '/tw/index.aspx' ||
    lowerPath.includes('/beanfun_block/bflogin/return.aspx') ||
    lowerPath.startsWith('/game') ||
    lowerPath.startsWith('/tw/game')
  );
}

/**
 * Convert an Electron BGRA bitmap buffer to RGBA composited onto solid white,
 * so transparent-background QR PNGs decode reliably.
 */
function bgraToRgbaOnWhite(bgraBuffer, width, height) {
  const pixelCount = width * height;
  const rgba = new Uint8ClampedArray(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const b = bgraBuffer[offset];
    const g = bgraBuffer[offset + 1];
    const r = bgraBuffer[offset + 2];
    const a = bgraBuffer[offset + 3];
    if (a === 255) {
      rgba[offset] = r;
      rgba[offset + 1] = g;
      rgba[offset + 2] = b;
      rgba[offset + 3] = 255;
    } else if (a === 0) {
      rgba[offset] = 255;
      rgba[offset + 1] = 255;
      rgba[offset + 2] = 255;
      rgba[offset + 3] = 255;
    } else {
      const alpha = a / 255;
      const inv = 1 - alpha;
      rgba[offset] = Math.round(r * alpha + 255 * inv);
      rgba[offset + 1] = Math.round(g * alpha + 255 * inv);
      rgba[offset + 2] = Math.round(b * alpha + 255 * inv);
      rgba[offset + 3] = 255;
    }
  }
  return rgba;
}

/**
 * Add a solid white quiet-zone border around an RGBA buffer to help decode
 * tightly-cropped QR canvases or screenshots.
 */
function padRgbaWithWhiteBorder(rgba, width, height, padding = 16) {
  const newWidth = width + padding * 2;
  const newHeight = height + padding * 2;
  const padded = new Uint8ClampedArray(newWidth * newHeight * 4);
  padded.fill(255);

  const rowBytes = width * 4;
  for (let y = 0; y < height; y += 1) {
    const srcStart = y * rowBytes;
    const dstStart = ((y + padding) * newWidth + padding) * 4;
    padded.set(rgba.subarray(srcStart, srcStart + rowBytes), dstStart);
  }

  return { rgba: padded, width: newWidth, height: newHeight };
}

/**
 * Decode a QR Code directly from an RGBA Uint8ClampedArray.
 * Returns `{ text, deeplink, rawDeeplink }` or `null`.
 */
function decodeQrFromRgba(rgba, width, height) {
  if (!rgba || !width || !height || rgba.length !== width * height * 4) {
    return null;
  }

  let decoded = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
  if (!decoded) {
    const padded = padRgbaWithWhiteBorder(rgba, width, height, 16);
    decoded = jsQR(padded.rgba, padded.width, padded.height, {
      inversionAttempts: 'attemptBoth',
    });
  }

  const text = decoded && typeof decoded.data === 'string' ? decoded.data.trim() : '';
  if (!text) {
    return null;
  }

  const normalized = normalizeBeanfunDeeplink(text);
  if (!isSafeDeeplinkUrl(normalized)) {
    return null;
  }

  return {
    text,
    rawDeeplink: text,
    deeplink: normalized,
  };
}

/**
 * Decode a QR Code from an Electron BGRA bitmap Buffer.
 */
function decodeQrFromBgra(bgraBuffer, width, height) {
  if (!bgraBuffer || !width || !height || bgraBuffer.length !== width * height * 4) {
    return null;
  }
  const rgba = bgraToRgbaOnWhite(bgraBuffer, width, height);
  return decodeQrFromRgba(rgba, width, height);
}

module.exports = {
  BEANFUN_LOGIN_URL,
  BEANFUN_PORTAL_URL,
  BEANFUN_SESSION_PARTITION,
  matchesDomainSuffix,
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
  bgraToRgbaOnWhite,
  padRgbaWithWhiteBorder,
  decodeQrFromRgba,
  decodeQrFromBgra,
};
