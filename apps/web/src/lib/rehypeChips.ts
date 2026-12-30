import type { Hex } from './addressBook';
import { readExplorerLink } from './explorer';

/** The tag the article renderer draws as a wallet chip. */
export const CHIP_TAG = 'wallet-chip';

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

const text = (n: Node): string => n.value ?? n.children?.map(text).join('') ?? '';
const HEX = /^0x[0-9a-fA-F]*(?:…|\.{3})?[0-9a-fA-F]*$/;
const LEAVE = /^(pre|h[1-6])$/;

function chip(hex: Hex, href?: string): Node {
  return { type: 'element', tagName: CHIP_TAG, properties: { value: hex.value, kind: hex.kind, chain: hex.chain, digits: hex.digits, href }, children: [] };
}

/** Turns each address or transaction written as a link or as code into a chip. Links with words of their own stay links. */
export function rehypeChips(find: (written: string) => Hex | null) {
  const walk = (parent: Node): void => {
    parent.children = parent.children?.map((n) => {
      if (n.type !== 'element' || LEAVE.test(n.tagName!)) return n;
      if (n.tagName === 'a') {
        const href = String(n.properties?.href ?? '');
        const to = readExplorerLink(href);
        return to && HEX.test(text(n).trim()) ? chip({ ...to, digits: find(to.value)?.digits }, href) : n;
      }
      const hex = n.tagName === 'code' ? find(text(n)) : null;
      if (hex) return chip(hex);
      walk(n);
      return n;
    });
  };
  return () => (tree: unknown) => walk(tree as Node);
}
