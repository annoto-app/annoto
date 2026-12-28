const SIGN_OUT_MS = 5000;

/** Before a locked browser starts over: the server asks it for the password again (server/serve.ts keeps it signed in
 *  until then), and the page no longer opens without the server (lib/offline). Never throws: with no connection the
 *  lock goes on, as the keys and the notes are gone by now and the vault holds only ciphertext. */
export async function leaveServer(): Promise<void> {
  const left = await Promise.allSettled([
    fetch('/api/sign-in', { method: 'DELETE', signal: AbortSignal.timeout(SIGN_OUT_MS) }),
    navigator.serviceWorker?.getRegistration().then((worker) => worker?.unregister()),
  ]);
  for (const step of left) if (step.status === 'rejected') console.warn('Leaving the server failed', step.reason);
}
