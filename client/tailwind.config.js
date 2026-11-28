/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: '#F7F6F3',
          soft: '#FBFBFA',
          card: '#FFFFFF',
          border: '#EAEAEA',
        },
        ink: {
          950: '#111111',
          900: '#1F2328',
          850: '#2F3437',
          800: '#4A4E52',
          700: '#5E6570',
          600: '#787774',
          500: '#9AA1AA',
        },
        accent: {
          DEFAULT: '#111111',
          soft: '#2F3437',
          dim: '#787774',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['"Newsreader"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
