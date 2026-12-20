import { loadTargets, resolveTarget, TargetError } from '../supabase-targets.mjs';
import { BLOCKED_PROJECT_REFS, DEVELOPMENT_PROJECT_REF } from './constants.mjs';
import { BackupError } from './errors.mjs';

/**
 * Backup commands require an explicit development target and refuse production
 * even if a later caller asks for it. The Singapore project ref is blocked
 * whether or not targets.local.json names it.
 */
export function resolveBackupTarget(target, targets = loadTargets()) {
  if (!target) {
    throw new BackupError('Choose a target explicitly: --target development.');
  }
  if (target !== 'development') {
    throw new BackupError(
      `Refusing backup target "${target}". Phase 4B backups run only against development.`,
    );
  }

  let ref;
  try {
    ref = resolveTarget(targets, 'development');
  } catch (error) {
    throw new BackupError(error instanceof TargetError ? error.message : String(error));
  }

  if (BLOCKED_PROJECT_REFS.includes(ref) || ref !== DEVELOPMENT_PROJECT_REF) {
    throw new BackupError(
      'Refusing to back up this project. Development backups are locked to the Tokyo development ref.',
    );
  }
  if (targets.production && targets.production === ref) {
    throw new BackupError('Development and production resolve to the same project. Refusing.');
  }
  if (targets.production && !BLOCKED_PROJECT_REFS.includes(targets.production)) {
    throw new BackupError(
      'Configured production ref is not the blocked Singapore project. Refusing until the target map is corrected.',
    );
  }
  return ref;
}

export function assertNotBlockedRef(ref) {
  if (!ref || BLOCKED_PROJECT_REFS.includes(ref) || ref !== DEVELOPMENT_PROJECT_REF) {
    throw new BackupError('Refusing a command that is not locked to the development project.');
  }
}
