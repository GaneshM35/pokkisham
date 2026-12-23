#!/usr/bin/env node
/**
 * Explicit Supabase targets for every command that touches a hosted database.
 *
 * Project references live in the gitignored backend/supabase/targets.local.json
 * (see targets.example.json). Commands pass `--remote=<ref>` to the CLI, so the
 * project the CLI happens to be linked to never decides where changes go.
 *
 *   node scripts/supabase-targets.mjs status --target development
 *   node scripts/supabase-targets.mjs push   --target development [--dry-run]
 *   node scripts/supabase-targets.mjs functions --target development
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TARGET_NAMES = ['development', 'production'];
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TARGETS_FILE = 'backend/supabase/targets.local.json';
export const EDGE_FUNCTIONS = ['document-url', 'document-upload'];
const LINKED_REF_FILE = 'backend/supabase/.temp/project-ref';
const PROJECT_REF = /^[a-z0-9]{20}$/;

export class TargetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TargetError';
  }
}

/** Parses targets.local.json. Development and production must never share a project. */
export function parseTargets(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TargetError(`${TARGETS_FILE} is not valid JSON.`);
  }
  const targets = {};
  for (const name of TARGET_NAMES) {
    const ref = raw?.[name]?.projectRef?.trim?.() ?? '';
    if (!ref) continue;
    if (!PROJECT_REF.test(ref)) {
      throw new TargetError(`${TARGETS_FILE}: "${name}.projectRef" is not a Supabase project ref.`);
    }
    targets[name] = ref;
  }
  if (targets.development && targets.development === targets.production) {
    throw new TargetError(
      `${TARGETS_FILE}: development and production point at the same project. They must be separate.`,
    );
  }
  return targets;
}

export function loadTargets(root = repoRoot) {
  const file = path.join(root, TARGETS_FILE);
  if (!existsSync(file)) {
    throw new TargetError(
      `${TARGETS_FILE} is missing. Copy backend/supabase/targets.example.json and fill in the project refs.`,
    );
  }
  return parseTargets(readFileSync(file, 'utf8'));
}

export function resolveTarget(targets, name) {
  if (!name) {
    throw new TargetError(`Choose a target explicitly: --target ${TARGET_NAMES.join('|')}.`);
  }
  if (!TARGET_NAMES.includes(name)) {
    throw new TargetError(`Unknown target "${name}". Use one of: ${TARGET_NAMES.join(', ')}.`);
  }
  const ref = targets[name];
  if (!ref) throw new TargetError(`No project ref configured for "${name}" in ${TARGETS_FILE}.`);
  return ref;
}

