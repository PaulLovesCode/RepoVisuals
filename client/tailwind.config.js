/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#08090c',
          900: '#0d0f14',
          850: '#111319',
          800: '#161920',
          700: '#1e222c',
          600: '#2b303d',
          500: '#3a4152',
        },
        accent: {
          DEFAULT: '#7c9cff',
          soft: '#a8bcff',
          dim: '#4d6ae0',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
