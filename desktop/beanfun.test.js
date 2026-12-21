'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('./beanfun');
const { buildJumpUrl, decodeJumpUrl } = require('./converter');

test('normalizeBeanfunDeeplink unwraps play.games.gamania.com wrapper', () => {
  const wrapped =
    'https://play.games.gamania.com/app/deeplink/?url=https%3A%2F%2Ftarget.example%2Fauth%3Ftoken%3Dabc';
  assert.equal(normalizeBeanfunDeeplink(wrapped), 'https://target.example/auth?token=abc');

  const upperHost = 'https://Play.Games.Gamania.COM/app/DeepLink/?URL=beanfunapp://login?code=123';
  assert.equal(normalizeBeanfunDeeplink(upperHost), 'beanfunapp://login?code=123');

  // Pass-through cases
  assert.equal(
    normalizeBeanfunDeeplink('beanfunapp://login?token=plain'),
    'beanfunapp://login?token=plain'
  );
  assert.equal(
    normalizeBeanfunDeeplink('https://example.com/deeplink/?url=https://other.example/x'),
    'https://example.com/deeplink/?url=https://other.example/x'
  );
  assert.equal(
    normalizeBeanfunDeeplink('https://play.games.gamania.com/redirect?url=https://t.example/'),
    'https://play.games.gamania.com/redirect?url=https://t.example/'
  );
  assert.equal(normalizeBeanfunDeeplink('   '), '');
});

test('extractInitLoginPayload parses official InitLogin JSON and feeds converter cleanly', () => {
  const sampleBase64 = 'A'.repeat(80);
  const body = JSON.stringify({
    Result: 0,
    ResultData: {
      QRImage: sampleBase64,
      DeepLink:
        'https://play.games.gamania.com/app/deeplink/?url=beanfunapp%3A%2F%2Flogin%3Ftoken%3Dxyz%2B1',
    },
  });

  const payload = extractInitLoginPayload(body);
  assert.ok(payload);
  assert.equal(payload.deeplink, 'beanfunapp://login?token=xyz+1');
  assert.equal(payload.qrImage, `data:image/png;base64,${sampleBase64}`);

  // End-to-end integration with buildJumpUrl -> https://...
  const jump = buildJumpUrl(payload.deeplink, 'auto');
  assert.ok(jump.jumpUrl.startsWith('https://aassdd90629.github.io/open_deeplink/autoopen_deeplink.html?token='));
  assert.equal(decodeJumpUrl(jump.jumpUrl), 'beanfunapp://login?token=xyz+1');
});

test('extractInitLoginPayload rejects non-zero Result and handles refactored JSON fallback', () => {
  assert.equal(
    extractInitLoginPayload(JSON.stringify({ Result: -1, ResultData: { DeepLink: 'beanfun://x' } })),
    null
  );
  assert.equal(extractInitLoginPayload('<html>not json</html>'), null);

  // Fallback recursive detection when field casing/nesting changes
  const refactored = JSON.stringify({
    data: {
      appDeepLink: 'beanfunapp://v2?k=999',
      qrCodeImage: `data:image/png;base64,${'B'.repeat(80)}`,
    },
  });
  const extracted = extractInitLoginPayload(refactored);
  assert.ok(extracted);
  assert.equal(extracted.deeplink, 'beanfunapp://v2?k=999');
  assert.ok(extracted.qrImage.startsWith('data:image/png;base64,'));
});

test('normalizeQrImageDataUrl handles raw base64 and existing data URLs', () => {
  const b64 = 'iVBORw0KGgo'.padEnd(80, 'A');
  assert.equal(normalizeQrImageDataUrl(b64), `data:image/png;base64,${b64}`);
  assert.equal(
    normalizeQrImageDataUrl(`data:image/png;base64,${b64}`),
    `data:image/png;base64,${b64}`
  );
  assert.equal(normalizeQrImageDataUrl('short'), '');
});

test('extractQrPollStatus maps Beanfun CheckLoginStatus ResultMessage values', () => {
  assert.equal(extractQrPollStatus('{"ResultMessage":"Success"}'), 'approved');
  assert.equal(extractQrPollStatus('{"ResultMessage":"Token Expired"}'), 'expired');
  assert.equal(extractQrPollStatus('{"ResultMessage":"Wait Login"}'), 'pending');
  assert.equal(extractQrPollStatus('{"ResultMessage":"Failed"}'), 'failed');
  assert.equal(extractQrPollStatus('{"ResultMessage":"Other"}'), null);
  assert.equal(extractQrPollStatus('not-json'), null);
});

