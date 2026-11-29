/** @type {import('tailwindcss').Config} */
// IXS brand: every colour is a CSS variable from src/index.css (paper palette, ink in dark mode).
// The default Tailwind palette is replaced, not extended, so off-brand colours can't creep in.
const v = (name) => `var(--site-${name})`;

module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      page: v('bg'),
      alt: v('bg-alt'),
      surface: v('surface'),
      'surface-alt': v('surface-alt'),
      line: v('border'),
      'line-strong': v('border-strong'),
      fg: v('text'),
      muted: v('text-muted'),
      primary: v('primary'),
      'primary-fg': v('primary-fg'),
      'primary-hover': v('primary-hover'),
      soft: v('accent-soft'),
      live: v('live'),
      danger: v('danger'),
      warning: v('warning'),
      info: v('info'),
      scrim: 'var(--site-scrim)',
    },
    borderColor: ({ theme }) => ({ ...theme('colors'), DEFAULT: v('border') }),
    divideColor: ({ theme }) => ({ ...theme('colors'), DEFAULT: v('border') }),
    fontFamily: {
      sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      serif: ['Newsreader', '"Times New Roman"', 'Times', 'Georgia', 'serif'],
    },
    // Square tiles, cards, inputs and tables; pills only for buttons and chips.
    borderRadius: { none: '0', DEFAULT: '0', sm: '0', md: '0', lg: '0', xl: '0', full: '9999px' },
    boxShadow: { none: 'none', DEFAULT: 'none', sm: 'none', md: v('shadow'), lg: v('shadow'), xl: v('shadow') },
    extend: {
      maxWidth: { content: '76rem', reading: '44rem' },
    },
  },
  plugins: [],
};
