
export enum GameState {
  MENU = 'MENU',
  PLAYING = 'PLAYING',
  GAMEOVER = 'GAMEOVER',
  PAUSED = 'PAUSED'
}

export interface GameObject {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bullet extends GameObject {
  speed: number;
  damage: number;
  color: string;
}

export interface Enemy extends GameObject {
  hp: number;
  maxHp: number;
  speed: number;
  type: 'basic' | 'fast' | 'heavy' | 'boss' | 'interceptor' | 'bomber' | 'kamikaze' | 'stealth' | 'carrier';
  points: number;
  color: string;
  shootTimer: number;
  vx?: number; // Velocity X for lateral movement
  state?: any; // To store unique state like "invisible" or "charging"
}

export interface PowerUp extends GameObject {
  type: 'fire-rate' | 'shield' | 'multi-shot' | 'heal';
  duration: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}
