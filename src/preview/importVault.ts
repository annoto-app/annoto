/** Dev-only: the folder `?preview` pretends was chosen in Settings › Import (synthetic notes; `&slowimport` shows the progress). */

/** A small green PNG: the sketch the vault's note shows. */
const SKETCH = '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';

const NOTES: Record<string, string> = {
  'Projects/Website relaunch.md': '---\ntype: Project\nStatus: Doing\n---\nThe marketing site, imported once already.',
  'Projects/Garden shed.md': '---\ntype: Project\nStatus: Doing\nDue: 2026-12-20\ntags: [home]\n---\n# Garden shed\n\n- [x] Pick the wood\n- [/] Draw the plan 📅 2026-12-12\n- [ ] Order the roof',
  'Reading/The Overstory.md': '---\nauthor: Richard Powers\nrating: 5\n---\nTrees talk. See [[Ideas]].',
  'Daily/2026-11-30.md': 'Walked to the hardware store for [[Garden shed]].',
  'Ideas.md': 'A list for the winter. #idea\n\n- Rain barrel for [[Garden shed]]\n- Ask about [[Old wiki page]]\n\n![[sketch.png]]\n\n[The quote](files/quote.pdf)',
};
const FILES: Record<string, string> = { 'attachments/sketch.png': SKETCH, 'files/quote.pdf': SKETCH };

const slow = () => (new URLSearchParams(location.search).has('slowimport') ? new Promise((done) => setTimeout(done, 400)) : Promise.resolve());

export function importAnswer(cmd: string, args: Record<string, unknown> | undefined): unknown {
  switch (cmd) {
    case 'import_choose_folder':
      return {
        label: '~/Documents/Garden vault',
        single: false,
        files: [...Object.entries(NOTES), ...Object.entries(FILES)].map(([path, body]) => ({ path, size: body.length })),
      };
    case 'import_choose_file':
      return { label: '~/Documents/Garden vault/Ideas.md', single: true, files: [{ path: 'Ideas.md', size: NOTES['Ideas.md'].length }] };
    case 'import_read_texts':
      return slow().then(() => (args?.paths as string[]).map((p) => NOTES[p] ?? null));
    case 'import_read_file':
      return slow().then(() => FILES[String(args?.path)] ?? null);
    default:
      return undefined;
  }
}
