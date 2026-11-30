# Annoto design guidelines

Annoto is an object-based, local-first notes app. Every piece of content (a note, a person, a project,
a book) is a typed **object** with properties, a block body and backlinks. The interface is calm and
editorial: a neutral grey base, one indigo accent for what you can act on, and a color for each object
type. The values below are in `src/styles/annoto/tokens/`; when this page and the tokens disagree, the
tokens win.

## Copy

- **Voice:** calm, plain, second person ("Search everything…", "Add a property"). A capable peer:
  never cute, never salesy.
- **Casing:** sentence case everywhere: buttons, menus, titles ("New page", not "New Page"). All caps
  only for tiny structural eyebrows, with wide tracking.
- **Length:** labels are 1–3 words. An empty state is one short line ("No backlinks yet").
- **Vocabulary:** use the model's words, always the same: *object, type, property, block, tag, label,
  collection, query, backlink, daily note*.
- **Numbers:** bare and tabular ("12 backlinks").
- **Punctuation:** an ellipsis on actions that ask for more input ("Move to…"). No exclamation marks.
- **Platforms:** Annoto runs on macOS, Windows and Linux. Copy says "this computer" or "the desktop
  app", never "Mac".
- **Emoji:** never in the interface itself. People may pick one as an object or type icon.

## Color

- **Neutral base:** a grey ramp with no hue is the whole chrome: surfaces, text, borders.
- **Accent:** indigo (`--indigo-600`, `oklch(0.502 0.214 264)`), only for interactive and selected
  states, so it always means "you can act here" or "this is active".
- **Object types:** ten hues (slate, blue, indigo, violet, magenta, red, orange, amber, green, teal),
  each with `--type-{hue}-solid` (icon, text) and `--type-{hue}-soft` (chip background), balanced so
  no type shouts louder than another.
- **Status:** green, amber and red, soft-tinted (`--status-*`).
- **Themes:** semantic tokens flip under `[data-theme="dark"]`. Author against `--surface-*`,
  `--text-*`, `--border-*`, `--accent*`, `--status-*` and `--type-*`, never the raw ramps.

## Type

| Family | Use |
|---|---|
| Apfel Grotezk (400, 700) | Display and headings only, never body or UI |
| Hanken Grotesk | Body at 17px (`--text-base`), 1.6 line height, in a ~72-character column (`--content-read`); UI at 14px (`--text-sm`) |
| JetBrains Mono | Code, property keys, ids, shortcuts, metadata |

Headings are bold with tight tracking.

## Shape and space

- **Radii:** 12px (`--radius-lg`) for buttons, inputs and cards; 6–8px (`--radius-sm`, `--radius-md`)
  for chips and menu rows; pills (`--radius-pill`) for tags and switches.
- **Rows:** 34px (`--row-height`) for sidebar items and menu rows.
- **Sidebar:** flat, the canvas color, no border; whitespace and a subtle selection fill separate it.

## Depth and borders

- **Shadows:** quiet and neutral-tinted, never pure black: `--shadow-xs` (hairline) through
  `--shadow-sm`, `-md`, `-lg`, `-xl` and `--shadow-popover` for floating menus.
- **Cards:** raised surface, 1px border, `--shadow-xs`; when interactive they gain a stronger border
  and `--shadow-md` on hover.
- **Hairlines:** `--border-subtle` inside cards, `--border-default` for component edges,
  `--border-strong` on hover.

## Motion

- **Durations:** `--dur-instant` 80ms, `--dur-fast` 140ms (color, hover), `--dur-base` 200ms
  (transforms, toggles), `--dur-slow` 320ms.
- **Curves:** `--ease-out` for things that enter or move, `--ease-standard` for color. Never bouncy.
- **Press:** a pressed control moves down 0.5px.
- **Reduce Motion:** every animation respects `prefers-reduced-motion`.

## Interaction states

- **Hover:** a subtle fill (`--surface-hover`) or the accent one step darker.
- **Pressed:** a slightly stronger fill and the 0.5px move.
- **Selected:** `--surface-selected` (indigo-tinted) with primary-weight text.
- **Focus:** a 2px indigo outline with a 2px offset; inputs add a soft accent halo.

## Icons

- **Design-system glyphs first:** `DsIcon` (`src/lib/icons/DsIcon.tsx`): 24px box, 1.8 stroke, round
  caps, `currentColor`. Add a missing glyph to `src/lib/icons/dsIcons.ts`.
- **Lucide (`lucide-react`)** where no design-system glyph exists, at the same weight.
- **Object-type icons** pair a glyph with one type color (Project: box, orange; Person: user, violet;
  Book: book, amber; Daily note: calendar, red), tinted with `--type-{hue}-solid`.
- **One color:** icons are monochrome; their only color is the object-type tint.

## Imagery

Cover images sit flush to the top of cards at 16:7. Where there is no image, use a neutral sunken
placeholder, not a decorative gradient.
