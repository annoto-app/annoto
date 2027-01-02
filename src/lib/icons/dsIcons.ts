// The design system's icons: 24px box, 1.8 stroke, round caps. Data only; DsIcon.tsx draws them.
// This is their source: add or change a glyph here.

export type DsElement = [tag: 'path' | 'circle' | 'rect', attrs: Record<string, string>];

export const DS_ICONS = {
  Search: [['circle', {'cx': '11', 'cy': '11', 'r': '7'}], ['path', {'d': 'm21 21-4.3-4.3'}]],
  Plus: [['path', {'d': 'M12 5v14M5 12h14'}]],
  Home: [['path', {'d': 'M4 11 12 4l8 7'}], ['path', {'d': 'M6 10v9h12v-9'}]],
  Calendar: [['rect', {'x': '3.5', 'y': '5', 'width': '17', 'height': '15', 'rx': '2'}], ['path', {'d': 'M3.5 9.5h17M8 3v4M16 3v4'}]],
  Box: [['path', {'d': 'M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z'}], ['path', {'d': 'M4 7.5 12 12l8-4.5M12 12v9'}]],
  User: [['circle', {'cx': '12', 'cy': '8.5', 'r': '3.5'}], ['path', {'d': 'M5.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5'}]],
  Book: [['path', {'d': 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5Z'}], ['path', {'d': 'M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5A1.5 1.5 0 0 1 5 19.5Z'}]],
  Tag: [['path', {'d': 'M11 3H4v7l9.5 9.5a2 2 0 0 0 2.8 0l4.2-4.2a2 2 0 0 0 0-2.8L11 3Z'}], ['circle', {'cx': '7.5', 'cy': '6.5', 'r': '1.2', 'fill': 'currentColor', 'stroke': 'none'}]],
  Hash: [['path', {'d': 'M5 9h14M5 15h14M10 4 8 20M16 4l-2 16'}]],
  Link: [['path', {'d': 'M9.5 14.5 14.5 9.5M8 12l-2 2a3.5 3.5 0 0 0 5 5l2-2M16 12l2-2a3.5 3.5 0 0 0-5-5l-2 2'}]],
  FileText: [['path', {'d': 'M6 3h8l4 4v14H6Z'}], ['path', {'d': 'M14 3v4h4M9 12h6M9 16h4'}]],
  // A gear (Lucide's, ISC): the rayed circle it replaced read as the theme button's Sun.
  Settings: [['path', {'d': 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915'}], ['circle', {'cx': '12', 'cy': '12', 'r': '3'}]],
  ChevRight: [['path', {'d': 'm9 6 6 6-6 6'}]],
  ChevDown: [['path', {'d': 'm6 9 6 6 6-6'}]],
  More: [['circle', {'cx': '5', 'cy': '12', 'r': '1.4', 'fill': 'currentColor', 'stroke': 'none'}], ['circle', {'cx': '12', 'cy': '12', 'r': '1.4', 'fill': 'currentColor', 'stroke': 'none'}], ['circle', {'cx': '19', 'cy': '12', 'r': '1.4', 'fill': 'currentColor', 'stroke': 'none'}]],
  Bold: [['path', {'d': 'M7 5h6a3.5 3.5 0 0 1 0 7H7Zm0 7h7a3.5 3.5 0 0 1 0 7H7Z'}]],
  Italic: [['path', {'d': 'M14 5h-4M14 19h-4M14 5 10 19'}]],
  Code: [['path', {'d': 'm8 8-4 4 4 4M16 8l4 4-4 4'}]],
  List: [['path', {'d': 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01'}]],
  Check: [['path', {'d': 'M4 12.5 9 17.5 20 6.5'}]],
  CheckSq: [['rect', {'x': '4', 'y': '4', 'width': '16', 'height': '16', 'rx': '3'}], ['path', {'d': 'm8.5 12 2.5 2.5 4.5-5'}]],
  Quote: [['path', {'d': 'M9 7H5v5h4V7Zm0 0c0 4-1.5 5-3 5M19 7h-4v5h4V7Zm0 0c0 4-1.5 5-3 5'}]],
  Heading: [['path', {'d': 'M6 4v16M18 4v16M6 12h12'}]],
  Columns: [['rect', {'x': '3.5', 'y': '4.5', 'width': '17', 'height': '15', 'rx': '2'}], ['path', {'d': 'M12 4.5v15'}]],
  Table: [['rect', {'x': '3.5', 'y': '4.5', 'width': '17', 'height': '15', 'rx': '2'}], ['path', {'d': 'M3.5 10h17M3.5 15h17M9.5 4.5v15'}]],
  Grid: [['rect', {'x': '4', 'y': '4', 'width': '7', 'height': '7', 'rx': '1.5'}], ['rect', {'x': '13', 'y': '4', 'width': '7', 'height': '7', 'rx': '1.5'}], ['rect', {'x': '4', 'y': '13', 'width': '7', 'height': '7', 'rx': '1.5'}], ['rect', {'x': '13', 'y': '13', 'width': '7', 'height': '7', 'rx': '1.5'}]],
  Board: [['rect', {'x': '3.5', 'y': '4.5', 'width': '5.5', 'height': '15', 'rx': '1.5'}], ['rect', {'x': '11', 'y': '4.5', 'width': '5.5', 'height': '10', 'rx': '1.5'}], ['rect', {'x': '18.5', 'y': '4.5', 'width': '2', 'height': '15', 'rx': '1', 'opacity': '0'}]],
  Image: [['rect', {'x': '3.5', 'y': '4.5', 'width': '17', 'height': '15', 'rx': '2'}], ['circle', {'cx': '9', 'cy': '10', 'r': '1.6'}], ['path', {'d': 'm5 18 4.5-4.5L13 17l3-3 3 3'}]],
  Sun: [['circle', {'cx': '12', 'cy': '12', 'r': '4'}], ['path', {'d': 'M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19'}]],
  Moon: [['path', {'d': 'M20 14.5A8 8 0 1 1 9.5 4a6.2 6.2 0 0 0 10.5 10.5Z'}]],
  Panel: [['rect', {'x': '3.5', 'y': '4.5', 'width': '17', 'height': '15', 'rx': '2'}], ['path', {'d': 'M9.5 4.5v15'}]],
  Star: [['path', {'d': 'M12 4l2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 16.6 7.2 18.1l.9-5.2L4.3 9.3l5.2-.7Z'}]],
  Clock: [['circle', {'cx': '12', 'cy': '12', 'r': '8'}], ['path', {'d': 'M12 8v4.2l2.6 2.1'}]],
  ArrowR: [['path', {'d': 'M5 12h14M13 6l6 6-6 6'}]],
  X: [['path', {'d': 'M6 6 18 18M18 6 6 18'}]],
  Filter: [['path', {'d': 'M4 5h16l-6 7v6l-4 2v-8L4 5Z'}]],
  Sort: [['path', {'d': 'M7 4v16M7 4 4 7M7 4l3 3M14 7h7M14 12h5M14 17h3'}]],
  Command: [['path', {'d': 'M9 6a2.5 2.5 0 1 0-2.5 2.5H17.5A2.5 2.5 0 1 0 15 6v12a2.5 2.5 0 1 0 2.5-2.5H6.5A2.5 2.5 0 1 0 9 18Z'}]],
  Sparkle: [['path', {'d': 'M12 3v6M12 15v6M3 12h6M15 12h6M6.5 6.5 9 9M15 15l2.5 2.5M17.5 6.5 15 9M9 15l-2.5 2.5'}]],
  Globe: [['circle', {'cx': '12', 'cy': '12', 'r': '8'}], ['path', {'d': 'M4 12h16M12 4c2.5 2.2 2.5 13.8 0 16M12 4c-2.5 2.2-2.5 13.8 0 16'}]],
  Pin: [['path', {'d': 'M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10Z'}], ['circle', {'cx': '12', 'cy': '11', 'r': '2.2'}]],
  Inbox: [['path', {'d': 'M4 13l2.5-8h11L20 13v6H4Z'}], ['path', {'d': 'M4 13h5l1 2h4l1-2h5'}]],
  Divider: [['path', {'d': 'M4 12h16'}]],
  Toggle: [['path', {'d': 'm7 8 4 4-4 4M13 16h4'}]],
  Minus: [['path', {'d': 'M5 12h14'}]],
  Trash: [['path', {'d': 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13'}]],
  // The kinds of a callout.
  Info: [['circle', {'cx': '12', 'cy': '12', 'r': '8.5'}], ['path', {'d': 'M12 11.5v4.5M12 8h.01'}]],
  Warning: [['path', {'d': 'M10.4 4.9 3.3 17.2A1.85 1.85 0 0 0 4.9 20h14.2a1.85 1.85 0 0 0 1.6-2.8L13.6 4.9a1.85 1.85 0 0 0-3.2 0Z'}], ['path', {'d': 'M12 9.5v4M12 16.8h.01'}]],
  Question: [['circle', {'cx': '12', 'cy': '12', 'r': '8.5'}], ['path', {'d': 'M9.6 9.6a2.5 2.5 0 0 1 4.85.8c0 1.7-2.45 2.3-2.45 3.3M12 16.5h.01'}]],
  // Lucide's repeat and repeat-off (ISC): a to-do that repeats, and stopping it.
  Repeat: [['path', {'d': 'm17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3'}]],
  RepeatOff: [['path', {'d': 'M11.656 6H21l-4-4M17.898 17.898A4 4 0 0 1 17 18H3l4-4M2 2l20 20M21 13v1a4 4 0 0 1-.171 1.159M21 6l-4 4M3 11v-1a4 4 0 0 1 3.102-3.898M7 22l-4-4'}]],
} satisfies Record<string, DsElement[]>;

export type DsIconName = keyof typeof DS_ICONS;
