import React, { useState, useEffect } from "react";
import { ChevronDown, Check } from "lucide-react";

export interface DropProps {
  label: React.ReactNode;
  kind?: string;
  width?: number;
  children: (close: () => void) => React.ReactNode;
}

export function Drop({ label, kind, width, children }: DropProps): React.ReactElement {
  const [open, setOpen] = useState(false);

  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  return (
    <span className="qb-anchor">
      <button
        className={`qb-chip qb-chip--${kind ?? ""}`}
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        {label}
        <ChevronDown size={12} />
      </button>
      {open && (
        <>
          <div className="qb-scrim" onClick={close} />
          <div className="qb-pop" style={width ? { width } : undefined}>
            {children(close)}
          </div>
        </>
      )}
    </span>
  );
}

export interface MRowProps {
  on?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

export function MRow({ on, onClick, children }: MRowProps): React.ReactElement {
  return (
    <button className={`qb-mrow${on ? " on" : ""}`} onClick={onClick} type="button">
      {children}
      {on && <Check size={12} />}
    </button>
  );
}
