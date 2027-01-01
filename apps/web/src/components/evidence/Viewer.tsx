'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Spot, Spots } from './spots';
import { Stage, type Mark, type Picture, type StageHandle } from './Stage';
import type { Shape } from './threads';
import { TxLink } from './TxLink';
import { useCover } from './useCover';
import { calm } from './useMoves';
import { dotsIn, type Seen } from './view';
import { WalletChip } from './WalletChip';

/** The side by side layout in evidence.css goes by the same question. */
const LYING = '(orientation: landscape)';

/** The drawing over the whole screen: drag it, zoom it, open the wallets it names and follow the money. */
export function Viewer({
  pictures,
  seen,
  spots: named,
  more,
  other,
  apart,
  hint = 'Drag to move, pinch or scroll to zoom. Open a wallet to see its address and its payments.',
  verdict,
  onClose,
}: Spots & {
  pictures: Record<Shape, Picture>;
  /** How it stood on the page, and which of the two drawings that was. */
  seen: Seen & { shape: Shape };
  /** Brings what the other dots say. Until it has, or if it can't, they all say the same. */
  more?: () => Promise<Spot[]>;
  verdict: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<StageHandle>(null);
  const card = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<Shape>(() => (matchMedia(LYING).matches ? 'wide' : 'tall'));
  const [picked, setPicked] = useState<Mark | null>(null);
  /** Turned over, the other drawing has its dots in other places, and shows all of itself first. */
  const [turned, setTurned] = useState(false);
  const [rest, setRest] = useState<Spot[]>([]);
  const spots = useMemo(() => [...named, ...rest], [named, rest]);
  const picture = pictures[shape];

  useCover(dialog);
  useEffect(() => {
    more?.().then(setRest, () => {});
  }, [more]);
  useEffect(() => {
    dialog.current!.showModal();
    // Not on the first button, which would open with a ring around it.
    dialog.current!.focus();
    const lying = matchMedia(LYING);
    const turn = () => {
      setShape(lying.matches ? 'wide' : 'tall');
      setPicked(null);
      setTurned(true);
    };
    lying.addEventListener('change', turn);
    return () => lying.removeEventListener('change', turn);
  }, []);

  const start = useMemo((): Seen | null => {
    if (turned) return null;
    return { size: seen.size, at: (seen.shape === shape ? seen.at : undefined) ?? picture.start };
  }, [seen, shape, turned, picture]);

  const marks = useMemo((): Mark[] => {
    const named = spots.map((spot) => ({ at: spot.at[shape], size: spot.size[shape], half: spot.half?.[shape], spot }));
    const taken = new Set(named.map((m) => m.at.join()));
    const unnamed = dotsIn(picture.inside).filter((at) => !taken.has(at.join()));
    return [...named, ...unnamed.map((at) => ({ at, size: shape === 'wide' ? 2.7 : 1.9 }))];
  }, [spots, shape, picture]);

  // On a phone the wallets stand in one row, and the one the money led to comes to its middle.
  useEffect(() => {
    const [row, open] = [strip.current!, strip.current!.querySelector<HTMLElement>('[aria-pressed="true"]')];
    if (open) row.scrollTo({ left: open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' });
  }, [picked]);

  const pick = (mark: Mark | null) => {
    setPicked(mark);
    // The card scrolls in a tall window, the whole side in a wide one.
    card.current!.scrollTo(0, 0);
    card.current!.parentElement!.scrollTo(0, 0);
  };
  const goTo = (id: string) => {
    const mark = marks.find((m) => m.spot?.id === id);
    if (!mark) return;
    pick(mark);
    stage.current!.goTo(mark);
  };

  const spot = picked?.spot;
  const unnamed = apart?.find((a) => a.at[shape].some((at) => at.join() === picked?.at.join()))?.text ?? other;
  const rows = [...new Set(named.map((s) => s.row))];

  return (
    <dialog className="lx" ref={dialog} tabIndex={-1} aria-label={verdict} onClose={onClose} onKeyDown={(e) => stage.current!.keys(e)}>
      <div className="lx-head">
        <p className="press-display">{verdict}</p>
        <button type="button" className="lx-close" onClick={() => dialog.current!.close()}>
          Close
        </button>
      </div>
      <Stage key={shape} ref={stage} picture={picture} shape={shape} seen={start} marks={marks} picked={picked} onPick={pick} />
      <div className="lx-side">
        <div className="lx-card" ref={card} aria-live="polite">
          {spot ? (
            <>
              <b>{spot.title}</b>
              <WalletChip value={spot.node.address} chain={spot.node.chain} digits={spot.node.digits} />
              {spot.lines.map((l) => (
                <p key={l.tx + l.amount}>
                  {l.before}{' '}
                  <TxLink hash={l.tx} chain={spot.node.chain}>
                    {l.amount}
                  </TxLink>{' '}
                  {l.after}
                </p>
              ))}
              {spot.text && <p>{spot.text}</p>}
              {spot.next && spots.some((s) => s.id === spot.next!.id) && (
                <div className="lx-on">
                  <button type="button" className="lx-next" onClick={() => goTo(spot.next!.id)}>
                    {spot.next.text}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p>{picked ? unnamed : hint}</p>
          )}
        </div>
        <div className="lx-rows" ref={strip}>
          {rows.map((row) => (
            <div key={row ?? ''} className={row ? 'lx-row lx-row--numbers' : 'lx-row'} role="group" aria-label={row}>
              {row && <span>{row}</span>}
              {named
                .filter((s) => s.row === row)
                .map((s) => (
                  <button key={s.id} type="button" aria-label={row && s.title} aria-pressed={s === spot} onClick={() => goTo(s.id)}>
                    {s.button}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
