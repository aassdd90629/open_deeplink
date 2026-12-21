'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  RELEASES_PAGE_URL,
  parseSemver,
  compareSemver,
  isValidGithubReleaseUrl,
  extractReleaseSummary,
  parseLatestRelease,
  checkForUpdates,
} = require('./updater');

test('parseSemver handles standard, short, and timestamped release tags', () => {
  assert.deepEqual(parseSemver('v1.5.0.2612210730'), {
    major: 1,
    minor: 5,
    patch: 0,
    canonical: '1.5.0',
    display: '1.5',
  });
  assert.deepEqual(parseSemver('v1.4.2'), {
    major: 1,
    minor: 4,
    patch: 2,
    canonical: '1.4.2',
    display: '1.4.2',
  });
  assert.deepEqual(parseSemver('v2.0'), {
    major: 2,
    minor: 0,
    patch: 0,
    canonical: '2.0.0',
    display: '2.0',
  });
  assert.equal(parseSemver('invalid-tag'), null);
  assert.equal(parseSemver(''), null);
});

test('compareSemver orders major, minor, and patch versions accurately', () => {
  assert.equal(compareSemver('v1.5.0.2612210730', '1.4.0'), 1);
  assert.equal(compareSemver('1.4.1', '1.4.0'), 1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('v1.4.0.2612210730', '1.4.0'), 0);
  assert.equal(compareSemver('1.3.9', '1.4.0'), -1);
});

test('isValidGithubReleaseUrl only allows HTTPS URLs on official GitHub release hosts', () => {
  assert.equal(
    isValidGithubReleaseUrl(
      'https://github.com/aassdd90629/open_deeplink/releases/tag/v1.5.0.2612210730'
    ),
    true
  );
  assert.equal(
    isValidGithubReleaseUrl(
      'https://github.com/aassdd90629/open_deeplink/releases/download/v1.5.0/Open-Deeplink-Portable-1.5.exe'
    ),
    true
  );
  assert.equal(
    isValidGithubReleaseUrl('https://objects.githubusercontent.com/github-production-release-asset/123'),
    true
  );

  // Reject spoofed/other repos/non-HTTPS/credentials
  assert.equal(
    isValidGithubReleaseUrl('https://github.com/attacker/open_deeplink/releases/latest'),
    false
  );
  assert.equal(
    isValidGithubReleaseUrl('http://github.com/aassdd90629/open_deeplink/releases/latest'),
    false
  );
  assert.equal(
    isValidGithubReleaseUrl('https://evil.example.com/Open-Deeplink-Portable-1.5.exe'),
    false
  );
  assert.equal(
    isValidGithubReleaseUrl('https://user:pass@github.com/aassdd90629/open_deeplink/releases'),
    false
  );
});

test('extractReleaseSummary cleans commit bullets from release notes', () => {
  const body = `
### What's New
- [a6bd583](https://github.com/aassdd90629/open_deeplink/commit/a6bd583) 新增 Beanfun 官網 QR 自動擷取 - Alice (2026-12-21)
- [8e243c6](https://github.com/aassdd90629/open_deeplink/commit/8e243c6) 強化資安防護 - Alice (2026-12-21)
- [0374ec6](https://github.com/aassdd90629/open_deeplink/commit/0374ec6) 第三筆不應出現 - Alice (2026-12-21)
`;
  assert.equal(extractReleaseSummary(body), '新增 Beanfun 官網 QR 自動擷取；強化資安防護');
});

test('parseLatestRelease detects newer release, selects portable exe, and validates URLs', () => {
  const json = {
    tag_name: 'v1.5.0.2612210730',
    name: 'v1.5.0',
    draft: false,
    prerelease: false,
    html_url: 'https://github.com/aassdd90629/open_deeplink/releases/tag/v1.5.0.2612210730',
    published_at: '2026-12-21T07:30:00Z',
    body: '- [abc1234](https://github.com/aassdd90629/open_deeplink/commit/abc1234) 修正官網擷取 - User (2026-12-21)',
    assets: [
      {
        name: 'SHA256SUMS.txt',
        browser_download_url:
          'https://github.com/aassdd90629/open_deeplink/releases/download/v1.5.0.2612210730/SHA256SUMS.txt',
      },
      {
        name: 'Open-Deeplink-Portable-1.5.exe',
        browser_download_url:
          'https://github.com/aassdd90629/open_deeplink/releases/download/v1.5.0.2612210730/Open-Deeplink-Portable-1.5.exe',
      },
    ],
  };

  const result = parseLatestRelease(json, '1.4.0');
  assert.equal(result.hasUpdate, true);
  assert.equal(result.latestVersion, '1.5.0');
  assert.equal(result.latestDisplay, '1.5');
  assert.equal(result.assetName, 'Open-Deeplink-Portable-1.5.exe');
  assert.equal(
    result.downloadUrl,
    'https://github.com/aassdd90629/open_deeplink/releases/download/v1.5.0.2612210730/Open-Deeplink-Portable-1.5.exe'
  );
  assert.equal(result.summary, '修正官網擷取');

  // Spoofed URLs fall back cleanly
  const spoofed = parseLatestRelease(
    {
      ...json,
      html_url: 'https://evil.example.com/phish',
      assets: [
        {
          name: 'Open-Deeplink-Portable-1.5.exe',
          browser_download_url: 'https://evil.example.com/malware.exe',
        },
      ],
    },
    '1.4.0'
  );
  assert.equal(spoofed.releaseUrl, RELEASES_PAGE_URL);
  assert.equal(spoofed.downloadUrl, '');
});

test('checkForUpdates handles update available, up-to-date, 404, 403, and network errors', async () => {
  const mockJsonResp = (status, bodyObj) => async () => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Map([['content-length', String(JSON.stringify(bodyObj).length)]]),
    text: async () => JSON.stringify(bodyObj),
  });

  // 1. Update available
  const r1 = await checkForUpdates(
    '1.4.0',
    mockJsonResp(200, {
      tag_name: 'v1.6.0.2612220100',
      name: 'v1.6.0',
      html_url: 'https://github.com/aassdd90629/open_deeplink/releases/tag/v1.6.0.2612220100',
      assets: [],
      body: '',
    })
  );
  assert.equal(r1.ok, true);
  assert.equal(r1.hasUpdate, true);
  assert.equal(r1.latestDisplay, '1.6');

  // 2. Already up to date
  const r2 = await checkForUpdates(
    '1.4.0',
    mockJsonResp(200, {
      tag_name: 'v1.4.0.2612210730',
      name: 'v1.4.0',
      html_url: 'https://github.com/aassdd90629/open_deeplink/releases/tag/v1.4.0.2612210730',
      assets: [],
    })
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.hasUpdate, false);

  // 3. 404 (no formal releases yet)
  const r3 = await checkForUpdates('1.4.0', mockJsonResp(404, { message: 'Not Found' }));
  assert.equal(r3.ok, true);
  assert.equal(r3.hasUpdate, false);

  // 4. 403 rate limited
  const r4 = await checkForUpdates('1.4.0', mockJsonResp(403, { message: 'rate limit' }));
  assert.equal(r4.ok, false);
  assert.match(r4.error, /上限/);

  // 5. Network failure
  const r5 = await checkForUpdates('1.4.0', async () => {
    throw new Error('offline');
  });
  assert.equal(r5.ok, false);
  assert.equal(r5.error, 'offline');
});
