import type { ReactNode } from 'react';
import { OG_FONT } from './fonts';
import { stampLines, type AgentCardModel, type CardTone, type DecodeCardModel, type ReportCardModel } from './model';

/**
 * The share cards, drawn for satori (next/og): black ground, bone text, one
 * red thread, and the answer as one large word. Satori lays out with flexbox only, so every
 * element with more than one child sets display: flex.
 */

export const OG_SIZE = {
  /** The site-wide default card (og:image on pages without their own). */
  default: { width: 1200, height: 630 },
  /** Report and decode cards: X's large-image ratio. */
  wide: { width: 1200, height: 675 },
} as const;

const PAPER = '#0a0a0a';
const INK = '#ece5d8';
const INK_SOFT = '#b9af9e';
const RULE_STRONG = '#453e34';
const THREAD = '#c5212c';
const OXBLOOD = '#ec6a5e';

/** Stamp ink per answer: green for Pay, amber for Hold, soft ink when there's too little to judge. */
export const TONE_COLOR: Record<CardTone, string> = {
  pay: '#86b590',
  hold: '#d6a24e',
  unknown: INK_SOFT,
};

function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        backgroundColor: PAPER,
        color: INK,
        padding: '46px 64px 40px',
        fontFamily: OG_FONT.text,
      }}
    >
      {children}
    </div>
  );
}

function Thread() {
  return <div style={{ display: 'flex', width: '100%', height: 3, backgroundColor: THREAD }} />;
}

function Wordmark({ size }: { size: number }) {
  return (
    <div
      style={{
        display: 'flex',
        fontFamily: OG_FONT.display,
        fontWeight: 500,
        fontSize: size,
        letterSpacing: -0.4,
        color: INK,
        lineHeight: 1,
      }}
    >
      <span>ChainWard</span>
      <span style={{ color: OXBLOOD, fontStyle: 'italic' }}>.ai</span>
    </div>
  );
}

function Label({ children, color = INK_SOFT, size = 24 }: { children: ReactNode; color?: string; size?: number }) {
  return <span style={{ fontFamily: OG_FONT.text, fontSize: size, color }}>{children}</span>;
}

function Masthead({ label }: { label: string }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
      }}
    >
      <Thread />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          marginTop: 22,
        }}
      >
        <Wordmark size={40} />
        <Label>{label}</Label>
      </div>
    </div>
  );
}

/** The space between masthead and footer, with the content centred in it. */
function Body({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        flex: 1,
        width: '100%',
        paddingBottom: 8,
      }}
    >
      {children}
    </div>
  );
}

function Footer({ left, right, rightSize = 26 }: { left?: string; right: string; rightSize?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
      <div style={{ display: 'flex', width: '100%', height: 2, backgroundColor: RULE_STRONG }} />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: left ? 'space-between' : 'flex-end',
          width: '100%',
          marginTop: 18,
        }}
      >
        {left && <Label>{left}</Label>}
        <span style={{ fontFamily: OG_FONT.mono, fontWeight: 700, fontSize: rightSize, color: INK }}>{right}</span>
      </div>
    </div>
  );
}

/** The answer as one large word, or two lines when it is long. */
function Answer({ word, color, size = 'large', sub }: { word: string; color: string; size?: 'large' | 'small'; sub?: string }) {
  const small = size === 'small';
  const lines = small ? [word] : stampLines(word);
  const longest = Math.max(...lines.map((l) => l.length));
  // The display face advances about half an em: fit the longest line to 360px.
  const fontSize = small ? 64 : Math.min(150, Math.floor(360 / (longest * 0.52)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', color, ...(small ? {} : { width: 360 }) }}>
      {lines.map((line) => (
        <span key={line} style={{ ...HEADLINE, fontSize, letterSpacing: -fontSize * 0.02, lineHeight: 1 }}>
          {line}
        </span>
      ))}
      {sub && <span style={{ fontFamily: OG_FONT.text, fontSize: 24, marginTop: 14, color: INK_SOFT }}>{sub}</span>}
    </div>
  );
}

const HEADLINE = {
  fontFamily: OG_FONT.display,
  fontWeight: 500,
  letterSpacing: -0.6,
} as const;

/** The site-wide card: what ChainWard does, in one breath. */
export function DefaultCard() {
  return (
    <Frame>
      <Masthead label="Base · BNB Chain" />
      <Body>
        <span style={{ ...HEADLINE, fontSize: 68, lineHeight: 1.08 }}>About to pay or hire an AI agent?</span>
        <span style={{ ...HEADLINE, fontSize: 68, lineHeight: 1.08 }}>Paste its address first.</span>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            marginTop: 38,
          }}
        >
          <span style={{ ...HEADLINE, fontStyle: 'italic', fontSize: 48, color: OXBLOOD }}>Pay or Hold, and why. Free.</span>
          <div style={{ display: 'flex', alignItems: 'center', marginRight: 12 }}>
            <Answer word="Pay" color={TONE_COLOR.pay} size="small" />
            <div style={{ display: 'flex', marginLeft: 22 }}>
              <Answer word="Hold" color={TONE_COLOR.hold} size="small" />
            </div>
          </div>
        </div>
      </Body>
      <Footer right="chainward.ai" rightSize={24} />
    </Frame>
  );
}

