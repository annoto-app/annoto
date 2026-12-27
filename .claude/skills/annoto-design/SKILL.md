---
name: annoto-design
description: Use this skill to design or change Annoto's interface, or to mock up a screen in Annoto's style. It says where the design system lives in the code (tokens, components, icons), how to see every screen with sample data, and the rules for copy, color, type, shape and motion.
user-invocable: true
---

The design system is the app's own code. Read it there: nothing in this skill copies it, so nothing here goes out of date.

## Where it lives

| What | Where |
|---|---|
| Tokens: color, type, spacing and radii, elevation, motion | `src/styles/annoto/tokens/*.css`, loaded by `src/styles/annoto/styles.css` |
| Components: Button, IconButton, Input, Select, Checkbox, TriCheckbox, Switch, Tag, Badge, DueBadge, ObjectChip, PropertyRow, Card, Tabs, Segmented, Kbd, Tooltip, EmptyState, Dialog, SidebarItem, Collapse, MoreMenu, AppLogo | `src/components/ui/` |
| Icons | `src/lib/icons/DsIcon.tsx` and its glyphs in `src/lib/icons/dsIcons.ts`; object-type icons in `src/lib/icons/typeIcon.tsx` |
| Screen styles | `src/styles/*.css`, one file per area (`home.css`, `settings.css`, `onboarding.css`…) |

Components in `src/components/ui/` inject their own CSS when their module loads. A rule in `app.css` on the same class loses to it: raise the selector's specificity (`.app-gallery .an-card`) instead of adding `!important`.

## See the screens

Run the interface in a browser with sample data, no desktop shell:

```bash
npx vite --port 5391 --strictPort --host 127.0.0.1
```

| URL | Shows |
|---|---|
| `http://127.0.0.1:5391/?preview` | The app with a sample workspace |
| `?preview&fresh` | An empty workspace: the first-launch wizard |
| `?preview&update` | The sidebar's update row |
| `?preview&sync` | Sync running, for the line under the logo and Settings › Sync; `&sync=slow`, `unreachable`, `failed`, `missing` or `old` for its other states |
| `/launcher.html?preview` | The quick-actions launcher |

The sample database lives as long as the dev server: restart it for a clean one. For screenshots, drive system Chrome headless (Playwright's `chromium.launch({ channel: 'chrome' })`) at 1280×800, light and dark (`colorScheme`).

The desktop app runs in WebKit, not Chrome: a clicked `<button>` takes no focus there, so a key listener on the element hears nothing. Listen on `window` while a widget is open.

## Rules

Read [guidelines.md](guidelines.md) before you write copy or styles. In short:

- Author against the **semantic tokens** (`--surface-*`, `--text-*`, `--border-*`, `--accent*`, `--status-*`, `--type-{hue}-solid|soft`), never the raw ramps. Dark mode is `data-theme="dark"` on an ancestor and must keep working.
- Indigo means "you can act here" or "this is selected". Nothing else is indigo.
- Apfel Grotezk for headings only; Hanken Grotesk for body (17px) and UI (14px); JetBrains Mono for code, keys and metadata.
- Sentence case, calm and plain copy, no exclamation marks. Never name an operating system in the interface ("this computer", "the desktop app").
- Motion respects Reduce Motion.

If the person asks for a mockup without other guidance, ask what they want to design, then build it either as a static HTML page that links `src/styles/annoto/styles.css`, or straight in the app's components, whichever the request needs.
