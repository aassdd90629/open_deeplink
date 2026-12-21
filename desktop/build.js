'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const PKG_PATH = path.join(ROOT_DIR, 'package.json');
const LOCK_PATH = path.join(ROOT_DIR, 'package-lock.json');

function computeNextVersion(currentVersion) {
  const match = String(currentVersion || '1.0.0').trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) {
    throw new Error(`無法解析目前版本號：${currentVersion}`);
  }
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10) + 1;
  return {
    semver: `${major}.${minor}.0`,
    display: `${major}.${minor}`,
  };
}

function formatDisplayVersion(version) {
  const match = String(version || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return String(version || '');
  return match[3] === '0' ? `${match[1]}.${match[2]}` : `${match[1]}.${match[2]}.${match[3]}`;
}

function runBuild() {
  const originalPkgRaw = fs.readFileSync(PKG_PATH, 'utf8');
  const originalLockRaw = fs.existsSync(LOCK_PATH) ? fs.readFileSync(LOCK_PATH, 'utf8') : null;

  const pkg = JSON.parse(originalPkgRaw);
  const prevDisplay = formatDisplayVersion(pkg.version);
  const next = computeNextVersion(pkg.version);
  const artifactName = `Open-Deeplink-Portable-${next.display}.exe`;

  pkg.version = next.semver;
  if (pkg.build && pkg.build.portable) {
    pkg.build.portable.artifactName = artifactName;
  }

  fs.writeFileSync(PKG_PATH, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  if (originalLockRaw) {
    try {
      const lock = JSON.parse(originalLockRaw);
      lock.version = next.semver;
      if (lock.packages && lock.packages['']) {
        lock.packages[''].version = next.semver;
      }
      fs.writeFileSync(LOCK_PATH, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    } catch {
      // Ignore lockfile sync issues if malformed
    }
  }

  console.log(`\n[Build] 版本號已自動遞增：${prevDisplay} -> ${next.display} (${next.semver})`);
  console.log(`[Build] 目標檔案：dist/${artifactName}\n`);

  const builderBin = path.join(
    ROOT_DIR,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'
  );

  const result = spawnSync(
    builderBin,
    ['--win', 'portable', `-c.portable.artifactName=${artifactName}`],
    {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    }
  );

  if (result.status !== 0) {
    // Roll back version bump so failed builds do not skip version numbers
    fs.writeFileSync(PKG_PATH, originalPkgRaw, 'utf8');
    if (originalLockRaw !== null) {
      fs.writeFileSync(LOCK_PATH, originalLockRaw, 'utf8');
    }
    console.error(`\n[Build] 打包失敗，已自動還原版本號為 ${prevDisplay}。`);
    process.exit(result.status ?? 1);
  }

  console.log(`\n[Build] 打包完成：dist/${artifactName}`);
}

if (require.main === module) {
  runBuild();
}

module.exports = {
  computeNextVersion,
  formatDisplayVersion,
};
