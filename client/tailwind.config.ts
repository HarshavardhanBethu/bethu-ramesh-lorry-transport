/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#070E1A',
          900: '#0F172A',
          800: '#1E293B',
          700: '#334155',
        },
        brand: {
          orange: '#F97316',
          orangeHover: '#EA580C',
          blue: '#2563EB',
          blueHover: '#1D4ED8',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Telugu', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
