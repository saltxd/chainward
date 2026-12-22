/** Chart furniture on the dark ground. Recharts writes SVG attributes, where CSS variables don't resolve. */
export const BONE = '#b9af9e';
export const THREAD = '#c5212c';
export const TICK = { fill: '#938979', fontSize: 13, fontFamily: 'var(--font-text)' };
export const HOVER = { fill: 'rgba(236, 229, 216, 0.06)' };
export const TOOLTIP = {
  contentStyle: {
    backgroundColor: '#121110',
    border: '1px solid #453e34',
    borderRadius: 2,
    fontFamily: 'var(--font-text)',
    fontSize: 15,
  },
  labelStyle: { color: '#b9af9e' },
  itemStyle: { color: '#ece5d8' },
};
