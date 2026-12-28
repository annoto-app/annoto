import { useEffect, useRef, type ReactElement } from 'react';
import { followKeyboard } from '../../lib/phone/keyboard';
import { closeSheet, dragSheets, topSheet } from '../../lib/phone/sheets';

const closeTop = () => { const sheet = topSheet(); if (sheet) closeSheet(sheet); };

/** What a phone lays over the page while a menu is open on it (styles/phone.css shows it). A tap there closes the menu. */
export function PhoneSheets(): ReactElement {
  const scrim = useRef<HTMLDivElement>(null);
  useEffect(() => dragSheets(), []);
  useEffect(() => followKeyboard(scrim.current!), []);
  return (
    <div ref={scrim} className="phone-scrim" aria-hidden="true"
      onTouchEnd={(e) => { e.preventDefault(); closeTop(); }} // no mouse events after it: the menu slides out first
      onClick={closeTop} />
  );
}