/**
 * The home page's card, in the home page's own look: the question, and the rings that 18,862 wallets
 * fall into. The picture is the page's own (scripts/story/og-rings.jpg).
 */
export function HomeCard({ picture }: { picture: string }) {
  const words = { fontFamily: OG_FONT.homeText, fontWeight: 300 } as const;
  return (
    <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', backgroundColor: '#0c0c14' }}>
      <img alt="" src={picture} width={1200} height={630} style={{ position: 'absolute', left: 0, top: 0 }} />
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          width: '100%',
          height: '100%',
          backgroundImage: 'linear-gradient(90deg, #0c0c14 48%, rgba(12,12,20,0) 76%)',
        }}
      />
      <div style={{ ...words, display: 'flex', alignItems: 'center', gap: 14, position: 'absolute', left: 60, top: 50 }}>
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
          <path d="M19.2 7.1A8.8 8.8 0 1 0 19.2 16.9" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="20.6" cy="12" r="1.9" fill="#6fb1ff" />
        </svg>
        <span style={{ fontSize: 34, color: '#fff' }}>ChainWard</span>
      </div>
      <div style={{ ...words, display: 'flex', flexDirection: 'column', position: 'absolute', left: 58, top: 152 }}>
        {['How many of', 'your winners are', 'the same person?'].map((line) => (
          <span key={line} style={{ fontSize: 88, lineHeight: 1.05, letterSpacing: -3, color: '#fff' }}>
            {line}
          </span>
        ))}
      </div>
      <div style={{ ...words, display: 'flex', flexDirection: 'column', position: 'absolute', left: 60, top: 476 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', fontSize: 34, color: '#ff8fb7' }}>
          <span style={{ fontFamily: OG_FONT.homeNumber, letterSpacing: -1.5 }}>18,862</span>
          <span style={{ marginLeft: 10 }}>of 19,900 wallets</span>
        </div>
        <span style={{ fontSize: 34, color: '#ff8fb7' }}>were paying each other.</span>
      </div>
    </div>
  );
}

