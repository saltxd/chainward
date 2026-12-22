import { darkTheme, type Theme } from '@rainbow-me/rainbowkit';

const base = darkTheme({
  accentColor: '#c5212c',
  accentColorForeground: '#fff',
  borderRadius: 'small',
  overlayBlur: 'small',
});
/** The wallet picker, in the site's black, bone and red. */
export const walletTheme: Theme = {
  ...base,
  fonts: { body: 'var(--font-reader), Georgia, serif' },
  colors: {
    ...base.colors,
    modalBackground: '#121110',
    modalBorder: '#453e34',
    modalText: '#ece5d8',
    modalTextSecondary: '#b9af9e',
    modalTextDim: '#938979',
    closeButton: '#b9af9e',
    closeButtonBackground: '#1c1b1a',
    menuItemBackground: '#1c1b1a',
    generalBorder: '#27231e',
  },
};
