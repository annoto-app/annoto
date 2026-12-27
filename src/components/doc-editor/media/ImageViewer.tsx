import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import { ChevronLeft, ChevronRight, X } from '../../../lib/icons/ui';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { play, slideFrom, slideTo } from '../../../lib/motion/motion';
import { Scrim } from '../../ui/Dialog';
import { IconButton } from '../../ui/IconButton';

interface Props {
  /** The image in the note it grows out of, and goes back to. */
  from: HTMLImageElement;
  onClose: () => void;
}

/** The note's images as they are on the page, in order: what the arrows go through. */
const imagesOf = (from: HTMLImageElement): HTMLImageElement[] =>
  [...(from.closest('.ProseMirror')?.querySelectorAll<HTMLImageElement>('img.media-image') ?? [from])];

/**
 * An image from a note, as large as the window allows. It grows out of its place in the note and goes back there, so
 * one never loses it. ← and → go through the note's images; a click (or the button) shows a large one at its actual
 * size; Esc, Space, Close or a click beside it put it back.
 */
export function ImageViewer({ from, onClose }: Props): ReactElement {
  const [images] = useState(() => imagesOf(from));
  const [at, setAt] = useState(() => Math.max(0, images.indexOf(from)));
  const [actual, setActual] = useState(false);
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  /** Where a zoom started: the image's place then, and the point clicked, as parts of its size. */
  const zoom = useRef<{ box: DOMRect; x: number; y: number } | null>(null);
  const shown = images[at];
  const { naturalWidth: width, naturalHeight: height } = shown;
  const name = shown.alt;

  useLayoutEffect(() => {
    if (picture.current) slideFrom(picture.current, from.getBoundingClientRect(), 'settle');
  }, [from]);

  // It is here, so it is not there: its place in the note stays empty until it is back.
  useLayoutEffect(() => {
    shown.classList.add('media-image--out');
    return () => shown.classList.remove('media-image--out');
  }, [shown]);

  useLayoutEffect(() => {
    const start = zoom.current;
    zoom.current = null;
    if (!start || !picture.current || !stage.current) return;
    const { clientWidth, clientHeight } = stage.current;
    const own = picture.current;
    stage.current.scrollTo(own.offsetLeft + own.offsetWidth * start.x - clientWidth / 2, own.offsetTop + own.offsetHeight * start.y - clientHeight / 2);
    slideFrom(own, start.box, 'move');
  }, [actual]);

  const leave = () => {
    if (closing) return;
    setClosing(true);
    shown.scrollIntoView({ block: 'nearest' });
    const run = picture.current && (slideTo(picture.current, shown.getBoundingClientRect(), 'move') ?? play(picture.current, [{ opacity: 1 }, { opacity: 0 }], 'exit', { fill: 'forwards' }));
    if (!run) { onClose(); return; }
    run.addEventListener('finish', onClose);
    run.addEventListener('cancel', onClose);
  };
  useFocusTrap(panel, { onEscape: leave, active: !closing });

  const go = (to: number) => {
    if (to < 0 || to >= images.length) return;
    setActual(false);
    setAt(to);
  };
  const toggleZoom = (x = 0.5, y = 0.5) => {
    zoom.current = { box: picture.current!.getBoundingClientRect(), x, y };
    setActual((a) => !a);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation(); // React hands it on to the note this is written in
    if (e.key === 'ArrowLeft') go(at - 1);
    else if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === ' ' && e.target === e.currentTarget) leave();
    else return;
    e.preventDefault();
  };
  const onImageClick = (e: MouseEvent<HTMLImageElement>) => {
    if (!larger) return;
    const box = e.currentTarget.getBoundingClientRect();
    toggleZoom((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  };
  // Room it does not have: worth a look at its actual size. The bars and the margins are the stylesheet's (viewer.css).
  const larger = width > window.innerWidth - 64 || height > window.innerHeight - 112;

  return (
    <Scrim className="viewer" closing={closing}>
      <div ref={panel} className="viewer__panel" role="dialog" aria-modal="true" aria-label={name ? `Image: ${name}` : 'Image'} tabIndex={-1} onKeyDown={onKeyDown} onContextMenu={(e) => e.stopPropagation()}>
        <div ref={stage} className={actual ? 'viewer__stage viewer__stage--actual' : 'viewer__stage'} onClick={(e) => { if (e.target === e.currentTarget) leave(); }}>
          <img ref={picture} className={larger ? 'viewer__image viewer__image--zooms' : 'viewer__image'} src={shown.src} alt={name} draggable={false}
            style={{ '--_w': `${width}px`, '--_ratio': width / height } as CSSProperties} onClick={onImageClick} />
        </div>
        <div className="viewer__top">
          {larger ? <IconButton solid label={actual ? 'Fit to window' : 'Actual size'} data-no-autofocus="" onClick={() => toggleZoom()}>{actual ? <ZoomOut /> : <ZoomIn />}</IconButton> : null}
          <IconButton solid label="Close" shortcut="Esc" data-no-autofocus="" onClick={leave}><X /></IconButton>
        </div>
        {name || images.length > 1 ? (
          <div className="viewer__foot">
            {images.length > 1 ? <IconButton label="Previous image" shortcut="←" size="sm" data-no-autofocus="" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft /></IconButton> : null}
            {name ? <span className="viewer__name">{name}</span> : null}
            {images.length > 1 ? <span className="viewer__count" role="status">{at + 1} of {images.length}</span> : null}
            {images.length > 1 ? <IconButton label="Next image" shortcut="→" size="sm" data-no-autofocus="" disabled={at === images.length - 1} onClick={() => go(at + 1)}><ChevronRight /></IconButton> : null}
          </div>
        ) : null}
      </div>
    </Scrim>
  );
}
