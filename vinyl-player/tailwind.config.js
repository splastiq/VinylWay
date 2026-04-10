/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        accent: '#ff7b3d',
      },
      screens: {
        deck: '921px',
      },
    },
  },
  plugins: [],
};
