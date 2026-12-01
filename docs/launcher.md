# Quick-actions launcher

Press **⌘⌥A** on macOS, **Win+Alt+A** on Windows and Linux (change it in Settings › Keyboard) to open a small palette on top of any app: capture a thought, save
a link, take an area screenshot, paste an image from the clipboard, record an audio note, or search
and open an object. **Tab** switches the destination between Inbox and today's daily note.
On macOS the launcher can also open with a tap of **fn** (🌐) on its own: press fn when Settings ›
Keyboard listens. From other apps that needs Annoto allowed under Accessibility.

Screenshots and the microphone ask for Annoto's Screen Recording and Microphone
permissions on first use.

## How it works

It is a second Tauri window (`launcher.html`, `src/launcher/`) built from the same design
system. On macOS it is a non-activating panel (`tauri-nspanel`), so it takes the keyboard
without pulling Annoto forward. It never touches the database: every action is an event
to the main window, whose store does the write (`src/lib/launcher/bridge.ts`).
