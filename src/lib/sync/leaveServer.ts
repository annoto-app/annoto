const SIGN_OUT_MS = 5000;

/** Before a locked browser starts over: the server asks it for the password again (server/serve.ts keeps it signed in
 *  until then). Never throws: with no connection the lock goes on, as the keys and the notes are gone by now and the
 *  vault holds only ciphertext. */
export async function leaveServer(): Promise<void> {
  try {
    await fetch('/api/sign-in', { method: 'DELETE', signal: AbortSignal.timeout(SIGN_OUT_MS) });
  } catch (e) {
    console.warn('Signing out of the server failed', e);
  }
}
