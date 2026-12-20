import { BackupError } from './errors.mjs';

const SECRET =
  /(?:postgres(?:ql)?:\/\/\S+)|(?:PGPASSWORD=\S+)|(?:sb_secret_[A-Za-z0-9_-]+)|(?:eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9._-]+)|(?:AGE-SECRET-KEY-[A-Z0-9]+)/gi;

/** Operator progress. Never pass secrets, object paths, or document names. */
export function info(message) {
  console.warn(message);
}

export function sanitize(text) {
  return String(text ?? '')
    .replace(SECRET, '<redacted>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>');
}

export function fail(message) {
  throw new BackupError(sanitize(message));
}
