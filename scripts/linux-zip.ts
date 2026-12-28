import { MakerZIP } from '@electron-forge/maker-zip';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';

// Forge's default ZIP maker shells out to zip on Linux. Stream the same
// directory layout and Unix file modes without requiring a system package.
export class LinuxZip extends MakerZIP {
  override requiredExternalBinaries: string[] = [];

  override async make(options: Parameters<MakerZIP['make']>[0]) {
    const { dir, makeDir, packageJSON, targetArch } = options;
    const filename = path.basename(dir) + '-' + packageJSON.version + '.zip';
    const target = path.resolve(makeDir, 'zip', 'linux', targetArch, filename);
    await this.ensureFile(target);
    const archive = new ZipFile();
    const output = fs.createWriteStream(target);
    archive.on('error', (err) => output.destroy(err));
    const done = pipeline(archive.outputStream, output);
    try {
      archive.addFile(path.resolve('scripts/install-linux.sh'), path.basename(dir) + '/install.sh', { mode: 0o100755 });
      for (const relative of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        const file = path.join(dir, relative);
        const entry = path.relative(path.dirname(dir), file).split(path.sep).join('/');
        const stat = fs.lstatSync(file);
        const metadata = { mtime: stat.mtime, mode: stat.mode };
        if (stat.isSymbolicLink()) archive.addBuffer(Buffer.from(fs.readlinkSync(file)), entry, metadata);
        else if (stat.isDirectory()) archive.addEmptyDirectory(entry, metadata);
        else archive.addFile(file, entry, metadata);
      }
      archive.end();
    } catch (error) {
      output.destroy(error as Error);
    }
    await done;
    return [target];
  }
}
