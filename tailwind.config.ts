import type { Config } from 'tailwindcss';
import typography from '@tailwindcss/typography';
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // REDESIGN: --font-inter is provided by next/font (app/layout.tsx).
        sans: ['var(--font-inter)', 'Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(15,23,42,.05), 0 1px 3px rgba(15,23,42,.06)',
        lift: '0 4px 14px rgba(15,23,42,.08), 0 2px 4px rgba(15,23,42,.05)',
        dialog: '0 18px 44px rgba(15,23,42,.16), 0 6px 16px rgba(15,23,42,.08)',
      },
    },
  },
  plugins: [typography],
};
export default config;
