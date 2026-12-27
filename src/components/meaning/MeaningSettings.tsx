import type { ReactElement, ReactNode } from 'react';
import { Button } from '../ui/Button';
import { SettingBar, SettingRow, StatusMark } from '../settings/SettingRow';
import { useMeaningSelector, useMeaningStoreApi } from '../../stores/MeaningContext';
import { openExternal } from '../../lib/openExternal';
import type { MeaningModel } from '../../lib/meaning/client';

const TERMS = 'https://ai.google.dev/gemma/terms';
const PROHIBITED = 'https://ai.google.dev/gemma/prohibited_use_policy';
const NAME = 'Search model';

const mb = (bytes: number): string => `${Math.round(bytes / 1e6)} MB`;
const State = ({ children }: { children: ReactNode }) => <span className="setup-row__state">{children}</span>;

/** The model's row: what it is, whose terms it comes under, and its download. */
function ModelRow({ model }: { model: MeaningModel }): ReactElement {
  const { download, stop, remove } = useMeaningStoreApi().getState();
  const about = `EmbeddingGemma by Google · ${mb(model.bytes)}`;
  const action = (label: string, run: () => Promise<void>, variant: 'primary' | 'ghost' = 'ghost') => (
    <Button variant={variant} size="sm" onClick={() => void run()}>{label}</Button>
  );
  const terms = (
    <span className="setup-row__line">
      By downloading it you accept Google’s{' '}
      <button type="button" className="home-textlink" onClick={() => void openExternal(TERMS)}>Gemma Terms of Use</button> and{' '}
      <button type="button" className="home-textlink" onClick={() => void openExternal(PROHIBITED)}>Prohibited Use Policy</button>.
    </span>
  );
  switch (model.state) {
    case 'ready': return <SettingRow lead={<StatusMark tone="ok" />} name={NAME} about={about}><State>Ready</State>{action('Remove', remove)}</SettingRow>;
    case 'downloading': return (
      <SettingRow lead={<StatusMark tone="busy" />} name={NAME} about={about} extra={<SettingBar label={NAME} progress={model.progress} />}>
        <State>{Math.floor(model.progress * 100)}%</State>{action('Stop', stop)}
      </SettingRow>
    );
    case 'failed': return (
      <SettingRow lead={<StatusMark tone="todo" />} name={NAME} about={`Couldn’t get it: ${model.message}`}>
        {action('Try again', download)}{action('Remove', remove)}
      </SettingRow>
    );
    case 'missing': return model.have > 0 ? (
      <SettingRow lead={<StatusMark tone="idle" />} name={NAME} about={`${about} · stopped at ${mb(model.have)}`} extra={terms}>
        {action('Resume', download, 'primary')}{action('Remove', remove)}
      </SettingRow>
    ) : (
      <SettingRow lead={<StatusMark tone="idle" />} name={NAME} about={about} extra={terms}>{action('Download', download, 'primary')}</SettingRow>
    );
    case 'unavailable': return <SettingRow lead={<StatusMark tone="idle" />} name={NAME} about="Not available on this computer" />;
  }
}

/** The index's row: how much of the notes the model has read, and how much room that takes. */
function IndexRow(): ReactElement {
  const size = useMeaningSelector((s) => s.size);
  const waiting = useMeaningSelector((s) => s.waiting);
  const { rebuild } = useMeaningStoreApi().getState();
  const total = Math.max(size.notes, waiting);
  const read = total - waiting;
  return waiting > 0 ? (
    <SettingRow lead={<StatusMark tone="busy" />} name="Your notes" about="Read while you are not typing, recording or dictating. Search works with what is read so far"
      extra={<SettingBar label="Your notes" progress={read / total} />}>
      <State>{`${read} of ${total}`}</State>
    </SettingRow>
  ) : (
    <SettingRow lead={<StatusMark tone="ok" />} name="Your notes" about={`${size.notes} read · ${size.bytes < 1e6 ? 'under 1 MB' : mb(size.bytes)} on this computer, never synced`}>
      <Button variant="ghost" size="sm" onClick={() => void rebuild()}>Read again</Button>
    </SettingRow>
  );
}

/** Settings › AI: search by meaning (docs/search-by-meaning.md), off until its model is downloaded. */
export function MeaningSettings(): ReactElement | null {
  const model = useMeaningSelector((s) => s.model);
  const error = useMeaningSelector((s) => s.error);
  if (!model) return null;
  return (
    <>
      <h3 className="settings__sub">Search by meaning</h3>
      <p className="settings__text">
        Find notes that say it in other words, or in another language: searching for “retreat” finds the note about the
        offsite. Used by search, Ask your notes and Related notes. A small model reads your notes on this computer;
        nothing leaves it.
      </p>
      <ul className="setup-list">
        <ModelRow model={model} />
        {model.state === 'ready' ? <IndexRow /> : null}
      </ul>
      {error ? <p className="settings__error" role="alert">{error}</p> : null}
    </>
  );
}
