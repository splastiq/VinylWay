/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      fontFamily: { display: ['Space Grotesk', 'sans-serif'] },
      colors: {
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb, 255 123 61) / <alpha-value>)',
          100: 'rgb(var(--accent-tint-rgb, 255 240 231) / <alpha-value>)',
          200: 'rgb(var(--accent-soft-rgb, 255 178 138) / <alpha-value>)',
          300: 'rgb(var(--accent-soft-rgb, 255 178 138) / <alpha-value>)',
          400: 'rgb(var(--accent-rgb, 255 123 61) / <alpha-value>)',
          500: 'rgb(var(--accent-rgb, 255 123 61) / <alpha-value>)',
          600: 'rgb(var(--accent-strong-rgb, 185 64 8) / <alpha-value>)',
          800: 'rgb(var(--accent-strong-rgb, 185 64 8) / <alpha-value>)',
          950: 'rgb(var(--accent-deep-rgb, 67 27 11) / <alpha-value>)',
        },
      },
      screens: {
        deck: '921px',
      },
    },
  },
  plugins: [
    require('tailwindcss/plugin')(({ addVariant }) => {
      addVariant('pwa', '@media (display-mode: standalone), (display-mode: fullscreen)');
    }),
  ],
};
