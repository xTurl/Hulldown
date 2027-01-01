import type { ResolvedForgeConfig } from '@electron-forge/shared-types';
import { createPackage } from '@electron/asar';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import config, { windowsSigning } from '../../forge.config';

it('selects only a certificate in the Windows store and rejects malformed signing configuration', () => {
  expect(windowsSigning(undefined)).toEqual({});
  expect(windowsSigning('')).toEqual({});
  const certificate = 'ab'.repeat(20);
  expect(windowsSigning(certificate).signWithParams).toContain('/sha1 ' + certificate + ' /fd SHA256');
  expect(() => windowsSigning(certificate + ' /f unwanted')).toThrow('Invalid Windows signing');
});

it.each(['linux', 'win32'] as const)('packages the %s x64 SQLite binary independently of the build host', async platform => {
  const output = mkdtempSync(join(tmpdir(), 'hulldown package '));
  try {
    await config.hooks!.postPackage!(config as ResolvedForgeConfig, { platform, arch: 'x64', outputPaths: [output] });
    const dir = join(output, 'resources', 'node_modules', 'better-sqlite3');
    const binding = join('build', 'Release', 'better_sqlite3.node');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
    expect(files).toContain(join('lib', 'index.js'));
    expect(files.filter(file => file.endsWith('.node'))).toEqual([binding]);
    const expected = readFileSync(join('node_modules', 'better-sqlite3', 'prebuilds', `${platform}-x64.node`));
    expect(readFileSync(join(dir, binding)).equals(expected)).toBe(true);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

const load = createRequire(import.meta.url);

it('cleans up Squirrel staging directories both asynchronously and on exit', async () => {
  const fromInstaller = createRequire(load.resolve('electron-winstaller'));
  const { createTempDir } = fromInstaller('./temp-utils');
  const temp = fromInstaller('temp');
  for (const cleanup of [temp.cleanup, temp.cleanupSync]) {
    const dir = await createTempDir('hulldown staging ');
    writeFileSync(join(dir, 'package.nuspec'), 'test');
    await cleanup();
    expect(() => readdirSync(dir)).toThrow(/ENOENT/);
  }
});

it.runIf(process.platform === 'linux' || process.platform === 'darwin')(
  'reads metadata from an app archive and moves only Debian packages', async () => {
    const fromInstaller = createRequire(load.resolve('electron-installer-debian'));
    const { Installer } = load('electron-installer-debian');
    const root = mkdtempSync(join(tmpdir(), 'hulldown deb '));
    try {
      const app = join(root, 'app');
      const resources = join(root, 'Test.app', 'Contents', 'Resources');
      mkdirSync(app);
      mkdirSync(resources, { recursive: true });
      writeFileSync(join(app, 'package.json'), '{"name":"test"}');
      await createPackage(app, join(resources, 'app.asar'));
      const { readMetadata } = fromInstaller('electron-installer-common');
      expect(await readMetadata({ src: root, logger: () => {} })).toEqual({ name: 'test' });

      const installer = new Installer({});
      installer.stagingDir = app;
      installer.options = { dest: app, rename: join };
      writeFileSync(join(root, 'test.deb'), 'package');
      writeFileSync(join(root, 'test.zip'), 'archive');
      await installer.movePackage();
      expect(installer.options.packagePaths).toEqual([join(app, 'test.deb')]);
      expect(readFileSync(join(root, 'test.zip'), 'utf8')).toBe('archive');
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  },
);