test('isBeanfunInspectableResponse filters Beanfun/Gamania login endpoints', () => {
  assert.equal(
    isBeanfunInspectableResponse(
      'https://login.games.gamania.com/Login/InitLogin?pSKey=abc',
      'application/json'
    ),
    true
  );
  assert.equal(
    isBeanfunInspectableResponse(
      'https://login.games.gamania.com/QRLogin/CheckLoginStatus',
      'application/json'
    ),
    true
  );
  assert.equal(
    isBeanfunInspectableResponse(
      'https://login.games.gamania.com/Login/FutureEndpoint',
      'application/json; charset=utf-8'
    ),
    true
  );
  assert.equal(
    isBeanfunInspectableResponse('https://cdn.example.com/InitLogin', 'application/json'),
    false
  );
  assert.equal(
    isBeanfunInspectableResponse('https://tw.games.gamania.com/assets/logo.png', 'image/png'),
    false
  );
});

test('buildCleanBrowserUserAgent strips Electron and app identifiers', () => {
  const electronUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) open-deeplink-desktop/1.2.0 Chrome/134.0.6998.205 Electron/35.1.5 Safari/537.36';
  assert.equal(
    buildCleanBrowserUserAgent(electronUa),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.205 Safari/537.36'
  );
});

test('classifyExternalProtocol distinguishes web, known game, unknown custom, and blocked protocols', () => {
  assert.deepEqual(classifyExternalProtocol('https://tw.games.gamania.com/'), {
    isExternal: false,
    autoAllow: false,
    blocked: false,
    protocol: 'https:',
  });
  assert.deepEqual(classifyExternalProtocol('ggm://launch?game=610074'), {
    isExternal: true,
    autoAllow: true,
    blocked: false,
    protocol: 'ggm:',
  });
  assert.deepEqual(classifyExternalProtocol('beanfun://open'), {
    isExternal: true,
    autoAllow: true,
    blocked: false,
    protocol: 'beanfun:',
  });
  assert.deepEqual(classifyExternalProtocol('customgame://start'), {
    isExternal: true,
    autoAllow: false,
    blocked: false,
    protocol: 'customgame:',
  });
  assert.deepEqual(classifyExternalProtocol('ms-msdt:/id'), {
    isExternal: true,
    autoAllow: false,
    blocked: true,
    protocol: 'ms-msdt:',
  });
});

test('isBeanfunPortalLanding matches logged-in TW portal URLs only', () => {
  assert.equal(isBeanfunPortalLanding('https://tw.games.gamania.com/'), true);
  assert.equal(isBeanfunPortalLanding('https://tw.games.gamania.com/tw/index.aspx'), true);
  assert.equal(
    isBeanfunPortalLanding('https://tw.games.gamania.com/beanfun_block/bflogin/return.aspx'),
    true
  );
  assert.equal(
    isBeanfunPortalLanding(
      'https://tw.games.gamania.com/beanfun_block/bflogin/default.aspx?service=999999_T0'
    ),
    false
  );
  assert.equal(isBeanfunPortalLanding('https://login.games.gamania.com/Login/Index'), false);
});

/**
 * Minimal Version 1-L (21x21, mask 0) QR encoder for self-contained unit tests
 * (supports up to 17 ASCII bytes in byte mode).
 */