/** /screen's card: the page a program gets back, lying on black. People see it in a chat before they see the site. */
export function ScreenCard({ rows }: { rows: { wallets: string; found: string; tone: 'hold' | 'look' | 'pay' }[] }) {
  const ink = '#191511';
  const count = { hold: '#a8161f', look: '#7a4c00', pay: '#2f6b3d' } as const;
  return (
    <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', backgroundColor: PAPER, color: INK }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 330, width: 1200, height: 3, backgroundColor: THREAD }} />
      <div style={{ display: 'flex', position: 'absolute', left: 60, top: 52 }}>
        <Wordmark size={36} />
      </div>
      <span style={{ ...HEADLINE, position: 'absolute', left: 58, top: 232, fontSize: 70, lineHeight: 1.02, letterSpacing: -1.8 }}>
        Send the list.
      </span>
      <span style={{ ...HEADLINE, position: 'absolute', left: 58, top: 352, fontSize: 70, lineHeight: 1.02, letterSpacing: -1.8 }}>
        Get your page.
      </span>
      <span style={{ fontFamily: OG_FONT.text, position: 'absolute', left: 60, top: 540, fontSize: 30, color: INK_SOFT }}>
        The first one is free.
      </span>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          position: 'absolute',
          left: 556,
          top: 46,
          width: 584,
          height: 538,
          padding: '34px 40px 0',
          backgroundColor: '#e9e0cf',
          color: ink,
          transform: 'rotate(1.4deg)',
        }}
      >
        <span style={{ ...HEADLINE, fontSize: 104, lineHeight: 1, letterSpacing: -3, color: count.hold }}>18,862</span>
        <span style={{ ...HEADLINE, fontSize: 40, lineHeight: 1.1, marginTop: 6 }}>of 19,900 wallets were paying each other.</span>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 24 }}>
          {rows.map((r) => (
            <div key={r.wallets} style={{ display: 'flex', alignItems: 'center', borderTop: '2px solid #c9bda6', padding: '16px 0 18px' }}>
              <span style={{ ...HEADLINE, width: 172, fontSize: 46, lineHeight: 1, color: count[r.tone] }}>{r.wallets}</span>
              <span style={{ fontFamily: OG_FONT.text, fontSize: 31, lineHeight: 1.15 }}>{r.found}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A report's card: the answer stamp, what it means, and the one reason. */
export function ReportCard({ card }: { card: ReportCardModel }) {
  if (card.kind === 'ask') return <AskCard short={card.short} chainName={card.chainName} />;
  return (
    <Frame>
      <Masthead label={`Free check · ${card.chainName}`} />
      <Body>
        <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
          <div style={{ display: 'flex', marginRight: 46 }}>
            <Answer word={card.word} color={TONE_COLOR[card.tone]} sub="Verdict · on-chain" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
            <span style={{ fontFamily: OG_FONT.mono, fontWeight: 500, fontSize: 25, color: INK_SOFT }}>
              {`Should you pay ${card.short}?`}
            </span>
            <span style={{ ...HEADLINE, fontSize: 50, lineHeight: 1.1, marginTop: 14, textWrap: 'balance' }}>
              {card.headline}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', marginTop: 44 }}>
          <Label color={OXBLOOD}>
            Why
          </Label>
          <span style={{ fontFamily: OG_FONT.text, fontWeight: 400, fontSize: 33, lineHeight: 1.3, marginTop: 8 }}>
            {card.reason}
          </span>
        </div>
      </Body>
      <Footer left={card.footnote} right="chainward.ai" />
    </Frame>
  );
}

/** No answer to show yet (no report, or one filed before verdicts): ask the question. */
function AskCard({ short, chainName }: { short: string; chainName: string }) {
  return (
    <Frame>
      <Masthead label={`Free check · ${chainName}`} />
      <Body>
        <span style={{ ...HEADLINE, fontSize: 84, lineHeight: 1.05, letterSpacing: -1 }}>Should you pay</span>
        <span style={{ fontFamily: OG_FONT.mono, fontWeight: 500, fontSize: 76, lineHeight: 1.15, letterSpacing: -1 }}>
          {`${short}?`}
        </span>
        <span style={{ ...HEADLINE, fontStyle: 'italic', fontSize: 44, color: OXBLOOD, marginTop: 30 }}>
          Free check: Pay or Hold, and why.
        </span>
      </Body>
      <Footer left="From its on-chain history" right="chainward.ai" />
    </Frame>
  );
}

/** A decode's card: headline, subtitle, date. */
export function DecodeCard({ card }: { card: DecodeCardModel }) {
  return (
    <Frame>
      <Masthead label={`Decode · ${card.dateLabel}`} />
      <Body>
        <span
          style={{
            ...HEADLINE,
            fontSize: card.titleSize,
            lineHeight: 1.08,
            letterSpacing: -card.titleSize / 80,
            textWrap: 'balance',
          }}
        >
          {card.title}
        </span>
        {card.subtitle && (
          <span
            style={{
              fontFamily: OG_FONT.text,
              fontWeight: 400,
              fontSize: 29,
              lineHeight: 1.35,
              color: INK_SOFT,
              marginTop: 26,
              textWrap: 'balance',
            }}
          >
            {card.subtitle}
          </span>
        )}
      </Body>
      <Footer left="Read from the chain" right={card.url} rightSize={22} />
    </Frame>
  );
}

/** An observatory agent's card: should you pay it, by name, and where to find out. */
export function AgentCard({ card }: { card: AgentCardModel }) {
  const size = card.name.length <= 18 ? 84 : card.name.length <= 28 ? 70 : 58;
  return (
    <Frame>
      <Masthead label="Agent file · Base" />
      <Body>
        <span style={{ ...HEADLINE, fontSize: 52, lineHeight: 1.1, color: INK_SOFT }}>Should you pay</span>
        <span style={{ ...HEADLINE, fontSize: size, lineHeight: 1.06, letterSpacing: -size / 80, textWrap: 'balance' }}>
          {`${card.name}?`}
        </span>
        <span style={{ fontFamily: OG_FONT.mono, fontWeight: 500, fontSize: 26, color: INK_SOFT, marginTop: 18 }}>
          {card.short}
        </span>
        <span style={{ ...HEADLINE, fontStyle: 'italic', fontSize: 42, color: OXBLOOD, marginTop: 30 }}>
          Free check: Pay or Hold, and why.
        </span>
      </Body>
      <Footer left="From its on-chain history" right={card.url} rightSize={22} />
    </Frame>
  );
}