/** Project ref from a hosted URL such as https://<ref>.supabase.co, otherwise null. */
export function refFromSupabaseUrl(url) {
  try {
    const host = new URL(url).hostname;
    const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(host);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function shortRef(ref) {
  return `${ref.slice(0, 4)}…${ref.slice(-3)}`;
}

/**
 * Milestone 3 deploys only to development. Production does not exist yet, and
 * this project must never receive a migration or an Edge Function by accident.
 */
export function assertDevelopmentDeploy(target) {
  if (target !== 'development') {
    throw new TargetError(
      `Refusing to deploy to "${target ?? ''}". Migrations and Edge Functions go to development only.`,
    );
  }
}

/**
 * Hosted end-to-end tests create and delete users, so they run only against
 * development, and only when the app URL they sign in to is that same project.
 */
export function hostedTestTarget(targets, appUrl) {
  const ref = resolveTarget(targets, 'development');
  const appRef = refFromSupabaseUrl(appUrl);
  if (appRef !== ref) {
    const where = appRef === targets.production ? 'the production project' : 'a different project';
    throw new TargetError(
      `Hosted tests refused: apps/web/.env.local points at ${appRef ? where : 'no hosted Supabase project'}, ` +
        `not the development target (${shortRef(ref)}).`,
    );
  }
  return ref;
}

function linkedRef(root = repoRoot) {
  const file = path.join(root, LINKED_REF_FILE);
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
}

function supabase(args) {
  const result = spawnSync('npx', ['supabase', ...args, '--workdir', 'backend'], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  let target;
  let dryRun = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--target') target = rest[++i];
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else throw new TargetError(`Unknown argument "${arg}".`);
  }
  return { command, target, dryRun };
}

async function confirm(name, ref) {
  if (!process.stdin.isTTY) {
    throw new TargetError('Refusing to apply migrations without an interactive confirmation.');
  }
  const expected = name === 'production' ? ref : name;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `Type ${name === 'production' ? 'the project ref' : `"${name}"`} to apply: `,
  );
  rl.close();
  if (answer.trim() !== expected)
    throw new TargetError('Confirmation did not match. Nothing applied.');
}

// Read local evidence only. Never start a backup, sweep files or infer operational approval.
export async function deploymentReadiness(target, targets, ref, config) {
  const { resolveBackupTarget } = await import('./backup/target.mjs');
  const { loadBackupConfig } = await import('./backup/config.mjs');
  const { BACKUP_ID } = await import('./backup/constants.mjs');
  try {
    if (resolveBackupTarget(target, targets) !== ref) throw new TargetError('Target mismatch');
    const { primaryDir, secondaryDir } = config ?? loadBackupConfig();
    if (!primaryDir || typeof secondaryDir !== 'string') throw new Error();
    let marker;
    try {
      marker = JSON.parse(
        readFileSync(path.join(primaryDir, 'development', 'known-good.json'), 'utf8'),
      );
      if (
        !BACKUP_ID.test(marker.backupId) ||
        !/^[a-f0-9]{64}$/.test(marker.archiveSha256) ||
        !Number.isFinite(Date.parse(marker.verifiedAt))
      )
        throw new Error();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return (
      'Backup preflight · secondary configured ' +
      Boolean(secondaryDir.trim()) +
      ' · primary marker present ' +
      Boolean(marker) +
      ' · operational two-copy recovery UNAPPROVED · synthetic development only'
    );
  } catch {
    throw new TargetError(
      'Deployment stopped. Check development targeting and local backup readiness metadata.',
    );
  }
}

async function main() {
  const { command, target, dryRun } = parseArgs(process.argv.slice(2));
  if (!['push', 'status', 'functions'].includes(command)) {
    throw new TargetError(
      'Usage: supabase-targets.mjs <push|status|functions> --target <development|production> [--dry-run]',
    );
  }
  const targets = loadTargets();
  const ref = resolveTarget(targets, target);
  if (command === 'push' || command === 'functions') assertDevelopmentDeploy(target);
  const linked = linkedRef();

  console.warn(`\n  Target: ${target.toUpperCase()}  (project ${shortRef(ref)})`);
  if (linked && linked !== ref) {
    console.warn(
      `  Note: the CLI is linked to ${shortRef(linked)}; it is ignored — this command uses the target above.`,
    );
  }
  console.warn('');

  if (command === 'status') {
    supabase(['migration', 'list', `--remote=${ref}`]);
    return;
  }

  console.warn(await deploymentReadiness(target, targets, ref));
  if (command === 'functions') {
    console.warn(`  Deploys: ${EDGE_FUNCTIONS.join(', ')}`);
    if (dryRun) return;
    await confirm(target, ref);
    console.warn(await deploymentReadiness(target, loadTargets(), ref));
    supabase(['functions', 'deploy', ...EDGE_FUNCTIONS, `--remote=${ref}`, '--use-api', '--yes']);
    return;
  }

  supabase(['db', 'push', `--remote=${ref}`, '--dry-run']);
  if (dryRun) return;
  await confirm(target, ref);
  console.warn(await deploymentReadiness(target, loadTargets(), ref));
  supabase(['db', 'push', `--remote=${ref}`, '--yes']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n  ${error instanceof TargetError ? error.message : error}\n`);
    process.exit(1);
  });
}
