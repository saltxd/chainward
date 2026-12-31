/**
 * The projects we read in December 2026, one mark each: `o` when some of the
 * rewards went to linked wallets or to the same money going round, `|` when we
 * tested them and found nothing we would stand behind. The page's counts are
 * counted from this line. The order says nothing about which project is which.
 */
export const READ = 'o|oooooo|o|o|oooo|o|o||';
export const LINKED = [...READ].filter((m) => m === 'o').length;
export const CLEAN = READ.length - LINKED;
