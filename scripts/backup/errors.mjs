export class BackupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupError';
  }
}
