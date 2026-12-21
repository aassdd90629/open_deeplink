'use strict';

const GITHUB_OWNER = 'aassdd90629';
const GITHUB_REPO = 'open_deeplink';
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MiB

const ALLOWED_ASSET_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

/**
 * Parse versions such as `1.4.0`, `v1.4`, `v1.5.0.2612210730`, or `1.4.2-beta.1`.
 */
function parseSemver(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = raw.trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/i);
  if (!match) {
    return null;
  }
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  const canonical = `${major}.${minor}.${patch}`;
  const display = patch === 0 ? `${major}.${minor}` : canonical;
  return { major, minor, patch, canonical, display };
}

/**
 * Compare two semver strings or parsed semver objects.
 * Returns 1 if a > b, -1 if a < b, 0 if equal (or unparseable).
 */
function compareSemver(a, b) {
  const pa = typeof a === 'string' ? parseSemver(a) : a;
  const pb = typeof b === 'string' ? parseSemver(b) : b;
  if (!pa || !pb) {
    return 0;
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

/**
 * Verify a release/download URL strictly points to HTTPS on GitHub's official
 * release hosts (and our repo path when on github.com).
 */
function isValidGithubReleaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_ASSET_HOSTS.has(host)) {
    return false;
  }
  if (host === 'github.com') {
    const expectedPrefix = `/${GITHUB_OWNER}/${GITHUB_REPO}/`.toLowerCase();
    return parsed.pathname.toLowerCase().startsWith(expectedPrefix);
  }
  return true;
}

/**
 * Extract a short plain-text summary from Markdown release notes.
 */
function extractReleaseSummary(body) {
  if (typeof body !== 'string' || !body.trim()) {
    return '';
  }
  const lines = body.split(/\r?\n/);
  const bullets = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('- ') && !line.startsWith('* ')) {
      continue;
    }
    // Strip markdown links like `[abc1234](https://...) ` and commit author suffix
    const cleaned = line
      .replace(/^[-*]\s+/, '')
      .replace(/^\[[^\]]+\]\([^)]+\)\s*/, '')
      .replace(/\s+-\s+[^()]+?\(\d{4}-\d{2}-\d{2}\)\s*$/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_]/g, '')
      .trim();
    if (cleaned) {
      bullets.push(cleaned);
    }
    if (bullets.length >= 2) {
      break;
    }
  }
  if (bullets.length > 0) {
    const joined = bullets.join('；');
    return joined.length > 110 ? `${joined.slice(0, 107)}...` : joined;
  }
  return '';
}

/**
 * Parse a GitHub `/releases/latest` JSON object against `currentVersion`.
 */
function parseLatestRelease(releaseJson, currentVersion) {
  if (!releaseJson || typeof releaseJson !== 'object') {
    throw new Error('無效的 GitHub Release 回應格式');
  }
  if (releaseJson.draft || releaseJson.prerelease) {
    const cur = parseSemver(currentVersion) || { canonical: String(currentVersion || '0.0.0'), display: String(currentVersion || '0.0') };
    return {
      currentVersion: cur.canonical,
      currentDisplay: cur.display,
      latestVersion: cur.canonical,
      latestDisplay: cur.display,
      tagName: '',
      releaseName: '',
      hasUpdate: false,
      releaseUrl: RELEASES_PAGE_URL,
      downloadUrl: '',
      assetName: '',
      publishedAt: '',
      summary: '',
    };
  }

  const current = parseSemver(currentVersion);
  if (!current) {
    throw new Error(`無法解析目前程式版本：${currentVersion}`);
  }

  const tagName = typeof releaseJson.tag_name === 'string' ? releaseJson.tag_name.trim() : '';
  const releaseName = typeof releaseJson.name === 'string' ? releaseJson.name.trim() : '';
  const latest = parseSemver(tagName) || parseSemver(releaseName);
  if (!latest) {
    throw new Error(`無法解析最新 Release 版本：${tagName || releaseName}`);
  }

  const hasUpdate = compareSemver(latest, current) > 0;
  const releaseUrl = isValidGithubReleaseUrl(releaseJson.html_url)
    ? releaseJson.html_url.trim()
    : RELEASES_PAGE_URL;

  let downloadUrl = '';
  let assetName = '';
  const assets = Array.isArray(releaseJson.assets) ? releaseJson.assets : [];
  const exeAsset =
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /^Open-Deeplink-Portable-.*\.exe$/i.test(a.name) &&
        isValidGithubReleaseUrl(a?.browser_download_url)
    ) ||
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        /\.exe$/i.test(a.name) &&
        isValidGithubReleaseUrl(a?.browser_download_url)
    );

  if (exeAsset) {
    downloadUrl = exeAsset.browser_download_url.trim();
    assetName = exeAsset.name.trim();
  }

  return {
    currentVersion: current.canonical,
    currentDisplay: current.display,
    latestVersion: latest.canonical,
    latestDisplay: latest.display,
    tagName,
    releaseName: releaseName || `v${latest.display}`,
    hasUpdate,
    releaseUrl,
    downloadUrl,
    assetName,
    publishedAt: typeof releaseJson.published_at === 'string' ? releaseJson.published_at : '',
    summary: extractReleaseSummary(releaseJson.body),
  };
}

/**
 * Query GitHub's public `/releases/latest` endpoint and compare with `currentVersion`.
 */
async function checkForUpdates(currentVersion, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, error: '執行環境不支援網路查詢' };
  }

  const current = parseSemver(currentVersion);
  const uaVersion = current ? current.canonical : '0.0.0';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const resp = await fetchImpl(LATEST_RELEASE_API_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': `open-deeplink-desktop/${uaVersion}`,
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (resp.status === 404) {
      return {
        ok: true,
        noReleasesYet: true,
        currentVersion: current ? current.canonical : String(currentVersion || ''),
        currentDisplay: current ? current.display : String(currentVersion || ''),
        latestVersion: current ? current.canonical : '',
        latestDisplay: current ? current.display : '',
        tagName: '',
        releaseName: '',
        hasUpdate: false,
        releaseUrl: RELEASES_PAGE_URL,
        downloadUrl: '',
        assetName: '',
        publishedAt: '',
        summary: '',
      };
    }

    if (resp.status === 403 || resp.status === 429) {
      return { ok: false, error: 'GitHub API 查詢次數暫時達上限，請稍後再試' };
    }

    if (!resp.ok) {
      return { ok: false, error: `檢查更新失敗（HTTP ${resp.status}）` };
    }

    const contentLength = Number(resp.headers?.get?.('content-length') || 0);
    if (contentLength > MAX_RESPONSE_BYTES) {
      return { ok: false, error: '更新資訊回應超過大小限制' };
    }

    const text = await resp.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
      return { ok: false, error: '更新資訊回應超過大小限制' };
    }

    const json = JSON.parse(text);
    const parsed = parseLatestRelease(json, currentVersion);
    return { ok: true, ...parsed };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, error: '檢查更新逾時，請確認網路連線' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : '無法連線至 GitHub 檢查更新',
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  GITHUB_OWNER,
  GITHUB_REPO,
  LATEST_RELEASE_API_URL,
  RELEASES_PAGE_URL,
  parseSemver,
  compareSemver,
  isValidGithubReleaseUrl,
  extractReleaseSummary,
  parseLatestRelease,
  checkForUpdates,
};
