import { useState, type ReactElement } from 'react';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { suggestMute } from '../../lib/feed/mutes';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { declineMute, declinedMutes } from '../../lib/home/prefs';
import { Button } from '../ui/Button';

/** After a second Not relevant for the same person in the same source: offers to hide everything from them there. */
export function MuteOffer({ now }: { now: Date }): ReactElement | null {
  const mutes = useFeedSelector((s) => s.mutes);
  const feed = useFeedStoreApi();
  const [declined, setDeclined] = useState(declinedMutes);
  const offer = suggestMute(mutes, declined, now);
  if (!offer) return null;
  const first = offer.who.split(' ')[0];
  const source = sourceLabel(offer.source);
  const decline = () => {
    declineMute(offer);
    setDeclined(declinedMutes());
  };
  return (
    <p className="home-offer">
      <span>You marked {offer.times} rows from {offer.who} Not relevant.</span>
      <Button variant="secondary" size="sm" onClick={() => void feed.getState().mutePerson(offer.who, offer.source, offer.title)}>Mute {first} in {source}</Button>
      <Button variant="ghost" size="sm" onClick={decline}>No, keep them</Button>
    </p>
  );
}
