import { EXPLORERS, readExplorerLink, shortHex, type ExplorerChain, type HexKind } from './explorer';

export interface Hex {
  value: string;
  kind: HexKind;
  /** Unknown when the text never says which chain it is on. */
  chain?: ExplorerChain;
  /** How many digits a side it takes to tell it from every other one in the article. Four unless said. */
  digits?: number;
}

const LINK = /https:\/\/[a-z0-9.-]+\/(?:address|tx)\/0x[0-9a-fA-F]+/g;
const FULL = /0x(?:[0-9a-fA-F]{64}|[0-9a-fA-F]{40})(?![0-9a-fA-F])/g;
const WRITTEN = /^(0x[0-9a-fA-F]*)(?:(?:…|\.{3})([0-9a-fA-F]*))?$/;
/** Fewer digits than this could be any address, and a bare start needs more: it may be something else. */
const MIN_DIGITS = 6;
const MIN_START = 8;

/**
 * Every address and transaction an article spells out in full, so that a shortened one in the
 * same article can be opened and copied too.
 */
export function addressBook(markdown: string, articleChain?: ExplorerChain): (written: string) => Hex | null {
  const links = [...markdown.matchAll(LINK)].flatMap(([url]) => readExplorerLink(url) ?? []);
  const cited = new Set(links.map((l) => l.chain));
  // One chain throughout: an address without a link is on it as well.
  const only = articleChain ?? (cited.size === 1 ? [...cited][0] : undefined);

  const book = new Map<string, Hex>();
  for (const l of links) book.set(l.value.toLowerCase(), l);
  for (const [value] of markdown.matchAll(FULL)) {
    if (!book.has(value.toLowerCase())) book.set(value.toLowerCase(), { value, kind: value.length === 66 ? 'tx' : 'address', chain: only });
  }
  // A look-alike shares the usual four digits a side. Shortened the same way, the two would read as one.
  for (const [value, hex] of book) {
    const alike = (digits: number) => [...book.keys()].some((v) => v !== value && shortHex(v, digits) === shortHex(value, digits));
    let digits = 4;
    while (digits < 16 && alike(digits)) digits += 2;
    if (digits > 4) book.set(value, { ...hex, digits });
  }

  return (written) => {
    const m = written.trim().match(WRITTEN);
    if (!m) return null;
    const [head, tail] = [m[1]!.toLowerCase(), (m[2] ?? '').toLowerCase()];
    const whole = book.get(head);
    if (whole && !tail) return whole;
    if (head.length - 2 + tail.length < (tail ? MIN_DIGITS : MIN_START)) return null;
    const fits = [...book].filter(([v]) => v.startsWith(head) && v.endsWith(tail));
    // Look-alike addresses share both ends, so two fits means we can't say which one is meant.
    return fits.length === 1 ? fits[0]![1] : null;
  };
}

export function isExplorerChain(value: unknown): value is ExplorerChain {
  return typeof value === 'string' && Object.hasOwn(EXPLORERS, value);
}
