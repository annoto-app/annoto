// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stubPhone } from './testPhone';
import { PHONE, useIsPhone } from './usePhone';

describe('usePhone', () => {
  it('asks for the same screens as the phone stylesheet', () => {
    expect(readFileSync('src/styles/phone.css', 'utf8')).toContain(`@media ${PHONE} {`);
  });

  it('is off in the smallest desktop window', () => {
    const { app } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as { app: { windows: { minWidth: number }[] } };
    const widest = Number(/max-width: (\d+)px/.exec(PHONE)?.[1]);
    expect(app.windows[0].minWidth).toBeGreaterThan(widest);
  });

  it('follows the window as it is resized', () => {
    const resize = stubPhone(false);
    const { result } = renderHook(() => useIsPhone());
    expect(result.current).toBe(false);
    act(() => resize(true));
    expect(result.current).toBe(true);
  });
});
