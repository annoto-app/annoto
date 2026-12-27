import { describe, it, expect } from 'vitest';
import { parseMcpRequest } from './useMcpBridge';

describe('parseMcpRequest', () => {
  it('accepts a well-formed request from the Rust endpoint', () => {
    expect(parseMcpRequest({ id: 3, scope: 'feed', body: '{}', account: 'main' })).toEqual({ id: 3, scope: 'feed', body: '{}', account: 'main' });
    expect(parseMcpRequest({ id: 3, scope: 'full', body: '{}' })).toMatchObject({ account: null });
  });

  it('rejects missing id, unknown scope and non-string body', () => {
    expect(parseMcpRequest({ scope: 'full', body: '{}' })).toBeNull();
    expect(parseMcpRequest({ id: 1, scope: 'admin', body: '{}' })).toBeNull();
    expect(parseMcpRequest({ id: 1, scope: 'full', body: { jsonrpc: '2.0' } })).toBeNull();
    expect(parseMcpRequest(null)).toBeNull();
    expect(parseMcpRequest('{"id":1}')).toBeNull();
  });
});
