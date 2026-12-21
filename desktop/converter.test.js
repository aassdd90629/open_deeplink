'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_BASE_URL,
  isSafeDeeplinkUrl,
  normalizeBaseUrl,
  cleanDeeplink,
  isAlreadyJumpUrl,
  buildJumpUrl,
  decodeJumpUrl,
} = require('./converter');
const { computeNextVersion, formatDisplayVersion } = require('./build');

test('normalizeBaseUrl trims slashes and falls back to default', () => {
  assert.equal(normalizeBaseUrl(''), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl('   '), DEFAULT_BASE_URL);
  assert.equal(
    normalizeBaseUrl('https://example.com/open_deeplink///'),
    'https://example.com/open_deeplink'
  );
  assert.throws(() => normalizeBaseUrl('not-a-url'));
  assert.throws(() => normalizeBaseUrl('ftp://example.com'));
});

test('cleanDeeplink strips all whitespace', () => {
  assert.equal(cleanDeeplink('  myapp://open?a=1 \n\t &b=2  '), 'myapp://open?a=1&b=2');
});

test('buildJumpUrl generates compatible auto and manual URLs', () => {
  const deeplink = 'myapp://join?room=123&token=abc+def/ghi=';
  const autoResult = buildJumpUrl(deeplink, 'auto');
  assert.ok(autoResult.jumpUrl.startsWith(`${DEFAULT_BASE_URL}/autoopen_deeplink.html?token=`));
  assert.equal(decodeJumpUrl(autoResult.jumpUrl), deeplink);

  // Verify browser atob(new URLSearchParams(search).get('token')) round-trip compatibility
  const parsed = new URL(autoResult.jumpUrl);
  const tokenFromSearchParams = parsed.searchParams.get('token');
  assert.equal(atob(tokenFromSearchParams), deeplink);

  const manualResult = buildJumpUrl(deeplink, 'manual', 'https://custom.domain/dl/');
  assert.ok(manualResult.jumpUrl.startsWith('https://custom.domain/dl/btnopen_deeplink.html?token='));
  assert.equal(decodeJumpUrl(manualResult.jumpUrl), deeplink);
});

test('isAlreadyJumpUrl detects converted jump URLs', () => {
  const result = buildJumpUrl('myapp://home', 'auto');
  assert.equal(isAlreadyJumpUrl(result.jumpUrl), true);
  assert.equal(isAlreadyJumpUrl('myapp://home'), false);
  assert.equal(isAlreadyJumpUrl('https://google.com'), false);
});

test('buildJumpUrl throws on empty input or invalid mode', () => {
  assert.throws(() => buildJumpUrl('   ', 'auto'));
  assert.throws(() => buildJumpUrl('myapp://test', 'unknown'));
});

test('isSafeDeeplinkUrl and buildJumpUrl block XSS and local-file schemes', () => {
  assert.equal(isSafeDeeplinkUrl('beanfunapp://login?token=123'), true);
  assert.equal(isSafeDeeplinkUrl('https://tw.games.gamania.com/'), true);

  for (const unsafe of [
    'javascript:alert(1)',
    'JavaScript:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///C:/Windows/System32/cmd.exe',
    'ms-msdt:/id',
    'not-a-scheme-at-all',
  ]) {
    assert.equal(isSafeDeeplinkUrl(unsafe), false, `expected blocked: ${unsafe}`);
    assert.throws(() => buildJumpUrl(unsafe, 'auto'), `buildJumpUrl should reject: ${unsafe}`);
  }
});

test('computeNextVersion increments minor version cleanly (1.0 -> 1.1 -> 1.2)', () => {
  const v11 = computeNextVersion('1.0.0');
  assert.deepEqual(v11, { semver: '1.1.0', display: '1.1' });

  const v12 = computeNextVersion(v11.semver);
  assert.deepEqual(v12, { semver: '1.2.0', display: '1.2' });

  assert.equal(formatDisplayVersion('1.0.0'), '1.0');
  assert.equal(formatDisplayVersion('1.2.0'), '1.2');
});
