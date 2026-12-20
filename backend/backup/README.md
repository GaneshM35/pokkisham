# Backup configuration

Copy `config.example.json` to `config.local.json` only if the defaults are wrong.
`config.local.json` is gitignored.

Defaults:

- Primary copies: `~/PokkishamBackups`
- Encryption key: `~/.pokkisham/backup-keys/development.agekey`
- Secondary copies: required. Set `secondaryDir` or `POKKISHAM_BACKUP_SECONDARY_DIR`
  to a directory on a separate external drive.

The key must stay outside the repository and outside both backup directories.

Operational backups still require a secondary copy on a separate disk. Rehearsal archives are not operational backups. Isolated local code tests do not require an external drive.
