import type { AiAccount, AiConnector } from './client';

/** An account as Rust reports it, for tests. */
export const testAccount = (extra: Partial<AiAccount> = {}): AiAccount => ({
  id: 'main', provider: 'claude', ownLogin: false, email: 'maya@example.com', plan: 'max', role: null, looked: true, command: '',
  connectors: [testConnector('Gmail')], ...extra,
});

export const testConnector = (name: string, extra: Partial<AiConnector> = {}): AiConnector => ({ id: name, name, on: true, ready: true, source: name.toLowerCase(), ...extra });
