import type { ForgeConfig } from '@electron-forge/shared-types';
import fs from 'fs';
import path from 'path';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { LinuxZip } from './scripts/linux-zip';
import { MakerZIP } from '@electron-forge/maker-zip';
// import { MakerDeb } from '@electron-forge/maker-deb';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

// Squirrel signs the packaged executables and the setup program. Keep the
// private key in the Windows certificate store, out of the command line.
export function windowsSigning(thumbprint: string | undefined) {
  if (!thumbprint) return {};
  if (!/^[a-f0-9]{40}$/i.test(thumbprint)) throw new Error('Invalid Windows signing certificate thumbprint.');
  return {
    signWithParams: `/sha1 ${thumbprint} /fd SHA256 /tr http://timestamp.digicert.com /td SHA256`,
  };
}

const config: ForgeConfig = {
  packagerConfig: {
    asar: {
      unpack: '**/*.node',
    },
    icon: path.resolve(__dirname, 'assets/icon'),
    extraResource: [
      'LICENSE',
      'assets/replay-reader-NOTICES.txt',
      'src/renderer/assets/fonts/OFL.txt',
      'assets/icon.png',
      'assets/icon.ico',
    ],
  },
  // better-sqlite3 13 ships Node-API binaries for each supported target.
  rebuildConfig: { onlyModules: [] },
  hooks: {
    postPackage: async (_config, { platform, arch, outputPaths }) => {
      const sqlite = path.resolve(__dirname, 'node_modules/better-sqlite3');
      const binding = path.join(sqlite, 'prebuilds', `${platform}-${arch}.node`);
      for (const outputPath of outputPaths) {
        const resources = platform === 'darwin'
          ? path.join(outputPath, 'hulldown.app', 'Contents', 'Resources')
          : path.join(outputPath, 'resources');
        // Keep the installed path used by the desktop and the Linux installer.
        const dest = path.join(resources, 'node_modules/better-sqlite3');
        const release = path.join(dest, 'build/Release');
        fs.mkdirSync(release, { recursive: true });
        for (const entry of ['package.json', 'LICENSE', 'lib']) {
          fs.cpSync(path.join(sqlite, entry), path.join(dest, entry), { recursive: true });
        }
        fs.copyFileSync(binding, path.join(release, 'better_sqlite3.node'));
        // Copy app icon so the BrowserWindow icon path always finds it
        const iconSrc = path.join(__dirname, 'assets/icon.png');
        const iconDest = path.join(outputPath, 'hulldown.png');
        if (fs.existsSync(iconSrc) && !fs.existsSync(iconDest)) {
          fs.copyFileSync(iconSrc, iconDest);
        }
      }
    },
  },
  makers: [
    new MakerSquirrel({
      setupIcon: path.resolve(__dirname, 'assets/icon.ico'),
      ...windowsSigning(process.env.WINDOWS_SIGNING_THUMBPRINT),
    }),
    new MakerZIP({}, ['darwin']),
    new LinuxZip({}, ['linux']),
    // .deb needs `dpkg` + `fakeroot` (Debian/Ubuntu builders). Use `npm run make:deb`.
    // new MakerDeb({ options: { icon: path.resolve(__dirname, 'assets/icon.png') } }),
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: 'src/main/index.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/preload/index.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
