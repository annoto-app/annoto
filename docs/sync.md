# Sync between devices

Annoto syncs your notes between the desktop app, a browser and your phone through a small server that
you run. [Self-hosting](self-hosting/README.md) shows how to start one.

The server keeps only ciphertext: an end-to-end encrypted sync vault (`vault.db`). Notes are encrypted
on each device before they leave it, so the server never sees them or the key. Each browser keeps its
own readable copy of the notes in its local storage, so lock any browser on a computer you don't
control.

## Start

- **Create a vault** in the browser: the first time you open a server with no vault, Annoto asks you to
  create one. Pick a passphrase of at least 12 characters. A recovery key is shown once; store it
  somewhere safe, because it is the only way back in if you forget the passphrase.
- **Join** from another browser or your phone by opening the same server and entering the passphrase.
- **The desktop app syncs too** (Settings › Sync): enter the server address and its password, then create
  the vault, join it, or reconnect. A desktop app that already has notes can only **create** the vault, so its
  notes go in; joining a vault would mix two sets of notes. So if your notes live in the desktop app, create the
  vault from there first, then join from the browser and the phone. Before it creates or joins a vault, the
  app saves a copy of its database beside it (`annoto-before-sync-<date>.db`, in
  `~/Library/Application Support/com.luigibarbato.annoto/` on macOS); Settings › Sync shows where. That copy
  keeps every recording and image of that moment, also the ones you delete later: **Delete…** beside
  *Copy from before sync* in Settings › Sync removes it once sync works for you.

## On your phone

Open the server in your phone's browser and add the page to the home screen, from the browser's share or main
menu. Annoto then has an icon of its own and opens full screen, like any app.

The icon may open a separate copy of Annoto: enter the server password and the passphrase there once more. After
that the server password is not asked again on that device until you lock it, or change the password on the server.

It opens without a connection too, in a browser as well as from its icon: your notes are on the device, and what you
write syncs when the server can be reached again. A new version arrives the next time you open Annoto with one.

## Is it synced?

The line under the Annoto logo, at the top of the sidebar, says how your notes stand:

| It says | What it means |
| ------- | ------------- |
| **On this computer** | Sync is off: your notes are only here |
| **Synced · 2 min ago** | This device and the server have the same notes, as of the last sync |
| **Syncing…** | A sync is running. One that takes less than a second and a half doesn't show |
| **Offline · changes saved here** | This device has no network. Your changes sync when it is back |
| **Can't reach the server** | There is a network, but the server doesn't answer. Annoto keeps trying |
| **Sync failed** | The server answered with an error, such as a refused password |
| **Sync paused** | You paused it. The number is the changes waiting here |
| **Update Annoto to sync** | Another device runs a newer Annoto that this one can't follow ([Versions](#versions)) |
| **Sync stopped** | The server holds a different vault, none, or an older copy of yours ([Put a backup back](self-hosting/upgrading.md#put-a-backup-back)) |

Point at the line to read why. In a narrow sidebar only the first words show.

Click it, or reach it with Tab and press ↵, for the details: the server, this device, the last sync, the changes
waiting and the last error. The letters after *This device* are how your other devices name it when they keep a
version from here. From there you can **Sync now**, **Pause**, or open **Sync settings**.

A pause holds sync both ways until you press **Resume**, or until Annoto opens again. Your changes stay on the device
meanwhile.

While an import runs or a meeting is being summarized, the line says so instead, unless sync needs you.

## Day to day

- When two devices change the same note at the same time and the edits overlap, Annoto keeps one version
  in the note and the other aside: a banner over the note shows it, and **Done** removes it everywhere.
- Before a merge changes a note, the device keeps the note as it was in its
  [version history](objects.md#version-history). The history stays on each device and doesn't sync.
- A note edited on one device while another deleted it stays, with the edits: a banner over it says so on every
  device, with **Move to Trash** to delete it again and **Done** to keep it.
- Attachments up to 25 MB sync.
- The [Trash](objects.md#trash) is the same on every device: restore or delete for good from any of them.
- [Search by meaning](search-by-meaning.md) is set up on each computer, and what it makes of your notes doesn't sync.
- What you marked [Not relevant](home.md#not-relevant) on the Home stays hidden on every device. A device
  on an older version keeps showing those rows until it is updated.
- **Change…** beside *Passphrase* (Settings › Sync, any device) keeps every device syncing; the old passphrase
  stops opening the vault.

## Versions

Keep every device on the latest Annoto, and the server too: the browser and the phone run the version the
server serves. When a device runs an older version than the vault needs, it stops syncing and says **Update
Annoto on this device**. Its notes and the changes it has not synced yet stay on it, and sync once it is
updated. Annoto 0.2.2 and older stop syncing as soon as one device runs a newer version: they open a note
with a table as empty, so syncing on would lose the table.

Versions after 0.2.2 keep what a newer Annoto wrote: a block they don't know shows as **This block needs a
newer Annoto**, with the block's words. The block stays in the note exactly as it was, also when you
edit the rest of the note or cut, copy and paste it inside Annoto, and syncs back unchanged. The same goes
for formatting and settings the device does not know, and for a template a newer Annoto wrote when you insert
it from the `/` menu. A toggle is such a block for versions older than the one that added it: they show its words in
the placeholder and keep it. A callout is a quote with a kind, so those versions show it as a quote and keep the kind.

Which headings are folded and which toggles are open is each device's own and never syncs: opening a toggle on the
phone changes nothing on the computer.

Going back to an older Annoto on the same computer or browser is safe, as long as the older one is newer than
0.2.2. When a newer Annoto saved the notes in a way the older one can't handle, the older one says **This data was
saved by a newer Annoto** and opens nothing until you update, so it cannot damage them. The desktop app offers the update right
there; in the browser, update the server, then reload. Annoto 0.2.2 and older can't check this: don't open your
notes with them once a newer version has.

## Stop

- **Lock this browser** (Settings › Sync) deletes that browser's copy of the notes, any changes it has
  not synced yet, and the key. The vault keeps the rest; the passphrase brings it back. It also signs the
  browser out of the server, when the server can be reached; on a computer you share, quit the browser too, because
  it may remember the server password until then.
- **Disconnect this computer** (Settings › Sync) stops sync and removes the vault keys from the computer; its notes
  stay. Reconnecting to the same vault with the passphrase picks up where it left off.
- **Erase the server's vault** to start a new one: the desktop app offers it (Settings › Sync, behind a typed
  confirmation) when the server holds a vault it never joined and it has notes of its own. Deleting `vault.db` on
  the server does the same. Lock every browser first: a browser that still holds the old vault's keys stops syncing
  when the vault is gone, and keeps its notes until you lock it.

## Addresses

The browser needs a secure context for its local storage (OPFS) and WebCrypto: serve over HTTPS.
`localhost` counts as secure; plain http on another address does not. The desktop app accepts `https://`
addresses, and plain `http://` only to `127.0.0.1` or `localhost`.

## In the browser

Not on the web yet: calendars, meeting recording, dictation, the AI connection and the launcher; they
live in the desktop app's Rust side.
