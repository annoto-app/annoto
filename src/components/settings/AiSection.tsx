import type { ReactElement } from 'react';
import { ConnectAiSettings } from '../home/ConnectAiPanel';
import { AiChanges } from '../ai-changes/AiChanges';
import { useAiChanges } from '../ai-changes/useAiChanges';
import { MeaningSettings } from '../meaning/MeaningSettings';

/** AI: connecting an AI client, what the connected ones changed in the notes, and search by meaning. */
export function AiSection(): ReactElement {
  const changes = useAiChanges();
  return <><ConnectAiSettings newestChange={changes?.[0]} /><AiChanges changes={changes} /><MeaningSettings /></>;
}
