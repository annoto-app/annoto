import { useState, type ReactElement } from 'react';
import { tauriUpdateClient, type UpdateClient } from '../../lib/updates/client';
import { BootMessage } from './BootMessage';

const TITLE = 'This data was saved by a newer Annoto';

type Step = { kind: 'offer' } | { kind: 'installing' } | { kind: 'none' } | { kind: 'failed'; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function detailFor(step: Step): string {
  switch (step.kind) {
    case 'offer': return 'Update Annoto to open your notes. This version has left them as they are.';
    case 'installing': return 'Downloading the update. Annoto restarts when it is ready.';
    case 'none': return 'No newer version was found. Install the latest Annoto from github.com/annoto-app/annoto/releases to open your notes.';
    case 'failed': return `The update failed: ${step.error}`;
  }
}

export interface NewerDataMessageProps {
  desktop: boolean;
  client?: UpdateClient;
  reload?: () => void;
}

/** The start found a database a newer Annoto wrote (lib/db/dataFormat.ts): nothing opens it until Annoto is updated.
 *  The desktop app installs the update from here; the browser runs what the server serves. */
export function NewerDataMessage({ desktop, client = tauriUpdateClient, reload = () => location.reload() }: NewerDataMessageProps): ReactElement {
  const [step, setStep] = useState<Step>({ kind: 'offer' });

  if (!desktop) {
    const detail = 'Update Annoto on your server, then reload this page. This version has left your notes in this browser as they are.';
    return <BootMessage alert title={TITLE} detail={detail} action={{ label: 'Reload', onClick: reload }} />;
  }

  async function install() {
    setStep({ kind: 'installing' });
    try {
      if ((await client.check()) === null) return setStep({ kind: 'none' });
      await client.download(() => {});
      await client.restart();
    } catch (e) {
      setStep({ kind: 'failed', error: message(e) });
    }
  }

  const action = step.kind === 'installing' ? undefined : { label: step.kind === 'offer' ? 'Update Annoto' : 'Try again', onClick: () => void install() };
  return <BootMessage alert title={TITLE} detail={detailFor(step)} action={action} />;
}