function encodeVersion1LQrMatrix(text) {
  const bytes = Array.from(Buffer.from(text, 'utf8'));
  assert.ok(bytes.length <= 17, 'Version 1-L byte mode holds up to 17 bytes');

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, 152 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (data.length < 19) {
    data.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // GF(256) with primitive polynomial 0x11d; 7 EC codewords for Version 1-L
  const gfMul = (a, b) => {
    let res = 0;
    for (let i = 0; i < 8; i += 1) {
      if (b & 1) res ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1d;
      b >>= 1;
    }
    return res;
  };
  let gen = [1];
  let alphaPow = 1;
  for (let i = 0; i < 7; i += 1) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], alphaPow);
    }
    gen = next;
    alphaPow = gfMul(alphaPow, 2);
  }
  const ec = new Array(7).fill(0);
  for (const d of data) {
    const factor = d ^ ec[0];
    ec.shift();
    ec.push(0);
    for (let j = 0; j < 7; j += 1) {
      ec[j] ^= gfMul(gen[j + 1], factor);
    }
  }

  const codewords = [...data, ...ec];
  const size = 21;
  const mat = Array.from({ length: size }, () => new Array(size).fill(null));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

  const setModule = (r, c, val, isFunc = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    mat[r][c] = val ? 1 : 0;
    if (isFunc) reserved[r][c] = true;
  };

  // Finder patterns + separators
  const placeFinder = (row, col) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = row + r;
        const cc = col + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setModule(rr, cc, dark, true);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, 14);
  placeFinder(14, 0);

  // Timing patterns & dark module
  for (let i = 8; i <= 12; i += 1) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }
  setModule(13, 8, true, true);

  // Reserve format info bits (EC level L + mask 0 => 0x77c4)
  const fmt = 0x77c4;
  const fmtBit = (idx) => (fmt >> idx) & 1;
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coords2 = [
    [20, 8], [19, 8], [18, 8], [17, 8], [16, 8], [15, 8], [14, 8],
    [8, 13], [8, 14], [8, 15], [8, 16], [8, 17], [8, 18], [8, 19], [8, 20],
  ];
  for (let i = 0; i < 15; i += 1) {
    const bit = fmtBit(14 - i);
    setModule(coords1[i][0], coords1[i][1], bit, true);
    setModule(coords2[i][0], coords2[i][1], bit, true);
  }

  // Place data + EC bits in zigzag order with mask 0 ((r + c) % 2 === 0)
  const stream = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) stream.push((cw >> i) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        const bit = bitIdx < stream.length ? stream[bitIdx] : 0;
        bitIdx += 1;
        const masked = (row + c) % 2 === 0 ? bit ^ 1 : bit;
        mat[row][c] = masked;
      }
    }
    upward = !upward;
  }

  return mat;
}

test('bgraToRgbaOnWhite swaps channels and composites transparent pixels onto white', () => {
  // Pixel 0: opaque red in BGRA (B=0, G=0, R=255, A=255)
  // Pixel 1: fully transparent black (B=0, G=0, R=0, A=0) -> should become solid white
  const bgra = Buffer.from([0, 0, 255, 255, 0, 0, 0, 0]);
  const rgba = bgraToRgbaOnWhite(bgra, 2, 1);
  assert.deepEqual(Array.from(rgba), [255, 0, 0, 255, 255, 255, 255, 255]);
});

test('padRgbaWithWhiteBorder adds white quiet zone around image', () => {
  const src = new Uint8ClampedArray([10, 20, 30, 255]);
  const padded = padRgbaWithWhiteBorder(src, 1, 1, 2);
  assert.equal(padded.width, 5);
  assert.equal(padded.height, 5);
  // Top-left border pixel is white
  assert.deepEqual(Array.from(padded.rgba.subarray(0, 4)), [255, 255, 255, 255]);
  // Center pixel at (2, 2) preserves original RGB
  const centerIdx = (2 * 5 + 2) * 4;
  assert.deepEqual(Array.from(padded.rgba.subarray(centerIdx, centerIdx + 4)), [10, 20, 30, 255]);
});

test('decodeQrFromBgra decodes tightly-cropped transparent QR and converts to https jump URL', () => {
  const expectedDeeplink = 'beanfun://ok?a=1';
  const mat = encodeVersion1LQrMatrix(expectedDeeplink);
  const scale = 6;
  const size = mat.length * scale;
  // Deliberately NO white quiet zone AND transparent background (A=0) to exercise both safeguards
  const bgra = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dark = mat[Math.floor(y / scale)][Math.floor(x / scale)] === 1;
      const idx = (y * size + x) * 4;
      if (dark) {
        bgra[idx] = 0;
        bgra[idx + 1] = 0;
        bgra[idx + 2] = 0;
        bgra[idx + 3] = 255;
      } else {
        bgra[idx] = 0;
        bgra[idx + 1] = 0;
        bgra[idx + 2] = 0;
        bgra[idx + 3] = 0;
      }
    }
  }

  const decoded = decodeQrFromBgra(bgra, size, size);
  assert.ok(decoded, 'should decode tightly-cropped transparent QR');
  assert.equal(decoded.text, expectedDeeplink);
  assert.equal(decoded.deeplink, expectedDeeplink);

  // Feed decoded deeplink straight into converter -> https:// jump URL
  const jump = buildJumpUrl(decoded.deeplink, 'auto');
  assert.ok(
    jump.jumpUrl.startsWith(
      'https://aassdd90629.github.io/open_deeplink/autoopen_deeplink.html?token='
    )
  );
  assert.equal(decodeJumpUrl(jump.jumpUrl), expectedDeeplink);
});

