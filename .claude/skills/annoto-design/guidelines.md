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
| Hanken Grotesk | Body at 17px (`--text-base`), 1.6 line height, in a ~72-character column (`--content-read`); UI at 14px (`--text-sm`). Sizes and weights always come from the tokens (`--text-*`, `--weight-*`), never px, rem or a bare number |
| JetBrains Mono | Code, property keys, ids, shortcuts, metadata |

Headings are bold with tight tracking.

## Shape and space

- **Radii:** 12px (`--radius-lg`) for buttons, inputs and cards; 6–8px (`--radius-sm`, `--radius-md`)
  for chips and menu rows; pills (`--radius-pill`) for tags and switches.
- **Rows:** 34px (`--row-height`) for sidebar items and menu rows.
- **Small controls:** a `sm` button or field (28px) takes `--radius-md`, like icon buttons and menu rows; 12px
  on 28px would read as a pill.
- **Controls:** buttons and text fields share `--control-sm|md|lg` (28/34/40px), so a field and its
  button line up.
- **Sidebar:** flat, the canvas color, no border; whitespace and a subtle selection fill separate it.
  Under a type, a line in its color marks its objects. The type's icon is on the type only.

## Depth and borders

- **Shadows:** quiet and neutral-tinted, never pure black: `--shadow-xs` (hairline) through
  `--shadow-sm`, `-md`, `-lg`, `-xl` and `--shadow-popover` for floating menus.
- **Cards:** raised surface, 1px border, `--shadow-xs`; when interactive they gain a stronger border
  and `--shadow-md` on hover.
- **Hairlines:** `--border-subtle` inside cards, `--border-default` for component edges,
  `--border-strong` on hover.

## Motion

Motion explains a change: where a thing went, that a press was heard, what caused what. Without such an answer there
is none.

- **What changes place moves; what a key opens appears.** A row, a mark or a card slides to its new place for the
  mouse and the keyboard alike. A menu, a dialog or ⌘K opened from the keyboard is there at once.
- **The action first.** The change is saved at once and the motion follows it: nothing waits for an animation, and a
  second action starts from where things are on screen.
- **Nothing moves at the edge of view:** no loops or pulses for attention, only for work that is really going on.

| Motion | Token | For |
|---|---|---|
| Enter | `--motion-enter` (200ms, eased out) | Arriving: a fade with `--enter-y` or `--enter-scale` |
| Exit | `--motion-exit` (140ms, eased out) | Leaving, the way it came |
| Move | `--motion-move` (200ms, slow in and out) | Changing place: a tab's mark, a row closing a gap |
| Settle | `--motion-settle` (320ms, a spring) | What a hand let go of, or what grows out of its place. Never a fade or a colour |

- **Durations:** `--dur-instant` 80ms, `--dur-fast` 140ms (color, hover), `--dur-base` 200ms
  (transforms, toggles), `--dur-slow` 320ms.
- **Curves:** `--ease-out` for things that enter or move, `--ease-standard` for color. Never bouncy,
  except `--ease-overshoot` for a rare celebration (a finished setup step, an emptied Inbox).
- **Tokens only:** transitions and one-off animations take their duration from `--dur-*` and every curve is a token;
  a loop and the onboarding may keep their own timing. The token test enforces it.
- **From code:** `lib/motion` and nothing else (the token test enforces it): `slideFrom` moves an element from where
  it was to where it is, `play` runs frames with one of the four motions, `crossfade` changes the whole page. It reads
  the same tokens. No motion library.
- **Only `transform`, `scale`, `translate` and `opacity`:** they do not move the page around them.
- **Press:** a pressed button gives a little (`--press-scale`).
- **Reduce Motion:** every animation respects `prefers-reduced-motion`: movement goes, fades and colours stay. In code,
  ask `still()`.

## Interaction states

- **Hover:** a subtle fill (`--surface-hover`) or the accent one step darker.
  A sidebar row with a type's color wears that color, lighter than when it is open.
