/**
 * Who runs ChainWard and what it keeps. Every line describes what the code does
 * today, so a change to the form or what the API keeps of it, the analytics proxy (app/a), sign-in, the
 * payment routes, the quick look at a list (packages/decode/src/payout-look.ts) or the companies
 * behind the list check has to change this page too.
 */

import type { Metadata } from 'next';
import { PressShell, Masthead, Colophon } from '@/components/press';
import { SITE_URL } from '@/lib/siteCopy';

const TITLE = 'Privacy';
const DESCRIPTION = 'Who runs ChainWard, what it keeps when you use it, and how to get it deleted.';
const CONTACT = 'hello@chainward.ai';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/privacy` },
};

export default function PrivacyPage() {
  return (
    <PressShell>
      <div className="press-wrap">
        <Masthead />
        <article className="da">
          <header className="da-header da-header--rule">
            <h1 className="da-title press-display">{TITLE}</h1>
            <p className="da-sub">What we keep, who else handles it, and how to get it deleted.</p>
          </header>
          <div className="da-body press-measure">
            <div className="decode-prose">
              <p>
                ChainWard is run by one person, Marley. For anything on this page, write to{' '}
                <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
              </p>

              <h2>If you ask us to check a project or a list</h2>
              <ul>
                <li>
                  The form sends your project&apos;s name, your contact and what you asked for to a private channel on
                  Discord. We also keep a copy in our own database for a year, so no request gets lost.
                </li>
                <li>
                  We use your list to check it for you. We don&apos;t publish or sell your project&apos;s name, your list
                  or what we find, and the results go only to you. The companies whose tools we use are named below.
                </li>
                <li>
                  To check a wallet we look it up on blockchain servers, some public, some from a company called Alchemy.
                  They see the address, not your name or your project.
                </li>
                <li>
                  Some companies handle this because we work with their tools: Apple for email, Discord for the form, X
                  or Telegram if you write to us there, Alchemy for looking up wallets, and Anthropic, whose AI model
                  Claude helps with the analysis and the writing.
                </li>
              </ul>

              <h2>How we look after your list</h2>
              <ul>
                <li>
                  You send it by email or message. The form only takes a name and a contact, so the list is never kept
                  on this website. Your AI assistant can send us one too, for a quick look: see below.
                </li>
                <li>We work on it on our own computers. The one that keeps the files has an encrypted disk.</li>
                <li>
                  Public wallet addresses are all we need. Please don&apos;t send keys, passwords, or your users&apos;
                  names and email addresses.
                </li>
              </ul>

              <h2>If your AI assistant sends us a list</h2>
              <ul>
                <li>
                  Our tool for AI assistants (MCP) can take a quick look at a payout list. The wallets and amounts go to
                  our server, which looks the wallets up on the blockchain servers named above.
                </li>
                <li>
                  We don&apos;t publish any of it. The list is deleted once it is read, and the answer after a day. A
                  copy can stay in our own backup. We are told that a list came in and how many wallets were on it, not
                  which ones.
                </li>
                <li>What you give your assistant is also seen by the company that runs it.</li>
              </ul>

              <h2>If you check a single address on this site</h2>
              <p>
                The result is public. It gets its own page and can show up under recent reports. The page doesn&apos;t
                say who asked.
              </p>

              <h2>If you connect a wallet, order or pay</h2>
              <ul>
                <li>
                  We store your public wallet address and what you give us: the address you want looked at, your contact,
                  your notes, and where to send alerts.
                </li>
                <li>
                  For a payment we store the transaction, the paying wallet and the amount. Automatic (x402) payments go
                  through an outside payment service that puts them on the blockchain.
                </li>
                <li>Signing in sets one cookie, which lasts seven days. We never see your private key.</li>
                <li>Your own browser remembers a payment in progress, so a refresh doesn&apos;t lose it.</li>
              </ul>

              <h2>When you visit</h2>
              <ul>
                <li>
                  We count visits with our own copy of Umami, which sets no cookies. It keeps the pages you open, the
                  site you came from, your browser, device and language, and roughly where you are, down to the city. It
                  uses your IP address to work that out and doesn&apos;t store it. We count that a form was sent, never
                  what was typed.
                </li>
                <li>
                  Cloudflare sits in front of the site and sees your IP address. We use that address to limit how often
                  one visitor can call the site, and if someone goes looking for private files we log it and can block
                  it.
                </li>
                <li>No ads, no trackers from other companies, and we don&apos;t sell data.</li>
              </ul>

              <h2>Getting it deleted</h2>
              <p>
                Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and we will delete what we hold about you. A copy
                stays in our own backup. What is on a blockchain is public, and nobody can delete it.
              </p>

              <p>Last changed December 30, 2026.</p>
            </div>
          </div>
        </article>
        <Colophon />
      </div>

      {/* The decode page's header styles (decodes/[slug]/page.tsx), which live inline there too. */}
      <style>{`
      `}</style>
    </PressShell>
  );
}
