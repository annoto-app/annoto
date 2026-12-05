import { DS_ICONS, type DsIconName } from './dsIcons';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** One design-system glyph as a plain SVG element, for editor node views drawn without React. Same look as DsIcon:
 *  hidden from screen readers unless given a `label`. */
export function dsIconElement(name: DsIconName, size: number, label?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attrs: Record<string, string> = {
    viewBox: '0 0 24 24', width: String(size), height: String(size), fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', focusable: 'false', class: 'ds-icon',
    ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }),
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const [tag, elAttrs] of DS_ICONS[name]) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(elAttrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}
