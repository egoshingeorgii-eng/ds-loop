import type { Config } from 'tailwindcss';
const palette = { panel: '#fff', ocean: { DEFAULT: '#00f', 500: '#0088ff' } };
const theme = {
  colors: palette,
  spacing: { '0.5': '0.125rem', 4: '1rem' },
  borderRadius: { DEFAULT: '4px', md: '6px' },
  fontSize: { sm: ['0.875rem', { lineHeight: '1.25rem' }] },
  extend: { colors: { panel: '#fafafa', ocean: { 700: '#0066aa' } } },
};
export default { theme } satisfies Config;
