import Link from 'next/link';

/** Phones only: on larger screens the menu is always in view and carries all of this. */
export function Header({ open, onMenuToggle }: { open: boolean; onMenuToggle: () => void }) {
  return (
    <header className="app-top">
      <Link href="/" className="app-name">
        ChainWard<i>.ai</i>
      </Link>
      <button type="button" onClick={onMenuToggle} aria-expanded={open} aria-controls="app-menu">
        Menu
      </button>
    </header>
  );
}
