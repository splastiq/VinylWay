/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      fontFamily: { display: ['Space Grotesk', 'sans-serif'] },
      colors: {
        accent: '#ff7b3d',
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
