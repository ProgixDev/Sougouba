import type { Config } from 'tailwindcss';
// The single source of truth, shared with the Expo app, the marketing site and
// the back office: the guides wear the same colours as the screens they explain.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { forest, terracotta, mustard, neutral } = require('../tailwind.tokens.js');

export default {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        forest,
        terracotta,
        mustard,
        neutral,
        background: 'rgb(var(--color-background) / <alpha-value>)',
        foreground: 'rgb(var(--color-foreground) / <alpha-value>)',
        card: 'rgb(var(--color-card) / <alpha-value>)',
        muted: {
          DEFAULT: 'rgb(var(--color-muted) / <alpha-value>)',
          foreground: 'rgb(var(--color-muted-foreground) / <alpha-value>)',
        },
        border: 'rgb(var(--color-border) / <alpha-value>)',
        'border-strong': 'rgb(var(--color-border-strong) / <alpha-value>)',
        // The colour of the guide being read: forest for the back office,
        // terracotta for merchants, mustard for couriers. Set on the page's wrapper.
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          soft: 'rgb(var(--accent-soft) / <alpha-value>)',
          ink: 'rgb(var(--accent-ink) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['var(--font-body)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      boxShadow: {
        card: '0 4px 12px rgba(0,0,0,.06)',
        floating: '0 8px 20px rgba(0,0,0,.14)',
      },
    },
  },
  plugins: [],
} satisfies Config;
