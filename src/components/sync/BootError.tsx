import type { ReactElement } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { NewerDataError } from '../../lib/db/dataFormat';
import { bootFailure } from '../../lib/sync/webBoot';
import { BootMessage } from './BootMessage';
import { NewerDataMessage } from './NewerDataMessage';

const HELP = 'If it keeps happening, tell us at github.com/annoto-app/annoto/issues.';

/** Why the app cannot start, full screen: a database a newer Annoto wrote, the web build's typed failures, or anything
 *  else in its own words; with a way on when one exists (an update, a new start, which goes on from where this one
 *  stopped). */
export function BootError({ error, reload = () => location.reload() }: { error: unknown; reload?: () => void }): ReactElement {
  if (error instanceof NewerDataError) return <NewerDataMessage desktop={isTauri()} />;
  const known = bootFailure(error);
  if (known) return <BootMessage alert title={known.title} detail={known.detail} action={known.retry ? { label: known.retry, onClick: reload } : undefined} />;
  const reason = (error instanceof Error ? error.message : String(error)).replace(/([^.!?])$/, '$1.');
  return <BootMessage alert title="Annoto couldn't start" detail={`${reason} ${HELP}`} action={{ label: 'Try again', onClick: reload }} />;
}
