# Backup protection and restore runbook

Status: **2026-12-19**. Scope: SPEC §25 and §31. This runbook is an operational
control, not a claim that Docker named volumes are encrypted by default.

## 1. Protection decision

LEGAT deliberately has **no application-level backup encryption** (SPEC §31).
The required protection is:

1. encrypt the host disk or the storage volume that contains **the whole data
   directory**, using LUKS/dm-crypt, an encrypted storage backend, or equivalent;
2. encrypt off-machine copies with separate operator-controlled tooling and
   credentials (for example restic or borg);
3. restrict access to the decryption keys and test both backup and restore.

A Docker named volume by itself is **not encrypted**. Encrypting only `backups/`
is insufficient: the active SQLite database contains the same personal data.
Disk encryption protects against offline disk/volume theft; it does not protect
against a compromised running host, root access, an authorised user, or an
unencrypted destination.

Application-level encryption is out of scope for v1. If it becomes a requirement,
stop for an explicit design arbitration covering key management, manifest format,
old-backup compatibility, migration and recovery before writing code.

## 2. Assets and backup schedule

With the supplied Docker image, `ASTREE_DATA_DIR=/data/app` and the volume is
mounted at `/data`.

| Path | Content |
| --- | --- |
| `/data/app/astree.sqlite` | Active database |
| `/data/app/backups/*.sqlite` | Automatic, manual and pre-restore SQLite backups, mode `0600` |
| `/data/app/backups/*.json` | Backup manifests: id, reason, timestamp, SHA-256, size and schema version |
| `/data/app.lock` | Instance lock; keep the sibling location writable |
| `/data/app/restores/` | Temporary restore candidates; not a backup destination |

Automatic backups run at startup and then every `ASTREE_BACKUP_INTERVAL_MS`
(default **24 h**). The newest `ASTREE_BACKUP_RETENTION` automatic backups are
kept (default **12**). Manual and pre-restore backups are not pruned by that
automatic retention job.

The default schedule means an RPO of up to 24 h; choose and document a schedule
that matches the organisation's needs. Take a manual backup before upgrades,
imports, bulk edits or restore tests. Do not claim an RTO until it has been
measured on representative infrastructure.

## 3. Encrypt the storage volume

### LUKS2 example for a Linux administrator

**Destructive operation:** replace `BLOCK_DEVICE` with the exact dedicated disk
or partition, verify it twice, and keep an independent copy before running these
commands. Do not point them at the operating-system disk by mistake.

```sh
BLOCK_DEVICE=/dev/disk/by-id/<exact-dedicated-device>
sudo cryptsetup luksFormat --type luks2 --cipher aes-xts-plain64 \
  --key-size 512 --hash sha256 "$BLOCK_DEVICE"
sudo cryptsetup open "$BLOCK_DEVICE" astree-crypt
sudo mkfs.ext4 /dev/mapper/astree-crypt
sudo install -d -m 0700 /srv/astree
sudo mount /dev/mapper/astree-crypt /srv/astree
sudo install -d -m 0700 -o 65532 -g 65532 /srv/astree /srv/astree/app
```

For the supplied non-root image, UID/GID `65532` must be able to write `/data`
and the sibling lock. Adapt ownership to the actual deployment. Ensure the
encrypted mount is available **before** Docker starts LEGAT; otherwise Docker
may create an unencrypted directory on the root filesystem.

Use a bind mount instead of the named volume:

```yaml
services:
  astree:
    volumes:
      - /srv/astree:/data
```

### Key management

- Store the LUKS passphrase in the organisation's password manager, HSM or KMS,
  never in this repository, `.env`, Compose files, screenshots or shell history.
- Keep a separate recovery key offline and test it. Back up the LUKS header with
  `cryptsetup luksHeaderBackup` and protect that backup separately.
- Document passphrase rotation and personnel departure procedures. A rotated
  passphrase does not re-encrypt already copied off-machine backups.
- For off-machine copies, use a separate encrypted repository and separate
  credentials. The operator initiates restic/borg copies; LEGAT itself makes no
  outbound connection and has no webhook.

## 4. Routine backup procedure