- **Pressed:** a slightly stronger fill, and `--press-scale` on a button.
- **Selected:** `--surface-selected` (indigo-tinted) with primary-weight text. The row the keyboard is on in
  a menu or list wears it too, so it never reads as a stray hover.
- **Focus:** `outline: var(--focus-ring)` (2px indigo) with `--ring-offset`; inputs add a soft accent
  halo (`--focus-halo`). Never a hand-written outline color or width.

## Shared pieces

- **Key hints:** `Kbd` (`size="sm"` in hint rows and toasts). Never a local `<kbd>` with its own class.
- **Tooltips:** `data-tooltip="Label"` (plus `data-tooltip-kbd="⌘L"`) on any element; `IconButton` sets it
  from `label` and `shortcut`, `Tabs` from a tab's `tooltip` and `shortcut`. Never a `title` attribute for a
  hint: WebKit shows it late and plain (a test fails on one). The tooltip is hidden from screen readers: when it
  says more than the element's name, add `aria-description` with the same words.
- **Empty places:** `EmptyState` (icon, one line without a period, an optional one-sentence hint and
  action). `size="page"` centres it in a whole view, the default sits in a list or a tab, `framed`
  marks a place still to fill (an empty media block). Never a bare grey sentence of its own.
- **Modals:** `Dialog` with `useDialog(onClose)`: one scrim, a header (title, Close), a scrolling body and
  a footer with the actions on the right, the main one last. Sizes `sm` (a choice, a confirmation),
  `md` (a form), `lg` (a reference or two panes); `role="alertdialog"` for a confirmation (no Close, the
  scrim does not dismiss it). Call `dialog.close()` from its buttons: a click fades it out, a key closes
  it at once. A palette that is not a dialog (⌘K) still sits on `Scrim`. Never a hand-built overlay.
- **Lists that change:** give each row `data-move="its id"` and put `ListMotion` beside the list, with what it is
  ordered by: rows slide to their new place, new ones fade in, gone ones fade out. Every view is a `data-move-root`.
  Never animate a row's height, and never wait for an animation to save. Leave out of `order` what changes with every
  key typed.
- **Counts:** `Rolling` for a number that changes while one looks at it.
- **Dragging:** the thing in the hand follows the pointer exactly and its old place stays marked; let go, it settles
  (`letGo`, `--motion-settle`). Esc puts it back, and there is a key that does the same move.
- **Toasts:** `showToast`; the same `key` keeps the pill and changes its words. An error stays until dismissed.
- **Settings:** a section is its title (the same word as in the section list), an optional lead line, then
  `SettingRow`s in a `setup-list`; any later group starts with an eyebrow (`settings__sub`). A row's control is
  `sm`; a form with fields keeps `md` fields and buttons. A status is a `StatusMark` (done, working, needs you,
  not started; a numbered step shows its number). A destructive action asks first, inside its row.
- **Menus and popovers:** the "Menus & popovers" recipe in `app.css` (surface, rows, layer). They sit
  `--popover-offset` from what opened them and are at least `--popover-min-width` wide. A menu opened with
  a click joins the entrance rule there (it grows from the corner nearest its trigger, `--dur-fast`); one
  opened by typing, on hover or from the keyboard appears at once, and every menu leaves at once.
- **One of a list:** `Select` (a native `<select>` drawn like `Input`: `--control-sm|md`, the same edge and
  halo, a design-system chevron). Never a bare `<select>` with its own class.
- **Text fields:** `Input` (`size="sm"` beside small buttons, in popovers and toolbars). Never a raw
  `<input>` with its own border and halo; place and size it from the parent (`.my-bar > .an-input-wrap`).
  A field that edits text in place (a title, a block's name, a caption) stays borderless.
- **One of a few choices:** `Segmented` (native radios: arrow keys and screen readers work); a switch
  between views or sections is `Tabs` (arrow keys move between tabs). In both the mark slides to the new choice
  (`useSlidingMark`).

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
