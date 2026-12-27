import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { AppLogo } from '../ui/AppLogo';
import { Button } from '../ui/Button';
import { Dialog, useDialog } from '../ui/Dialog';
import { parseInline } from '../../lib/editor/markdown/parseMarkdown';
import { formatDayLong } from '../../lib/date/day';
import { openExternal } from '../../lib/openExternal';
import { loadReleases, releasesSince, type Release } from '../../lib/updates/changelog';
import { APP_VERSION, type News } from '../../lib/updates/news';
import type { ProseMirrorJSON } from '../../types/domain';
import { UpdateArrival, UpdateRings } from './UpdateScene';
import { foldInto } from './fold';

const KINDS: Record<string, string> = { Added: 'New' };

/** A run of text with its marks. Links open in the browser and are never the first thing in focus. */
function run(node: ProseMirrorJSON): ReactNode {
  return (node.marks ?? []).reduceRight<ReactNode>((inner, mark) => {
    if (mark.type === 'bold') return <strong>{inner}</strong>;
    if (mark.type === 'italic') return <em>{inner}</em>;
    if (mark.type === 'code') return <code>{inner}</code>;
    if (mark.type !== 'link') return inner;
    const href = String(mark.attrs?.href);
    return <a href={href} data-no-autofocus="" onClick={(e) => { e.preventDefault(); openExternal(href); }}>{inner}</a>;
  }, node.text ?? '');
}

function Inline({ text }: { text: string }): ReactElement {
  return <>{parseInline(text).map((node, i) => <Fragment key={i}>{run(node)}</Fragment>)}</>;
}

function Notes({ release }: { release: Release }): ReactElement {
  return (
    <>
      {release.intro.map((p) => <p key={p} className="news__intro"><Inline text={p} /></p>)}
      {release.groups.map((g) => (
        <section key={g.kind} className={`news__group news__group--${g.kind.toLowerCase()}`}>
          <h3 className="news__kind">{KINDS[g.kind] ?? g.kind}</h3>
          <ul>{g.items.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>
        </section>
      ))}
    </>
  );
}

export interface WhatsNewProps extends News {
  onClose: () => void;
}

/**
 * What changed in this version, and in the ones skipped on the way to it. After an update the window opens on the
 * update's colour, which folds into this dialog's header.
 */
export function WhatsNew({ from, arriving, onClose }: WhatsNewProps): ReactElement | null {
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [covered, setCovered] = useState(arriving);
  const cover = useRef<HTMLDivElement>(null);
  const control = useDialog(onClose);
  const giveUp = useRef(onClose);
  useEffect(() => { giveUp.current = onClose; });

  useEffect(() => {
    let live = true;
    loadReleases().then((all) => {
      if (!live) return;
      const news = releasesSince(all, from, APP_VERSION);
      if (news.length > 0) setReleases(news);
      else giveUp.current();
    }).catch((e: unknown) => {
      console.warn('Could not read the changelog:', e);
      if (live) giveUp.current();
    });
    return () => { live = false; };
  }, [from]);

  const shown = releases !== null;
  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>('.news .an-dialog__head');
    if (!shown || !covered || !cover.current || !header) return undefined;
    return foldInto(cover.current, header, () => setCovered(false));
  }, [shown, covered]);

  const [latest, ...older] = releases ?? [];
  return (
    <>
      {covered ? <UpdateArrival ref={cover} /> : null}
      {latest ? (
        <Dialog
          control={control}
          title={`What's new in Annoto ${latest.version}`}
          icon={<><UpdateRings /><AppLogo /></>}
          className={arriving ? 'news news--arriving' : 'news'}
          footer={<Button onClick={control.close}>Continue</Button>}
        >
          <div className="news__notes" tabIndex={0} role="region" aria-label="Changes">
            <Notes release={latest} />
            {older.map((release) => (
              <details key={release.version} className="news__older">
                <summary data-no-autofocus="">{release.version} <span>{formatDayLong(release.date)}</span></summary>
                <Notes release={release} />
              </details>
            ))}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
