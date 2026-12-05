export type GameMode = 'duel' | 'sandbox';
export type BotDifficulty = 'easy' | 'hard' | 'nightmare';
export type ViewMode = 'first' | 'third';
export type QualityMode = 'low' | 'medium' | 'high';
export type ScreenState = 'title' | 'playing' | 'paused' | 'controls' | 'settings';

export type SpellId =
  | 'fire'
  | 'frost'
  | 'wind'
  | 'growth'
  | 'explosion'
  | 'singularity'
  | 'tornado'
  | 'time'
  | 'cleave';

export interface SpellDefinition {
  slot: number;
  id: SpellId;
  name: string;
  colorHex: string;
  glowCss: string;
  chargeable: boolean;
  description: string;
}

export const SPELLS: SpellDefinition[] = [
  {
    slot: 1,
    id: 'fire',
    name: 'FIRE',
    colorHex: '#ff6e24',
    glowCss: 'rgba(255, 110, 36, 0.75)',
    chargeable: true,
    description: 'Tap for ember bolt; hold to grow a blazing fireball.',
  },
  {
    slot: 2,
    id: 'frost',
    name: 'FROST',
    colorHex: '#6be6ff',
    glowCss: 'rgba(107, 230, 255, 0.75)',
    chargeable: true,
    description: 'Channel a freezing shard stream that chills foes & stone.',
  },
  {
    slot: 3,
    id: 'wind',
    name: 'WIND',
    colorHex: '#b4ffe0',
    glowCss: 'rgba(180, 255, 224, 0.7)',
    chargeable: true,
    description: 'Release a gale wave that hurls debris, foes, and spells.',
  },
  {
    slot: 4,
    id: 'growth',
    name: 'GROWTH',
    colorHex: '#63e370',
    glowCss: 'rgba(99, 227, 112, 0.75)',
    chargeable: true,
    description: 'Raise ancient stone & vine pillars from the meadow.',
  },
  {
    slot: 5,
    id: 'explosion',
    name: 'EXPLOSION',
    colorHex: '#ffae38',
    glowCss: 'rgba(255, 174, 56, 0.8)',
    chargeable: true,
    description: 'Detonate an arcane blast where your gaze lands.',
  },
  {
    slot: 6,
    id: 'singularity',
    name: 'SINGULARITY',
    colorHex: '#b066ff',
    glowCss: 'rgba(176, 102, 255, 0.8)',
    chargeable: false,
    description: 'Conjure a gravity well that drags stone and wizards inward.',
  },
  {
    slot: 7,
    id: 'tornado',
    name: 'TORNADO',
    colorHex: '#cce5f5',
    glowCss: 'rgba(204, 229, 245, 0.75)',
    chargeable: false,
    description: 'Send a spinning cyclone sweeping across the meadow.',
  },
  {
    slot: 8,
    id: 'time',
    name: 'TIME',
    colorHex: '#ffe278',
    glowCss: 'rgba(255, 226, 120, 0.8)',
    chargeable: false,
    description: 'Slow the world around you while moving at full haste.',
  },
  {
    slot: 9,
    id: 'cleave',
    name: 'CLEAVE',
    colorHex: '#f0f7ff',
    glowCss: 'rgba(240, 247, 255, 0.85)',
    chargeable: false,
    description: 'Time stops; drag a line, let go to sever everything along it.',
  },
];

export interface GameSettings {
  sound: boolean;
  music: boolean;
  view: ViewMode;
  difficulty: BotDifficulty;
  sensitivity: 'low' | 'normal' | 'high';
  quality: QualityMode;
}