test('decodeQrFromRgba returns null on blank image or invalid dimensions', () => {
  const blank = new Uint8ClampedArray(40 * 40 * 4).fill(255);
  assert.equal(decodeQrFromRgba(blank, 40, 40), null);
  assert.equal(decodeQrFromRgba(blank, 10, 10), null);
});

test('domain suffix matching blocks lookalike hosts like evil-beanfun.com and evil-gamania.com', () => {
  assert.equal(matchesDomainSuffix('beanfun.com', 'beanfun.com'), true);
  assert.equal(matchesDomainSuffix('tw.beanfun.com', 'beanfun.com'), true);
  assert.equal(matchesDomainSuffix('evil-beanfun.com', 'beanfun.com'), false);
  assert.equal(matchesDomainSuffix('evil-gamania.com', 'gamania.com'), false);

  assert.equal(
    isBeanfunInspectableResponse(
      'https://evil-gamania.com/Login/InitLogin',
      'application/json'
    ),
    false
  );
  assert.equal(
    isBeanfunInspectableResponse(
      'http://login.games.gamania.com/Login/InitLogin',
      'application/json'
    ),
    false
  );
  assert.equal(
    isBeanfunCoreOrigin('https://login.games.gamania.com@evil.com/Login/InitLogin'),
    false
  );
  assert.equal(
    isBeanfunCoreOrigin('https://user:pass@login.games.gamania.com/Login/Index'),
    false
  );
});

test('isAllowedBeanfunWindowUrl enforces HTTPS and allowlisted official/auth domains', () => {
  assert.equal(isAllowedBeanfunWindowUrl('about:blank'), true);
  assert.equal(isAllowedBeanfunWindowUrl('https://login.games.gamania.com/Login/Index'), true);
  assert.equal(isAllowedBeanfunWindowUrl('https://tw.games.gamania.com/'), true);
  assert.equal(isAllowedBeanfunWindowUrl('https://www.google.com/recaptcha/api2/anchor'), true);

  assert.equal(isAllowedBeanfunWindowUrl('http://tw.games.gamania.com/'), false);
  assert.equal(isAllowedBeanfunWindowUrl('https://evil-gamania.com/login'), false);
  assert.equal(isAllowedBeanfunWindowUrl('https://phishing.example.com/'), false);
  assert.equal(isAllowedBeanfunWindowUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedBeanfunWindowUrl('file:///C:/Windows/win.ini'), false);
});

test('redactUriForLog strips query/fragment and masks custom protocol tokens', () => {
  assert.equal(
    redactUriForLog('https://login.games.gamania.com/Login/Index?pSKey=SECRET123'),
    'https://login.games.gamania.com/Login/Index?[REDACTED]'
  );
  assert.equal(
    redactUriForLog('https://tw.games.gamania.com/index.aspx#mltoken=SECRET'),
    'https://tw.games.gamania.com/index.aspx?[REDACTED]'
  );
  assert.equal(
    redactUriForLog('https://tw.games.gamania.com/index.aspx'),
    'https://tw.games.gamania.com/index.aspx'
  );
  const redactedCustom = redactUriForLog('ngm://launch/-passarg:sessSECRET123456');
  assert.ok(redactedCustom.startsWith('ngm://[REDACTED]'));
  assert.equal(redactedCustom.includes('SECRET123456'), false);
});

test('decodeQrFromBgra rejects QR codes carrying dangerous javascript: payloads', () => {
  const mat = encodeVersion1LQrMatrix('javascript:x=1');
  const scale = 6;
  const size = mat.length * scale;
  const bgra = Buffer.alloc(size * size * 4, 255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (mat[Math.floor(y / scale)][Math.floor(x / scale)] === 1) {
        const idx = (y * size + x) * 4;
        bgra[idx] = 0;
        bgra[idx + 1] = 0;
        bgra[idx + 2] = 0;
        bgra[idx + 3] = 255;
      }
    }
  }
  assert.equal(decodeQrFromBgra(bgra, size, size), null);
});
