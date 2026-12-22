'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { track } from '@/lib/track';
import { ADDRESS_RE, carryAddress } from '../_check/carry';
import { CONTACT_EMAIL, invitedProgram, readContact, sendAsk } from './ask';
import './ask.css';

/** How far along the request is; the closing scene's scissors follow it. */
export type AskStage = 0 | 1 | 2 | 3;

/**
 * The one ask: which project is paying out, and where to answer. It opens with a single
 * field and asks for the contact once there is a project to check; at the end of the
 * home page both fields show. The words say "project", because "program" reads as a
 * smart contract to many people in crypto; the field keeps its old name in the API.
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
  const [website, setWebsite] = useState('');
  const [open, setOpen] = useState(both);
  const [error, setError] = useState<{ field: 'program' | 'wallet' | 'contact' | 'send'; text: string } | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [ready, setReady] = useState(false);
  const programRef = useRef<HTMLInputElement>(null);
  const contactRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => setReady(true), []);

  const named = program.trim().length >= 2;
  const stage: AskStage = state === 'done' ? 3 : named && readContact(contact) ? 2 : named ? 1 : 0;
  useEffect(() => onStage?.(stage), [stage, onStage]);
  useEffect(() => {
    if (state === 'done') doneRef.current?.focus();
  }, [state]);
  // A link we sent can name the program. The name leaves the address before analytics loads:
  // we count that an invited person came, never which program.
  useEffect(() => {
    if (placement !== 'hero' && placement !== 'screen') return;
    const name = invitedProgram(window.location.search);
    if (!name) return;
    setProgram((typed) => typed || name);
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
      setError({ field: 'program', text: 'Which project is it? Its name or website is enough.' });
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
    const where = readContact(contact);
    if (!where) {
      setError({ field: 'contact', text: 'Enter an email address or a Telegram name, so we can answer.' });
      contactRef.current?.focus();
      return;
    }
    setError(null);
    setState('sending');
    const result = await sendAsk({ program: program.trim(), contact: where, website });
    track(result.ok ? 'ask_sent' : 'ask_failed', { placement });
    if (result.ok) {
      setState('done');
    } else {
      setState('idle');
      setError({ field: 'send', text: result.message });
    }
  }

  if (state === 'done') {
    return (
      <div ref={doneRef} className="ask ask-done" role="status" tabIndex={-1}>
        <p className="ask-done-lead">Got it. We&apos;ll look at {program.trim()}.</p>
        <p>
          The answer goes to {contact.trim()}. Have the payout list ready? Send it to{' '}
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
          <label htmlFor={`${id}-program`}>Which project is paying out?</label>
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
          <div className="ask-field">
            <label htmlFor={`${id}-contact`}>Where should we write to you?</label>
            <input
              ref={contactRef}
              id={`${id}-contact`}
              name="contact"
              type="text"
              inputMode="email"
              value={contact}
              maxLength={254}
              placeholder="Email or Telegram"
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
        {/* Off until the page is ready: pressed earlier, the browser would reload and lose what was typed. */}
        <button type="submit" className="ask-go" disabled={!ready || state === 'sending'} aria-busy={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : open ? 'Send it' : 'Get a free check'}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} className="ask-error" role="alert">
          {error.text}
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
