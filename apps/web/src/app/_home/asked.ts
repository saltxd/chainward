/**
 * What the forms on one page tell each other: the project a link named, and the request once it
 * is sent, so the form at the end does not ask again. Lives as long as the page is open.
 */
export interface Asked {
  program: string;
  shown: string;
}

/** Asked about beside the free check: the full check, or watching the list after the payout. */
export type Wish = 'full' | 'watch';

let invited = '';
let wish: Wish | null = null;
let asked: Asked | null = null;
const listeners = new Set<() => void>();

export const onAsked = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const getAsked = () => asked;
export const setAsked = (next: Asked | null) => {
  asked = next;
  listeners.forEach((l) => l());
};
export const getWish = () => wish;
export const setWish = (next: Wish | null) => {
  wish = next;
  listeners.forEach((l) => l());
};
export const getInvited = () => invited;
export const setInvited = (name: string) => {
  invited = name;
};
