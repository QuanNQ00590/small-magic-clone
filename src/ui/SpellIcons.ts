import { SpellId } from '../types';

export function getSpellIconSvg(id: SpellId, color: string): string {
  switch (id) {
    case 'fire':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5c2 3.5 5 5.6 5 10a5 5 0 0 1-10 0c0-2.5 1.3-4.6 2.7-6.1.3 1.7 1.3 2.6 2.3 2.9-.7-2-.4-4.2 0-6.8z"/></svg>`;
    case 'frost':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 5.5L12 8l2.5-2.5M9.5 18.5L12 16l2.5 2.5"/></svg>`;
    case 'wind':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"><path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5M3 12h15a2.5 2.5 0 1 1-2.5 2.5M3 16h8a2 2 0 1 1-2 2"/></svg>`;
    case 'growth':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V7M12 13c-3.5 0-6-2-6-5.5 3.5 0 6 2 6 5.5zM12 10c3.5 0 6-2 6-5.5-3.5 0-6 2-6 5.5zM7 20h10"/></svg>`;
    case 'explosion':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2l2.2 5.4L20 6l-3.2 4.8L22 14l-5.6 1.5L18 21l-5.5-2.8L9 22l-.5-5.6L3 15l4.4-3.7L4 6.5l5.6 1.2z"/></svg>`;
    case 'singularity':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8"><circle cx="12" cy="12" r="3.2" fill="${color}"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)"/></svg>`;
    case 'tornado':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"><path d="M4 5h16M6 9h12M8 13h8M10 17h4M11.5 20.5h1"/></svg>`;
    case 'time':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3.5 2"/></svg>`;
    case 'cleave':
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"><path d="M4 19L20 5"/><path d="M9 6l9 9" stroke-dasharray="2 3" opacity="0.7"/></svg>`;
  }
}
