# Upgrades and backups

## Versions

Each release is a tag `vX.Y.Z` with [release notes](https://github.com/annoto-app/annoto/releases). The
server image gets three tags: `X.Y.Z`, `X.Y` and `latest`.

Read the release notes before you upgrade: a release that changes the server or needs a step from you says
so there. To upgrade on your own schedule, pin a version in `.env` (`ANNOTO_VERSION=0.2.0`) instead of
`latest`.

The browser app is the one the server serves, so upgrade the server with the desktop apps. A device on an
older version than the vault needs stops syncing and asks to be updated ([Versions](../sync.md#versions)).
After going back to an older server image, a browser whose notes the newer version saved in a way the
older one can't handle says "This data was saved by a newer Annoto" and opens nothing until you upgrade the
server again.

## Upgrade

- **Docker Compose:** set the new `ANNOTO_VERSION` in `.env` if you pinned one, then
  `docker compose pull && docker compose up -d`. A release may change `compose.yml` too; its notes say so.
- **Fly.io:** pull the new release in your clone and run `scripts/deploy-fly.sh <app>` again.
- **From source:** pull, then `npm ci && npm run build && npm run build:server`, and restart the server.

## Going back

To go back to an older version, pin it in `.env` (`ANNOTO_VERSION=0.2.0`) and run
`docker compose up -d`. On Fly.io, check out that release's tag in your clone and deploy again.

The vault records the format of its data, and a newer server may save it in a way an older one would
damage. So an older server that finds a vault a newer one saved doesn't start. It prints a line like
this one and exits with code 78:

```text
/data/vault.db was saved by a newer Annoto server (vault format 2; this version knows up to 1). Not starting, so the vault stays as it is. …
```

Nothing in the vault changed. Start the newer image again: set `ANNOTO_VERSION` back (or to
`latest`) and run `docker compose up -d`. Until then, Docker keeps restarting the older server
(`restart: unless-stopped`) and it prints the line each time.

Servers from 0.2.2 and older don't check the format: they open any vault.

## Back up

The vault is one SQLite database: `vault.db` with its `vault.db-wal` and `vault.db-shm` files. It holds only
ciphertext, so a copy is safe to keep anywhere, and it opens only with your passphrase or recovery key.

Copy the three files together while the server is stopped, so the copy is whole:

```sh
docker compose stop && cp -a data "data-$(date +%F)" && docker compose start
```

On Fly.io the volume gets a daily snapshot: `fly volumes snapshots list <volume id>` lists them
(`fly volumes list --app <app>` gives the id).

A backup keeps what was in the vault when you took it. Deleting a note later deletes its recordings and
images from the server, but not from older backups or snapshots: they keep them, encrypted, until you delete
those backups.

Every device that syncs also keeps all the notes. If the server is lost with no backup, start a new one,
then in the desktop app: Settings › Sync, **Disconnect**, connect to the new server and **create** the vault.
The other devices join it with its passphrase.

## Put a backup back

A backup is older than what your devices already synced. Each device that notices stops syncing, keeps its notes and
says **This server went back to an older copy**: syncing on would lose changes. A device that has been away may not
notice. So put a backup back only when the vault itself is lost or damaged, and use the newest copy you have.

If a newer copy than the one on the server exists, stop the server, put that one in place, start it, and open Annoto
again on each device.

If not, start a new vault from the desktop app, which has all its notes:

1. Let no browser sync meanwhile. Changes that never reached the desktop app are only in the browser that made them:
   copy them out before you lock it in step 4.
2. Stop the server, move the three `vault.db` files out of its `data` folder and keep them, then start it.
3. In the desktop app: Settings › Sync, **Disconnect**, connect to the server and **create** the vault.
4. In each browser: Settings › Sync, **Lock this browser**, then join with the new vault's passphrase.

## Move to another server

Stop the old server, copy its `data` folder (all three files) to the new one, and start it there. On each
device: Settings › Sync, Disconnect, connect to the new address, and reconnect with the passphrase.

## From the earlier server

The earlier server kept the browser's notes in plaintext in its own database, `annoto.db` (or the
file `ANNOTO_DB` named). This server never reads it, and a browser opening it starts empty. Before
you upgrade:

1. Stop the old server.
2. Copy `annoto.db`, `annoto.db-wal` and `annoto.db-shm` off the server, all three together, and keep
   them: they are the only copy of the notes written in the browser (the newest may sit only in the
   `-wal` file), for the desktop app (when it syncs) or a one-time import later.
3. Then delete the three files from the server, and unset `ANNOTO_DB`.

Until then the server prints a warning at start when it finds `annoto.db` beside the vault or in its
working directory, or when `ANNOTO_DB` is set.
