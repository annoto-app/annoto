import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BLOCK_GLYPHS, tint } from './blockGlyphs';
import { BLOCK_COLORS, BLOCK_ICONS, type BlockColor, type BlockIconKey } from '../../../lib/editor/blocks/blockModel';

interface Props {
  icon: BlockIconKey;
  color: BlockColor;
  onChange: (patch: { icon?: BlockIconKey; color?: BlockColor }) => void;
  /** Extra controls under icon + colour (e.g. a tracker's goal). */
  extra?: ReactNode;
  small?: boolean;
}

/** The block's icon tile. Clicking it opens the colour + icon picker. */
export function BlockIcon({ icon, color, onChange, extra, small }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const Glyph = BLOCK_GLYPHS[icon];
  return (
    <div className={`bk-ic${small ? ' bk-ic--sm' : ''}`} ref={ref} style={tint(color)}>
      <button
        type="button"
        className="bk-ic__btn"
        aria-label="Change icon and color"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Glyph aria-hidden="true" />
      </button>
      {open && (
        <div className="bk-pop" style={tint(color)} role="dialog" aria-label="Block look">
          <span className="bk-pop__lbl">Color</span>
          <div className="bk-pop__colors">
            {BLOCK_COLORS.map((c) => (
              <button key={c} type="button" className={`bk-sw${c === color ? ' on' : ''}`} style={tint(c)}
                aria-label={c} aria-pressed={c === color} onClick={() => onChange({ color: c })} />
            ))}
          </div>
          <span className="bk-pop__lbl">Icon</span>
          <div className="bk-pop__icons">
            {BLOCK_ICONS.map((k) => {
              const G = BLOCK_GLYPHS[k];
              return (
                <button key={k} type="button" className={`bk-ico${k === icon ? ' on' : ''}`} aria-label={k}
                  aria-pressed={k === icon} onClick={() => onChange({ icon: k })}>
                  <G aria-hidden="true" />
                </button>
              );
            })}
          </div>
          {extra}
        </div>
      )}
    </div>
  );
}

interface HeadProps {
  kind: string;
  name: string;
  icon: BlockIconKey;
  color: BlockColor;
  onChange: (patch: Record<string, unknown>) => void;
  extra?: ReactNode;
  children?: ReactNode;
}

/** Icon tile + inline-editable name + a right-hand meta slot. */
export function BlockHead({ kind, name, icon, color, onChange, extra, children }: HeadProps) {
  return (
    <div className="bk__h" contentEditable={false}>
      <BlockIcon icon={icon} color={color} onChange={onChange} extra={extra} />
      <input
        className="bk__name"
        aria-label={`${kind} name`}
        value={name}
        placeholder={`Untitled ${kind.toLowerCase()}`}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      {children}
    </div>
  );
}
