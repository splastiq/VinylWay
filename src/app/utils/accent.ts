export const ACCENTS = [
  { id: 'orange', name: 'Orange', color: '#ff7b3d', strong: '#b94008', soft: '#ffb28a', tint: '#fff0e7', deep: '#431b0b' },
  { id: 'blue', name: 'Blue', color: '#409cff', strong: '#1560ad', soft: '#9bcdff', tint: '#e8f4ff', deep: '#102d49' },
  { id: 'green', name: 'Green', color: '#3ecf8e', strong: '#08794a', soft: '#97ebc4', tint: '#e3faee', deep: '#0a3524' },
  { id: 'pink', name: 'Pink', color: '#f16caa', strong: '#a32862', soft: '#ffb5d7', tint: '#ffedf5', deep: '#45172c' },
  { id: 'yellow', name: 'Yellow', color: '#e7ba32', strong: '#866300', soft: '#ffe389', tint: '#fff8d9', deep: '#3a2c08' },
  { id: 'teal', name: 'Teal', color: '#2fc7ce', strong: '#08787d', soft: '#9be9ed', tint: '#e2fbfc', deep: '#08363a' },
] as const;
export type AccentId = typeof ACCENTS[number]['id'];
export function rgbChannels(hex: string): string {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');
}
