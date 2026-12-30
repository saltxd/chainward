'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/track';
import { ADDRESS_RE, carryAddress } from '../_check/carry';
import { CONTACT_EMAIL, invitedProgram, readContact, sendAsk, type Network } from './ask';
import { getAsked, getInvited, getWish, onAsked, setAsked, setInvited, setWish, type Wish } from './asked';
import './ask.css';

const WISH_TEXT: Record<Wish, string> = {
  full: 'the full check',
  watch: 'watching the list after you pay',
};

/** How far along the request is; the closing scene's scissors follow it. */
export type AskStage = 0 | 1 | 2 | 3;

/**
 * The one ask: who is paying out, and where to answer. It opens with a single
 * field and asks for the contact once there is a project to check; at the end of the
 * home page both fields show. The label says "who", because a firm that pays traders isn't
 * a project, and "program" reads as a smart contract to many people in crypto; the field
 * keeps its old name in the API.
 */
export function AskForm({
  placement,
  onStage,
}: {
  placement: 'hero' | 'close' | 'screen' | 'decode';
  onStage?: (stage: AskStage) => void;
}) {
  const both = placement === 'close';
  const id = useId();
  const [program, setProgram] = useState('');
  const [contact, setContact] = useState('');
  const [on, setOn] = useState<Network | null>(null);
  const [website, setWebsite] = useState('');
  const [open, setOpen] = useState(both);
  const [error, setError] = useState<{ field: 'program' | 'wallet' | 'contact' | 'which' | 'send'; text: string } | null>(null);
  const [state, setState] = useState<'idle' | 'sending'>('idle');
  // Sent from either form on the page: the other one stops asking.
  const asked = useSyncExternalStore(onAsked, getAsked, () => null);
  const wish = useSyncExternalStore(onAsked, getWish, () => null);
  const mine = useRef(false);
  const [ready, setReady] = useState(false);
  const programRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);
  const whichRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => setReady(true), []);

  const named = program.trim().length >= 2;
  const reply = readContact(contact, on);
  // A bare name could be an email address half typed; one that starts with @ is a name.
  const which = readContact(contact) === 'which' && (contact.trim().startsWith('@') || on !== null || error?.field === 'which');
  const answerable = reply !== null && reply !== 'which';
  const stage: AskStage = asked ? 3 : named && answerable ? 2 : named ? 1 : 0;
  useEffect(() => onStage?.(stage), [stage, onStage]);
  useEffect(() => {
    if (asked && mine.current) doneRef.current?.focus();
  }, [asked]);
  // Leaving the page ends it: coming back, there is a form again.
  useEffect(() => () => {
    if (mine.current) setAsked(null);
  }, []);
  useEffect(() => {
    if (error?.field === 'which') whichRef.current?.focus();
  }, [error]);
  // A link we sent can name the program. The name leaves the address before analytics loads:
  // we count that an invited person came, never which program.
  useEffect(() => {
    if (placement === 'decode') return;
    const name = invitedProgram(window.location.search) || getInvited();
    if (!name) return;
    setProgram((typed) => typed || name);
    if (placement === 'close') return;
    setInvited(name);
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
    const later = setTimeout(() => track('ask_invited', { placement }), 4000);
    return () => clearTimeout(later);
  }, [placement]);
  const opened = useRef(both);
  useEffect(() => {
    if (open && !opened.current) {
      opened.current = true;
      contactRef.current?.focus();
    }
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === 'sending') return;
    if (!named) {
      setError({ field: 'program', text: 'Who is it? A name or website is enough.' });
      programRef.current?.focus();
      return;
    }
    // A lone address says the visitor wants one wallet looked up, or isn't sure what goes here.
    if (ADDRESS_RE.test(program.trim())) {
      setError({ field: 'wallet', text: 'That is one address. For a whole list, tell us the project instead.' });
      programRef.current?.focus();
      return;
    }
    if (!open) {
      setError(null);
      setOpen(true);
      track('ask_start', { placement });
      return;
    }
    if (!reply) {
      setError({ field: 'contact', text: 'Enter an email address, or your name on X or Telegram, so we can answer.' });
      contactRef.current?.focus();
      return;
    }
    if (reply === 'which') {
      setError({ field: 'which', text: 'Is that name on X or on Telegram? Pick one, so we write to the right person.' });
      return;
    }
    setError(null);
    setState('sending');
    const result = await sendAsk({ program: program.trim(), contact: reply.to, website, ...(wish && { about: wish }) });
    track(result.ok ? 'ask_sent' : 'ask_failed', { placement });
    setState('idle');
    if (result.ok) {
      mine.current = true;
      setAsked({ program: program.trim(), shown: reply.shown });
    } else {
      setError({ field: 'send', text: result.message });
    }
  }

  if (asked) {
    return (
      <div ref={doneRef} className="ask ask-done" role={mine.current ? 'status' : undefined} tabIndex={-1}>
        <p className="ask-done-lead">Got it. We&apos;ll look at {asked.program}.</p>
        <p>
          The answer goes to {asked.shown}. Have the payout list ready? Send it to{' '}
          <a href={`mailto:${CONTACT_EMAIL}?subject=Payout%20list`}>{CONTACT_EMAIL}</a>, one wallet per line, and
          you&apos;ll have the groups within 48 hours.
        </p>
      </div>
    );
  }

  return (
    <form
      className={`ask${both ? ' ask--both' : ''}`}
      onSubmit={submit}
      // Should the browser ever send this itself, the contact must not end up in the URL.
      method="post"
      noValidate
      aria-label="Ask for a free first check"
    >
      <noscript>
        <style>{'.ask-fields { display: none !important; }'}</style>
        <p className="ask-write">
          Write to <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>{CONTACT_EMAIL}</a> with the name of
          your project.
        </p>
      </noscript>
      <div className="ask-fields">
        <div className="ask-field">
          <label htmlFor={`${id}-program`}>Who is paying out?</label>
          <input
            ref={programRef}
            id={`${id}-program`}
            name="program"
            type="text"
            value={program}
            maxLength={200}
            placeholder="Name or website"
            autoComplete="organization"
            aria-invalid={error?.field === 'program' || error?.field === 'wallet' || undefined}
            aria-describedby={error?.field === 'program' || error?.field === 'wallet' ? `${id}-error` : undefined}
            onChange={(e) => {
              setProgram(e.target.value);
              if (error) setError(null);
            }}
          />
        </div>
        {open && (
          <div className={`ask-field${which ? ' ask-field--which' : ''}`}>
            <label htmlFor={`${id}-contact`}>Where should we write to you?</label>
            <input
              ref={contactRef}
              id={`${id}-contact`}
              name="contact"
              type="text"
              inputMode="email"
              value={contact}
              maxLength={254}
              placeholder="Email, X or Telegram"
              autoComplete="email"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={error?.field === 'contact' || undefined}
              aria-describedby={error?.field === 'contact' ? `${id}-error` : undefined}
              onChange={(e) => {
                setContact(e.target.value);
                if (error) setError(null);
              }}
            />
            {which && (
              <fieldset className="ask-which" aria-describedby={error?.field === 'which' ? `${id}-error` : undefined}>
                <legend>Is that name on X or on Telegram?</legend>
                {(['x', 'telegram'] as const).map((network) => (
                  <label key={network}>
                    <input
                      ref={network === 'x' ? whichRef : undefined}
                      type="radio"
                      name={`${id}-on`}
                      checked={on === network}
                      onChange={() => {
                        setOn(network);
                        if (error) setError(null);
                      }}
                    />
                    <span>{network === 'x' ? 'X' : 'Telegram'}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        )}
        {/* People never see this field; anything in it marks the request as a bot's. */}
        <div className="ask-trap" aria-hidden="true">
          <label htmlFor={`${id}-website`}>Website</label>
          <input
            id={`${id}-website`}
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        {/* Off until the page is ready: pressed earlier, the browser would reload and lose what was typed.
            On while it sends, so the keyboard keeps its place. */}
        <button type="submit" className="ask-go" disabled={!ready} aria-busy={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : open ? 'Send it' : 'Get a free check'}
        </button>
      </div>
      {wish && (
        <p className="ask-wish">
          We&apos;ll also write to you about {WISH_TEXT[wish]}.{' '}
          <button type="button" onClick={() => setWish(null)}>
            Leave that out
          </button>
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="ask-error" role="alert">
          <Linked text={error.text} />
          {error.field === 'wallet' && (
            <>
              {' '}
              <Link href="/check" onClick={() => carryAddress(program.trim())}>
                Check just this one, free
              </Link>
            </>
          )}
        </p>
      )}
    </form>
  );
}

/** The message with our address in it as a link. */
function Linked({ text }: { text: string }) {
  const [before, after] = text.split(CONTACT_EMAIL);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <a href={`mailto:${CONTACT_EMAIL}?subject=Free%20first%20check`}>{CONTACT_EMAIL}</a>
      {after}
    </>
  );
}
