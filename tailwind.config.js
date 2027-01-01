/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#151518',
          900: '#181D21',
          850: '#1E2428',
          800: '#242B30',
          700: '#2E363D',
          600: '#3D4750',
        },
        regalGold: {
          100: '#FDF8ED',
          200: '#F9EED4',
          300: '#F2DCAB',
          400: '#E6C57B',
          500: '#D4AF37',
          600: '#AA8B24',
          700: '#806716',
        },
        holyEmerald: {
          200: '#A7F3D0',
          300: '#6EE7B7',
          400: '#34D399',
          500: '#10B981',
          600: '#059669',
          700: '#047857',
          800: '#065F46',
          900: '#064E3B',
          950: '#022C22',
        },
      },
      fontFamily: {
        tajawal: ['Tajawal', 'sans-serif'],
        quran: ['Amiri', 'Noto Naskh Arabic', 'serif'],
        mono: ['Space Grotesk', 'monospace'],
      },
    },
  },
  plugins: [],
};

