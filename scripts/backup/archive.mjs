import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { BackupError } from './errors.mjs';
import { restrictPlaintextTree } from './cleanup.mjs';

export function createTar(sourceDir, tarFile) {
  const result = spawnSync('tar', ['-cf', tarFile, '-C', sourceDir, '.'], {
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0 || !existsSync(tarFile)) {
    throw new BackupError('Could not create the backup archive.');
  }
  chmodSync(tarFile, 0o600);
}

export function extractTar(tarFile, destDir) {
  const result = spawnSync('tar', ['-xf', tarFile, '-C', destDir], {
    encoding: 'utf8',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new BackupError('Could not extract the backup archive.');
  }
  restrictPlaintextTree(destDir);
}
