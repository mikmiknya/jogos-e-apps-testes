
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality } from "@google/genai";
import { GameState, Bullet, Enemy, PowerUp, Particle } from './types';

const PLAYER_SIZE = 40;
const BULLET_SIZE = 6;
const ENEMY_BASE_SPEED = 1.8;
const PLAYER_SPEED = 6.5;
const BOSS_LEVEL_INTERVAL = 5;
const MAX_HEAT = 100;

const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState>(GameState.MENU);
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [health, setHealth] = useState(100);
  const [highScore, setHighScore] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeBoss, setActiveBoss] = useState<Enemy | null>(null);
  const [weaponHeat, setWeaponHeat] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  
  const playerRef = useRef({ 
    x: 0, 
    y: 0, 
    shield: 0, 
    fireRateMultiplier: 1, 
    multiShot: false, 
    isOverheated: false,
    isTouching: false
  });
  
  const bulletsRef = useRef<Bullet[]>([]);
  const enemyBulletsRef = useRef<Bullet[]>([]);
  const enemiesRef = useRef<Enemy[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  
  const keysPressed = useRef<Set<string>>(new Set());
  const shootCooldown = useRef(0);
  const lastHealthWarning = useRef(100);
  const bossSpawnedForLevel = useRef<number>(0);

  const playVoiceFeedback = async (text: string) => {
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      }
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      setIsSpeaking(true);
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: `Tactical AI warning: ${text}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
        },
      });
      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio && audioCtxRef.current) {
        const audioBuffer = await decodeAudioData(base64Audio, audioCtxRef.current);
        const source = audioCtxRef.current.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(audioCtxRef.current.destination);
        source.onended = () => setIsSpeaking(false);
        source.start();
      } else { setIsSpeaking(false); }
    } catch (e) { setIsSpeaking(false); }
  };

  const decodeAudioData = async (base64: string, ctx: AudioContext): Promise<AudioBuffer> => {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    const dataInt16 = new Int16Array(bytes.buffer);
    const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
    const channelData = buffer.getChannelData(0);
    for (let i = 0; i < dataInt16.length; i++) channelData[i] = dataInt16[i] / 32768.0;
    return buffer;
  };

  useEffect(() => {
    const saved = localStorage.getItem('stellar_vanguard_highscore');
    if (saved) setHighScore(parseInt(saved));
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();

    const handleKeyDown = (e: KeyboardEvent) => keysPressed.current.add(e.code);
    const handleKeyUp = (e: KeyboardEvent) => keysPressed.current.delete(e.code);
    
    // Touch handlers for mobile
    const handleTouchStart = (e: TouchEvent) => {
      playerRef.current.isTouching = true;
      const touch = e.touches[0];
      // On first touch, don't jump to finger, but initialize drag if needed
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (gameState !== GameState.PLAYING) return;
      e.preventDefault(); // Prevent scrolling
      const touch = e.touches[0];
      // Smoothing factor for touch follow
      playerRef.current.x = touch.clientX;
      playerRef.current.y = touch.clientY - 40; // Offset finger so ship is visible
    };
    const handleTouchEnd = () => {
      playerRef.current.isTouching = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('touchstart', handleTouchStart, { passive: false });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [gameState]);

  const createExplosion = (x: number, y: number, color: string, count = 10) => {
    for (let i = 0; i < count; i++) {
      particlesRef.current.push({
        x, y, vx: (Math.random() - 0.5) * 12, vy: (Math.random() - 0.5) * 12,
        life: 1, color, size: Math.random() * 6 + 2
      });
    }
  };

  const spawnBoss = useCallback(() => {
    const bossHp = 200 + (level * 50);
    const boss: Enemy = {
      type: 'boss',
      hp: bossHp,
      maxHp: bossHp,
      speed: 1.2,
      color: '#f43f5e',
      points: 15000,
      width: 200,
      height: 140,
      x: window.innerWidth / 2,
      y: -150,
      shootTimer: 40
    };
    enemiesRef.current.push(boss);
    setActiveBoss(boss);
    playVoiceFeedback("Threat level extreme. Dreadnought detected.");
  }, [level]);

  const spawnEnemy = useCallback(() => {
    if (activeBoss) return;
    const pool: Enemy['type'][] = ['basic', 'fast', 'heavy', 'interceptor', 'kamikaze'];
    if (level >= 2) pool.push('bomber');
    if (level >= 3) pool.push('stealth');
    if (level >= 4) pool.push('carrier');

    const type = pool[Math.floor(Math.random() * pool.length)];
    const isElite = Math.random() < (0.05 + level * 0.02);
    let config: Partial<Enemy> = { hp: 1, speed: ENEMY_BASE_SPEED + (level * 0.2), color: '#06b6d4', points: 100, width: 40, height: 40 };

    switch(type) {
      case 'fast': config = { hp: 1, speed: (ENEMY_BASE_SPEED * 2.8) + (level * 0.1), color: '#f59e0b', points: 200, width: 30, height: 30 }; break;
      case 'heavy': config = { hp: 12 + level, speed: ENEMY_BASE_SPEED * 0.7, color: '#8b5cf6', points: 600, width: 70, height: 60 }; break;
      case 'interceptor': config = { hp: 3, speed: ENEMY_BASE_SPEED * 2, color: '#22d3ee', points: 300, width: 35, height: 35 }; break;
      case 'kamikaze': config = { hp: 1, speed: ENEMY_BASE_SPEED * 1.5, color: '#ef4444', points: 400, width: 32, height: 48 }; break;
      case 'bomber': config = { hp: 8, speed: ENEMY_BASE_SPEED * 0.9, color: '#ec4899', points: 500, width: 55, height: 55 }; break;
      case 'stealth': config = { hp: 5, speed: ENEMY_BASE_SPEED * 1.3, color: '#94a3b8', points: 700, width: 45, height: 45, state: { alpha: 0.05 } }; break;
      case 'carrier': config = { hp: 20 + (level * 2), speed: ENEMY_BASE_SPEED * 0.5, color: '#10b981', points: 1200, width: 90, height: 70 }; break;
    }

    if (isElite) { config.hp = (config.hp || 1) * 2.5; config.points = (config.points || 100) * 3; config.color = '#ffffff'; }

    enemiesRef.current.push({ 
      ...config as Enemy, type, maxHp: config.hp || 1, 
      x: Math.random() * (window.innerWidth - 100) + 50, y: -80, 
      shootTimer: (50 - level * 2) + Math.random() * 50,
      state: { ...config.state, isElite }
    });
  }, [level, activeBoss]);

  const startGame = () => {
    setGameState(GameState.PLAYING);
    setScore(0); setHealth(100); setLevel(1); setWeaponHeat(0);
    lastHealthWarning.current = 100;
    bossSpawnedForLevel.current = 0;
    enemiesRef.current = []; bulletsRef.current = []; enemyBulletsRef.current = [];
    particlesRef.current = []; powerUpsRef.current = []; setActiveBoss(null);
    playerRef.current = { x: window.innerWidth / 2, y: window.innerHeight - 100, shield: 0, fireRateMultiplier: 1, multiShot: false, isOverheated: false, isTouching: false };
    playVoiceFeedback("Tactical systems online.");
  };

  const update = (time: number) => {
    if (gameState !== GameState.PLAYING) return;
    lastTimeRef.current = time;

    const px = playerRef.current.x;
    const py = playerRef.current.y;

    // Heat dissipation
    setWeaponHeat(prev => Math.max(0, prev - 0.45));
    if (weaponHeat > MAX_HEAT * 0.9 && !playerRef.current.isOverheated) {
      playerRef.current.isOverheated = true;
      playVoiceFeedback("System overload.");
    }
    if (weaponHeat < 15) playerRef.current.isOverheated = false;

    // Input Movement (Keys) - only if not touching for priority
    if (!playerRef.current.isTouching) {
      if (keysPressed.current.has('ArrowLeft') || keysPressed.current.has('KeyA')) playerRef.current.x -= PLAYER_SPEED;
      if (keysPressed.current.has('ArrowRight') || keysPressed.current.has('KeyD')) playerRef.current.x += PLAYER_SPEED;
      if (keysPressed.current.has('ArrowUp') || keysPressed.current.has('KeyW')) playerRef.current.y -= PLAYER_SPEED;
      if (keysPressed.current.has('ArrowDown') || keysPressed.current.has('KeyS')) playerRef.current.y += PLAYER_SPEED;
    }

    playerRef.current.x = Math.max(PLAYER_SIZE, Math.min(window.innerWidth - PLAYER_SIZE, playerRef.current.x));
    playerRef.current.y = Math.max(PLAYER_SIZE, Math.min(window.innerHeight - PLAYER_SIZE, playerRef.current.y));

    // Shooting (Auto-fire on touch OR space)
    const isShooting = keysPressed.current.has('Space') || keysPressed.current.has('Enter') || playerRef.current.isTouching;
    if (isShooting && shootCooldown.current <= 0 && !playerRef.current.isOverheated) {
      const bConfig = { y: playerRef.current.y - 20, width: BULLET_SIZE, height: 18, speed: 14, damage: 1, color: '#22d3ee' };
      if (playerRef.current.multiShot) {
        bulletsRef.current.push({ ...bConfig, x: playerRef.current.x - 15 });
        bulletsRef.current.push({ ...bConfig, x: playerRef.current.x + 15 });
      } else bulletsRef.current.push({ ...bConfig, x: playerRef.current.x });
      
      shootCooldown.current = 10 / playerRef.current.fireRateMultiplier;
      setWeaponHeat(prev => Math.min(MAX_HEAT, prev + 3.5));
    }
    if (shootCooldown.current > 0) shootCooldown.current--;

    // Bullet Physics
    bulletsRef.current = bulletsRef.current.filter(b => { b.y -= b.speed; return b.y > -50; });
    enemyBulletsRef.current = enemyBulletsRef.current.filter(b => {
      b.y += b.speed;
      if (b.vx) b.x += b.vx;
      if (Math.hypot(b.x - px, b.y - py) < PLAYER_SIZE / 2.2) {
        setHealth(prev => {
          const nh = prev - 12;
          if (nh <= 0) { setGameState(GameState.GAMEOVER); playVoiceFeedback("Ship lost."); }
          return nh;
        });
        createExplosion(b.x, b.y, '#f87171', 8);
        return false;
      }
      return b.y < window.innerHeight + 50;
    });

    // Enemy AI & Collision
    enemiesRef.current = enemiesRef.current.filter(e => {
      const difficultyMod = 1 + (level * 0.08);
      switch(e.type) {
        case 'boss': if (e.y < 130) e.y += 0.6; else e.x += Math.sin(time / 800) * 4; break;
        case 'interceptor': e.y += e.speed; if (Math.abs(e.x - px) > 5) e.x += (e.x < px ? 1 : -1) * (2.5 * difficultyMod); break;
        case 'kamikaze': const d = Math.hypot(e.x - px, e.y - py); if (d < 350) { e.speed = (ENEMY_BASE_SPEED * 5) * difficultyMod; e.x += (e.x < px ? 1 : -1) * 3.5; } e.y += e.speed; break;
        case 'stealth': e.y += e.speed; e.state.alpha = e.shootTimer < 40 ? Math.min(1, e.state.alpha + 0.08) : Math.max(0.05, e.state.alpha - 0.02); break;
        default: e.y += e.speed;
      }

      e.shootTimer--;
      if (e.shootTimer <= 0) {
        const bulletSpeed = 4.5 * difficultyMod;
        if (e.type === 'boss') {
          for (let i = 0; i < 12; i++) {
            const angle = (i / 12) * Math.PI * 2 + (time / 1000);
            enemyBulletsRef.current.push({ x: e.x, y: e.y, width: 10, height: 10, speed: bulletSpeed * Math.cos(angle), vx: bulletSpeed * Math.sin(angle), damage: 2, color: '#f43f5e' });
          }
          e.shootTimer = Math.max(30, 80 - level * 4);
        } else if (e.type === 'bomber') {
          enemyBulletsRef.current.push({ x: e.x, y: e.y + 20, width: 15, height: 15, speed: 3.5, damage: 4, color: '#ec4899', vx: 0 });
          e.shootTimer = 160;
        } else if (e.type === 'carrier') { spawnEnemy(); e.shootTimer = 220; }
        else if (e.type !== 'kamikaze') {
          const dx = px - e.x, dy = py - e.y, angle = Math.atan2(dy, dx);
          enemyBulletsRef.current.push({ x: e.x, y: e.y + e.height / 2, width: 5, height: 12, speed: bulletSpeed * Math.sin(angle + Math.PI/2), vx: bulletSpeed * Math.cos(angle), damage: 1, color: e.color });
          e.shootTimer = Math.max(40, 110 - level * 5);
        }
      }

      bulletsRef.current = bulletsRef.current.filter(b => {
        const hit = b.x > e.x - e.width / 2 && b.x < e.x + e.width / 2 && b.y > e.y - e.height / 2 && b.y < e.y + e.height / 2;
        if (hit) { e.hp -= b.damage; createExplosion(b.x, b.y, e.color, 4); if (e.type === 'stealth') e.state.alpha = 1; return false; }
        return true;
      });

      if (e.hp <= 0) {
        setScore(s => s + e.points);
        createExplosion(e.x, e.y, e.color, e.type === 'boss' ? 150 : 35);
        if (e.type === 'boss') { setActiveBoss(null); setLevel(l => l + 1); playVoiceFeedback("Target neutralized."); }
        if (Math.random() < 0.12) powerUpsRef.current.push({ x: e.x, y: e.y, width: 30, height: 30, type: ['fire-rate', 'multi-shot', 'heal'][Math.floor(Math.random() * 3)] as any, duration: 500 });
        return false;
      }

      const collisionDist = e.type === 'boss' ? 100 : e.width / 1.4;
      if (Math.hypot(e.x - px, e.y - py) < collisionDist) {
        setHealth(prev => prev - (e.type === 'kamikaze' ? 50 : 25));
        createExplosion(px, py, '#fff', 30);
        if (e.type !== 'boss' && e.type !== 'carrier') return false;
      }
      return e.y < window.innerHeight + 250;
    });

    // Powerups
    powerUpsRef.current = powerUpsRef.current.filter(p => {
      p.y += 2.5;
      if (Math.hypot(p.x - px, p.y - py) < PLAYER_SIZE) {
        if (p.type === 'heal') setHealth(h => Math.min(100, h + 30));
        else if (p.type === 'fire-rate') playerRef.current.fireRateMultiplier = 2.5;
        else if (p.type === 'multi-shot') playerRef.current.multiShot = true;
        setTimeout(() => { if (p.type === 'fire-rate') playerRef.current.fireRateMultiplier = 1; if (p.type === 'multi-shot') playerRef.current.multiShot = false; }, 7000);
        return false;
      }
      return p.y < window.innerHeight + 50;
    });

    particlesRef.current = particlesRef.current.filter(p => { p.x += p.vx; p.y += p.vy; p.life -= 0.025; return p.life > 0; });

    if (!activeBoss) {
      if (level % BOSS_LEVEL_INTERVAL === 0 && bossSpawnedForLevel.current !== level) {
        bossSpawnedForLevel.current = level;
        spawnBoss();
      } else if (Math.random() < 0.03 + (level * 0.008)) {
        spawnEnemy();
      }
    }
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.getContext('2d')) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // BG Stars
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let i = 0; i < 30; i++) {
      const speed = (i % 3 + 1) * 0.12;
      ctx.fillRect((Math.sin(i * 456) * 0.5 + 0.5) * canvas.width, (Date.now() * speed + i * 400) % canvas.height, 2, 2);
    }

    // Player
    ctx.save();
    ctx.translate(playerRef.current.x, playerRef.current.y);
    const pColor = playerRef.current.isOverheated ? '#f87171' : '#22d3ee';
    ctx.shadowBlur = 20; ctx.shadowColor = pColor; ctx.fillStyle = pColor;
    ctx.beginPath(); ctx.moveTo(0, -25); ctx.lineTo(-22, 18); ctx.lineTo(0, 8); ctx.lineTo(22, 18); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ef4444'; ctx.fillRect(-5, 15, 10, 5 + Math.random() * 8); // Thruster
    ctx.restore();

    // Bullets
    bulletsRef.current.forEach(b => { ctx.fillStyle = b.color; ctx.shadowBlur = 10; ctx.shadowColor = b.color; ctx.fillRect(b.x - 3, b.y - 10, 6, 20); });
    enemyBulletsRef.current.forEach(b => { ctx.fillStyle = b.color; ctx.shadowBlur = 8; ctx.shadowColor = b.color; ctx.beginPath(); ctx.arc(b.x, b.y, b.width/2, 0, Math.PI * 2); ctx.fill(); });
    ctx.shadowBlur = 0;

    // Enemies
    enemiesRef.current.forEach(e => {
      ctx.save(); ctx.translate(e.x, e.y); if (e.type === 'stealth') ctx.globalAlpha = e.state.alpha;
      ctx.rotate(Math.PI); ctx.shadowBlur = e.state?.isElite ? 25 : 12; ctx.shadowColor = e.color; ctx.fillStyle = e.color;
      if (e.state?.isElite) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(-e.width/2 - 5, -e.height/2 - 5, e.width + 10, e.height + 10); }
      ctx.beginPath();
      if (e.type === 'boss') { ctx.moveTo(0, -70); ctx.lineTo(-100, 50); ctx.lineTo(-50, 70); ctx.lineTo(50, 70); ctx.lineTo(100, 50); }
      else if (e.type === 'interceptor') { ctx.moveTo(0, -25); ctx.lineTo(-25, 25); ctx.lineTo(0, 12); ctx.lineTo(25, 25); }
      else if (e.type === 'heavy' || e.type === 'carrier') { ctx.roundRect(-e.width/2, -e.height/2, e.width, e.height, 8); }
      else if (e.type === 'bomber') { ctx.arc(0, 0, e.width/2, 0, Math.PI * 2); }
      else { ctx.moveTo(0, -e.height/2); ctx.lineTo(-e.width/2, e.height/2); ctx.lineTo(e.width/2, e.height/2); }
      ctx.closePath(); ctx.fill(); ctx.restore();
    });

    powerUpsRef.current.forEach(p => { ctx.fillStyle = '#fff'; ctx.font = 'bold 18px Orbitron'; ctx.textAlign = 'center'; ctx.fillText(p.type[0].toUpperCase(), p.x, p.y); ctx.strokeStyle = '#22d3ee'; ctx.strokeRect(p.x - 15, p.y - 15, 30, 30); });
    particlesRef.current.forEach(p => { ctx.globalAlpha = p.life; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); });
    ctx.globalAlpha = 1;
  };

  const gameLoop = (time: number) => { update(time); draw(); requestRef.current = requestAnimationFrame(gameLoop); };

  useEffect(() => {
    requestRef.current = requestAnimationFrame(gameLoop);
    return () => { if (requestRef.current) cancelAnimationFrame(requestRef.current); };
  }, [gameState, activeBoss, weaponHeat]);

  return (
    <div className="relative w-full h-screen bg-slate-950 overflow-hidden font-rajdhani select-none">
      <canvas ref={canvasRef} className="absolute inset-0" />
      
      {gameState === GameState.PLAYING && (
        <div className="absolute inset-0 p-4 pointer-events-none">
          <div className="flex justify-between items-start">
            <div className="space-y-0.5">
              <div className="text-cyan-400 font-orbitron text-xl neon-text">SCORE: {score.toLocaleString()}</div>
              <div className="text-slate-500 font-orbitron text-[10px] tracking-widest uppercase">Sector {level}</div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <div className="w-48">
                <div className="flex justify-between text-[10px] text-cyan-300 mb-0.5 font-orbitron"><span>HULL</span><span>{health}%</span></div>
                <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden border border-cyan-900/30">
                  <div className={`h-full transition-all duration-300 ${health > 40 ? 'bg-cyan-500' : 'bg-red-600 shadow-[0_0_8px_red]'}`} style={{ width: `${health}%` }} />
                </div>
              </div>
              <div className="w-32">
                <div className="h-1 bg-slate-900 rounded-full overflow-hidden">
                  <div className={`h-full transition-all duration-100 ${playerRef.current.isOverheated ? 'bg-red-500 animate-pulse' : 'bg-amber-500'}`} style={{ width: `${weaponHeat}%` }} />
                </div>
              </div>
            </div>
          </div>

          {activeBoss && (
            <div className="absolute top-20 left-1/2 -translate-x-1/2 w-4/5 space-y-1">
              <div className="flex justify-between text-red-500 font-orbitron text-[10px] uppercase tracking-tighter"><span>Boss Hull</span><span>{Math.ceil((activeBoss.hp / activeBoss.maxHp)*100)}%</span></div>
              <div className="h-1.5 bg-slate-950 rounded-full border border-red-900/30">
                <div className="h-full bg-red-600 transition-all duration-100" style={{ width: `${(activeBoss.hp / activeBoss.maxHp)*100}%` }} />
              </div>
            </div>
          )}
        </div>
      )}

      {gameState === GameState.MENU && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 backdrop-blur-xl p-4">
          <div className="relative mb-2">
             <h1 className="text-5xl md:text-8xl font-orbitron font-bold text-white mb-2 neon-text text-center px-4 tracking-tighter italic leading-none">STELLAR VANGUARD</h1>
          </div>
          <p className="text-cyan-500 font-orbitron tracking-[0.4em] mb-12 uppercase text-[10px] md:text-sm text-center">Neon Genesis: Extremis</p>
          <button onClick={startGame} className="group relative px-12 py-4 md:px-20 md:py-6 overflow-hidden bg-transparent border-2 border-cyan-500 text-white font-orbitron text-lg md:text-2xl rounded-full transition-all active:scale-95">
            <div className="absolute inset-0 w-0 bg-cyan-500 transition-all duration-300 group-hover:w-full -z-10" />
            START MISSION
          </button>
          <div className="mt-8 text-slate-500 font-orbitron text-[10px] tracking-widest uppercase">High Score: {highScore.toLocaleString()}</div>
          <div className="mt-2 text-slate-700 font-orbitron text-[8px] uppercase">Slide finger to move • Auto-fires</div>
        </div>
      )}

      {gameState === GameState.GAMEOVER && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/80 backdrop-blur-2xl p-4">
          <h2 className="text-5xl md:text-7xl font-orbitron font-bold text-red-500 mb-4 neon-text italic text-center">TERMINATED</h2>
          <div className="text-6xl font-orbitron text-white mb-12">{score.toLocaleString()}</div>
          <div className="flex flex-col gap-4 w-full max-w-xs">
            <button onClick={startGame} className="w-full py-4 bg-white text-slate-950 font-orbitron text-xl rounded-full active:scale-95 transition-all">RETRY</button>
            <button onClick={() => setGameState(GameState.MENU)} className="w-full py-4 border-2 border-white/20 text-white font-orbitron text-xl rounded-full active:scale-95 transition-all">MENU</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
