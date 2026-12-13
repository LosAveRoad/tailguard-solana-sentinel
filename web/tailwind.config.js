/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#f5f5f5',
        obsidian: {
          950: '#0c0d11',
          900: '#14161e',
          800: '#1c1f2b',
          700: '#272b3a',
        },
        pastel: {
          lavender: '#efe6ff',
          sky: '#e6f0ff',
          peach: '#ffefe0',
          rose: '#ffe8ee',
        },
      },
      borderRadius: {
        '4xl': '2rem',
      },
    },
  },
  plugins: [],
};