1. Take a manual backup from the UI or through the API and record its id and
   SHA-256 in the change ticket.

   ```sh
   curl -fsS -X POST http://127.0.0.1:4318/api/v1/backups \
     -H 'Host: 127.0.0.1:4318' \
     -H 'Origin: http://127.0.0.1:4318' \
     -H 'X-Astree-Request: 1' \
     -H 'Content-Type: application/json' \
     --data '{}'
   ```

2. Confirm that the manifest exists and that the file hash and size match:

   ```sh
   DATA_DIR=/srv/astree/app
   BACKUP_ID=<backup-uuid>
   cat "${DATA_DIR}/backups/${BACKUP_ID}.json"
   sha256sum "${DATA_DIR}/backups/${BACKUP_ID}.sqlite"
   stat --format='%s bytes' "${DATA_DIR}/backups/${BACKUP_ID}.sqlite"
   ```

3. Copy the backup and manifest to the encrypted off-machine repository. For a
   file-level copy of the **whole** data directory, stop LEGAT first; never copy
   a live WAL database as though it were a coherent backup. The application's
   SQLite `serialize()` backup is the coherent online mechanism.
4. Monitor backup failures, available disk space, manifest count and retention.
   Restore tests are required; a file's existence alone is not evidence of
   recoverability.

## 5. Restore procedure

### 5.1 Application-managed restore

Announce a maintenance window. The restore route requires `backups:restore`, is
forbidden through MCP, and requires the **current** instance revision in
`If-Match`.

```sh
BACKUP_ID=<backup-uuid>
REVISION=<current-instance-revision>
curl -fsS -X POST \
  "http://127.0.0.1:4318/api/v1/backups/${BACKUP_ID}/restore" \
  -H 'Host: 127.0.0.1:4318' \
  -H 'Origin: http://127.0.0.1:4318' \
  -H 'X-Astree-Request: 1' \
  -H 'Content-Type: application/json' \
  -H "If-Match: \"${REVISION}\"" \
  --data '{}'
```

`GET /api/v1/instance` returns the current revision and its ETag. The application:

1. verifies the backup SHA-256, size, SQLite `integrity_check` and schema version;
2. creates a real **`pre_restore` backup in `backups/`** before switching files;
3. checks the candidate with `foreign_key_check` and enters maintenance mode;
4. preserves the **current** API-key table so revoked keys are not resurrected;
5. does not restore old sessions or transient approval workflows;
6. reopens the database, writes `restore_completed` to the audit journal and
   leaves maintenance mode.

Afterward, verify `/health`, organisation and record counts, representative
records, revoked keys, the `pre_restore` manifest and the audit event. Keep the
pre-restore backup until the restored service has been accepted.

### 5.2 Disaster recovery of the volume

1. Stop LEGAT and preserve the current volume for investigation.
2. Open the encrypted volume and restore the **entire** `/data` tree from a
   known-good encrypted copy, including manifests and the writable lock location.
3. Restore ownership/permissions, then start the same or a compatible application
   version. A backup whose schema is newer than the application must not be used.
4. Run `/health`, SQLite `integrity_check` and `foreign_key_check`, then the
   representative data and revoked-key checks above before reopening service.

## 6. Restore drills and acceptance criteria

Run a drill at least quarterly, after backup-tool changes and before the release
stop point. Use fictive data and record the date, application/schema versions,
backup id/hash, actual duration, operator and every check. The latest local drill
is recorded in [VERIFICATION.md](VERIFICATION.md) §12.

Acceptance requires all of the following:

- manifest SHA-256 and size match the backup file;
- post-backup changes are rolled back as expected;
- representative business records are present and readable;
- revoked API keys remain revoked and old sessions are not resurrected;
- a `pre_restore` backup and `restore_completed` audit event exist;
- SQLite `integrity_check` is `ok`, `foreign_key_check` is empty, and `/health`
  reports the expected schema/content versions;
- the encrypted off-machine copy can also be restored, not only the local file.

A fast drill on a small fictive database is **not** a production RTO guarantee.
Measure representative data size, storage latency, decryption and off-machine
download time separately.

## Erased data in old backups

A retention purge does not change existing backups. Delete the backups made before
the purge when they pass your backup retention period, including off-machine copies.
Restoring one brings the erased data back: run the purge again after the restore.
