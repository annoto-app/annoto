import { useEffect, useState, type ReactElement } from 'react';
import { SidebarItem } from '../ui/SidebarItem';
import { DsIcon } from '../../lib/icons/DsIcon';
import { tauriUpdateClient, type UpdateClient } from '../../lib/updates/client';

type Step = { kind: 'offer' } | { kind: 'installing' } | { kind: 'failed'; error: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A newer Annoto, in the sidebar footer: asked once at launch, one click installs it and restarts.
 * ponytail: one check per launch; a window left open for weeks hears of a release at the next start.
 * Add a daily re-check if that proves too slow.
 */
export function UpdateRow({ client = tauriUpdateClient }: { client?: UpdateClient }): ReactElement | null {
  const [version, setVersion] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'offer' });

  useEffect(() => {
    let live = true;
    client.check().then(
      (v) => { if (live) setVersion(v); },
      // Offline at launch is ordinary: the row stays away, the reason goes to the log.
      (e) => console.warn('Update check failed:', message(e)),
    );
    return () => { live = false; };
  }, [client]);

  if (!version) return null;

  function install() {
    setStep({ kind: 'installing' });
    client.install().catch((e) => setStep({ kind: 'failed', error: message(e) }));
  }

  const label = step.kind === 'installing' ? `Updating to ${version}…`
    : step.kind === 'failed' ? `Update failed: ${step.error} Try again`
    : `Update to ${version}`;
  return (
    <SidebarItem
      icon={<DsIcon name="ArrowR" rotate={90} />}
      label={label}
      title={label}
      disabled={step.kind === 'installing'}
      onClick={install}
    />
  );
}
