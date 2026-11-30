// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES } from './media';
import { MAX_BODY_BYTES } from '../sync/protocol';

describe('attachment cap', () => {
  it('the largest attachment Annoto accepts still fits one sync request', () => {
    // The row holds the file as base64; the sealed row travels as base64 again inside the push's JSON.
    const rowBytes = (MAX_ATTACHMENT_BYTES * 4) / 3 + 64 * 1024; // + the row's other columns and the payload JSON
    const sealed = rowBytes + 1024; // nonce, tag, header
    const pushed = (sealed * 4) / 3 + 4096; // + rowId, baseRev and the request JSON
    expect(pushed).toBeLessThan(MAX_BODY_BYTES);
  });
});
