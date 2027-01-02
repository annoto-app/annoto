import { Extension, getChangedRanges } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { isPhone } from '../../hooks/usePhone';

// "14 €" never ends a line with 14 and starts the next with €, and a phone number stays whole; on a phone it is a link
// that calls. Only on the screen: nothing of it is written in the note.

type Range = [from: number, to: number];

const NUMBER = String.raw`(?:\d{1,3}(?: \d{3})+(?:[.,]\d+)?|\d[\d.,'’]*)`;
const CURRENCY = String.raw`(?:[€$£¥]|EUR|USD|GBP|CHF)`;
const UNIT = String.raw`(?:${CURRENCY}|%|°[CF]?|km\/h|k?m|[cm]m|m[²³]|k?g|m?l|kWh|k?W|[kMGT]B|min|h|s|[ap]m|[AP]M)`;
const AMOUNT = new RegExp(String.raw`(?<![\p{L}\d.,+])(?:${NUMBER}[–-])?${NUMBER} ${UNIT}(?![\p{L}\d])|(?<![\p{L}\d])${CURRENCY} ${NUMBER}(?<=\d)`, 'gu');
/** With its country code, as it is dialled from anywhere. Any other row of digits may be an order or an account. */
const PHONE = /(?<![\p{L}\d+])\+\d[\d ().-]*\d(?!\d)/gu;
/** How many digits a number with its country code has (ITU E.164 allows 15). */
const PHONE_DIGITS = { min: 8, max: 15 };

const digitsOf = (text: string): string => text.replace(/\D/g, '');
const rangesOf = (text: string, pattern: RegExp): Range[] => Array.from(text.matchAll(pattern), (m) => [m.index, m.index + m[0].length]);

export const findUnits = (text: string): Range[] => rangesOf(text, AMOUNT);

export const findPhones = (text: string): Range[] =>
  rangesOf(text, PHONE).filter(([from, to]) => {
    const { length } = digitsOf(text.slice(from, to));
    return length >= PHONE_DIGITS.min && length <= PHONE_DIGITS.max;
  });

const hasLink = (line: PMNode, from: number, to: number): boolean => {
  let found = false;
  line.nodesBetween(from, to, (node) => { found ||= node.marks.some((m) => m.type.name === 'link'); });
  return found;
};

function keptIn(line: PMNode, pos: number): Decoration[] {
  // One character for a mention or a date, as it counts for one position: the places in the text are those in the note.
  const text = line.textBetween(0, line.content.size, undefined, '\ufffc');
  if (!/\d/.test(text)) return [];
  const keep = ([from, to]: Range, attrs: Record<string, string> = {}) =>
    Decoration.inline(pos + 1 + from, pos + 1 + to, { class: 'keep-together', ...attrs });
  const phones = findPhones(text);
  const isFree = ([from, to]: Range) => phones.every((phone) => to <= phone[0] || from >= phone[1]);
  return [
    ...findUnits(text).filter(isFree).map((range) => keep(range)),
    // ponytail: read as the line is drawn, so a window made narrow later shows the link after an edit or the next opening.
    ...phones.map(([from, to]) => keep([from, to],
      isPhone() && !hasLink(line, from, to) ? { nodeName: 'a', href: `tel:+${digitsOf(text.slice(from, to))}` } : {})),
  ];
}

interface Line { node: PMNode; pos: number }

function linesIn(doc: PMNode, from: number, to: number): Line[] {
  const lines: Line[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock && !node.type.spec.code) lines.push({ node, pos });
    return !node.isTextblock;
  });
  return lines;
}

const keptInLines = (lines: Line[]): Decoration[] => lines.flatMap(({ node, pos }) => keptIn(node, pos));

/** After an edit only the lines it changed are read again, so a long note keeps up with the typing. */
function keptAfter(tr: Transaction, before: DecorationSet): DecorationSet {
  const { doc } = tr;
  return getChangedRanges(tr).reduce((kept, { newRange }) => {
    const lines = linesIn(doc, Math.max(0, newRange.from - 1), Math.min(doc.content.size, newRange.to + 1));
    const old = lines.flatMap(({ node, pos }) => kept.find(pos, pos + node.nodeSize));
    return kept.remove(old).add(doc, keptInLines(lines));
  }, before.map(tr.mapping, doc));
}

const keepKey = new PluginKey<DecorationSet>('keepTogether');

export const KeepTogether = Extension.create({
  name: 'keepTogether',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: keepKey,
        state: {
          init: (_config, { doc }) => DecorationSet.create(doc, keptInLines(linesIn(doc, 0, doc.content.size))),
          apply: (tr, kept) => (tr.docChanged ? keptAfter(tr, kept) : kept),
        },
        props: { decorations: (state) => keepKey.getState(state) },
      }),
    ];
  },
});
