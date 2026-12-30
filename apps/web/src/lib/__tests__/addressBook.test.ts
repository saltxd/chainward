import { describe, expect, it } from 'vitest';
import { addressBook } from '../addressBook';
import { explorerUrl, readExplorerLink, shortHex } from '../explorer';
import { getAllDecodes, getDecodeBySlug } from '../decodes';

const A = '0x1111aaaabbbbccccddddeeeeffff000011112222';
const TWIN = '0x1111ffffbbbbccccddddeeeeffff000099992222';
const TX = `0x${'ab'.repeat(32)}`;

describe('explorer links', () => {
  it('reads the chain and the address out of a link, and leaves other links alone', () => {
    expect(readExplorerLink(`https://bscscan.com/address/${A}#code`)).toEqual({ chain: 'bsc', kind: 'address', value: A });
    expect(readExplorerLink(`https://basescan.org/tx/${TX}`)).toEqual({ chain: 'base', kind: 'tx', value: TX });
    for (const href of [`https://basescan.org/address/${TX}`, `https://basescan.org.evil.example/address/${A}`, 'https://chainward.ai/screen', '/check']) {
      expect(readExplorerLink(href), href).toBeNull();
    }
  });

  it('points at the right explorer, or at one that searches every chain', () => {
    expect(explorerUrl('address', A, 'bsc')).toBe(`https://bscscan.com/address/${A}`);
    expect(explorerUrl('address', A)).toBe(`https://blockscan.com/address/${A}`);
  });

  it('shortens an address, with more digits where a look-alike shares the usual ones', () => {
    expect(shortHex(A)).toBe('0x1111…2222');
    expect(shortHex(A, 6)).toBe('0x1111aa…112222');
  });
});

describe('address book of an article', () => {
  it('opens a shortened address that the article writes out in full elsewhere', () => {
    const find = addressBook(`The payer is [${A}](https://basescan.org/address/${A}).`);
    expect(find('0x1111…2222')).toEqual({ chain: 'base', kind: 'address', value: A });
    expect(find('0x1111aaaa...2222')?.value).toBe(A);
  });

  // Address poisoning relies on exactly this: a stranger's address with the same ends.
  it('never guesses between two addresses with the same ends', () => {
    const find = addressBook(`${A} and ${TWIN} on [Base](https://basescan.org/tx/${TX})`);
    expect(find('0x1111…2222')).toBeNull();
    expect(find('0x1111aaaa…2222')?.value).toBe(A);
  });

  it('gives look-alikes enough digits to tell them apart', () => {
    const find = addressBook(`${A} and ${TWIN}`);
    const [a, b] = [find(A)!, find(TWIN)!];
    expect(shortHex(a.value, a.digits)).not.toBe(shortHex(b.value, b.digits));
    expect(addressBook(A)(A)?.digits).toBeUndefined();
  });

  it('opens an address written by its first eight digits, unless two start that way', () => {
    expect(addressBook(`Only ${A} here.`)('0x1111aaaa')?.value).toBe(A);
    expect(addressBook(`${A} and ${A.slice(0, 12)}${'9'.repeat(30)}`)('0x1111aaaa')).toBeNull();
  });

  it('leaves an unknown address, a prefix and a selector as they are', () => {
    const find = addressBook(`Only ${A} here.`);
    for (const t of ['0x9999…0000', '0x1111', '0xa9059cbb', '0x', 'transfer()', '0x11…22']) expect(find(t), t).toBeNull();
  });

  it('knows the chain only when the article does', () => {
    expect(addressBook(`Only ${A}.`)(A)?.chain).toBeUndefined();
    expect(addressBook(`Only ${A}.`, 'ethereum')(A)?.chain).toBe('ethereum');
    expect(addressBook(`${A}, [one](https://basescan.org/tx/${TX}) and [two](https://bscscan.com/address/${TWIN})`)(A)?.chain).toBeUndefined();
  });

  it('reads every published article without tripping', () => {
    for (const { slug } of getAllDecodes()) expect(() => addressBook(getDecodeBySlug(slug)!.content), slug).not.toThrow();
  });
});
