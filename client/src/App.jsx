import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { RecruitRenderer, loadRecruitModel, loadPlayerModel } from './threePlayerRenderer';
import { skeletonMobRenderer, loadSkeletonModel } from './threeSkeletonRenderer';
import { golemMobRenderer, loadGolemModel } from './threeGolemRenderer';
import { ghostMobRenderer, loadGhostModel } from './threeGhostRenderer';
import { slimeMobRenderer, loadSlimeModel } from './threeSlimeRenderer';
import { archerMobRenderer, loadArcherModel } from './threeArcherRenderer';
import { mageMobRenderer, loadMageModel } from './threeMageRenderer';
import { oakTreeRenderer, loadOakModel } from './threeTreeRenderer';
import { cactusRenderer, loadCactusModel } from './threeCactusRenderer';
import { stumpRenderer, loadStumpModel } from './threeStumpRenderer';
import { veinRenderer, loadGoldVeinModel, loadIronVeinModel } from './threeVeinRenderer';
import { merchantRenderer } from './threeMerchantRenderer';
import { getSkinPalette, getClothesPalette } from './playerPaletteData';

// --- SPRITE CACHING (Fase 2) ---
// Pre-renderizamos emojis en canvas ocultos para evitar la asfixiante rasterización de fuentes en cada frame.
const emojiCache = {};
function getEmojiSprite(emoji, size = 18) {
  if (emojiCache[emoji]) return emojiCache[emoji];
  const cvs = document.createElement('canvas');
  cvs.width = size * 2;
  cvs.height = size * 2;
  const c = cvs.getContext('2d');
  c.font = `${size}px Arial`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = 'white';
  // Dibujamos en el centro exacto del canvas offscreen
  c.fillText(emoji, size, size);
  emojiCache[emoji] = cvs;
  return cvs;
}

const glowSpriteCache = {};
function getGlowSprite(key, radius, stops) {
  if (glowSpriteCache[key]) return glowSpriteCache[key];
  const size = Math.ceil(radius * 2);
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const c = cvs.getContext('2d');
  const grad = c.createRadialGradient(radius, radius, 0, radius, radius, radius);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  c.fillStyle = grad;
  c.fillRect(0, 0, size, size);
  glowSpriteCache[key] = cvs;
  return cvs;
}

const SLOT_LABELS = {
  weapon: '⚔️ Arma',
  helmet: '⛑️ Casco',
  chestplate: '🛡️ Pecho',
  ring1: '💍 Anillo 1',
  ring2: '💍 Anillo 2',
  amulet: '🧿 Amuleto',
  orb: '🔮 Orbe',
};

const ITEM_EMOJIS = {
  resortera: '🎯', bow: '🏹', staff: '🪄', weapon: '⚔️', chestplate: '🛡️', helmet: '🪖', ring: '💍', amulet: '🧿', orb: '🔮', fruit: '🍎', fiber: '🧵', stone: '🪨'
};

const RESOURCE_SELL_PRICES = { superior_essence: 300, essence: 50, ore1: 20, ore2: 15, wood: 5, stone: 10, fiber: 15 };

const CRAFT_RECIPES_CATALOG = [
  {
    key: 'resortera',
    name: 'Resortera',
    category: 'Armas',
    icon: '🎯',
    description: 'Arma a distancia rápida. Dispara piedras.',
    requirements: { wood: 2, stone: 1, fiber: 1 }
  },
  {
    key: 'resortera2',
    name: 'Resortera (Hierro)',
    category: 'Armas',
    icon: '🎯',
    description: 'Variante reforzada con hierro.',
    requirements: { wood: 2, ore2: 1, fiber: 1 }
  },
  {
    key: 'bow',
    name: 'Arco de Caza',
    category: 'Armas',
    icon: '🏹',
    description: 'Arma a distancia con daño balanceado.',
    requirements: { wood: 2, fiber: 2 }
  },
  {
    key: 'weapon',
    name: 'Espada de Hierro',
    category: 'Armas',
    icon: '⚔️',
    description: 'Arma cuerpo a cuerpo forjada con filo y daño.',
    requirements: { wood: 2, ore2: 3 }
  },
  {
    key: 'chestplate',
    name: 'Pechera de Hierro',
    category: 'Armaduras',
    icon: '🛡️',
    description: 'Armadura pesada (+Defensa y +Vida).',
    requirements: { ore2: 5 }
  },
  {
    key: 'helmet',
    name: 'Casco de Hierro',
    category: 'Armaduras',
    icon: '⛑️',
    description: 'Protección para la cabeza con defensa.',
    requirements: { ore2: 2 }
  },
  {
    key: 'ring',
    name: 'Anillo Forjado',
    category: 'Accesorios',
    icon: '💍',
    description: 'Joya mágica con stats aleatorios.',
    requirements: { ore2: 1, ore1: 2 }
  },
  {
    key: 'amulet',
    name: 'Amuleto de Oro',
    category: 'Accesorios',
    icon: '🧿',
    description: 'Reliquia dorada con altos atributos pasivos.',
    requirements: { ore1: 3 }
  },
  {
    key: 'superior_essence',
    name: 'Esencia Superior',
    category: 'Especial',
    icon: '💎',
    goldCost: 1000,
    description: 'Transmuta 4 Esencias Comunes (+1.000g).',
    requirements: { essence: 4 }
  }
];

function renderResourceIcon(matId) {
  if (matId === 'wood') return '🪵';
  if (matId === 'stone') return '🪨';
  if (matId === 'fiber') return '🧵';
  if (matId === 'ore2') return '⛏️';
  if (matId === 'ore1') return '🪙';
  if (matId === 'essence') return '✨';
  if (matId === 'superior_essence') return '💎';
  return '📦';
}

function renderResourceName(matId) {
  if (matId === 'wood') return 'Madera';
  if (matId === 'stone') return 'Piedra';
  if (matId === 'fiber') return 'Hilo/Fibra';
  if (matId === 'ore2') return 'Hierro';
  if (matId === 'ore1') return 'Oro';
  if (matId === 'essence') return 'Esencia';
  if (matId === 'superior_essence') return 'Esencia Sup.';
  return matId;
}

function FloatingItemTooltip({ activeTooltip, inventory }) {
  if (!activeTooltip) return null;
  const item = activeTooltip.slot ? inventory[activeTooltip.slot] : activeTooltip.item;
  if (!item) return null;
  const { rect } = activeTooltip;
  if (!rect) return null;

  const isOrb = item.slot === 'orb' || item.type === 'orb' || (item.id && item.id.startsWith('orb_'));
  const tooltipWidth = isOrb ? 260 : 220;
  const padding = 10;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let left = rect.left + rect.width / 2 - tooltipWidth / 2;
  if (left < padding) left = padding;
  if (left + tooltipWidth > viewportWidth - padding) {
    left = viewportWidth - padding - tooltipWidth;
  }

  const estimatedHeight = isOrb ? 300 : 150;
  let top = rect.top - estimatedHeight - 8;

  // Flip below slot if too close to top of screen
  if (top < padding) {
    top = rect.bottom + 8;
  }

  if (top + estimatedHeight > viewportHeight - padding) {
    top = Math.max(padding, viewportHeight - padding - estimatedHeight);
  }

  const basePrice = item.price ?? RESOURCE_SELL_PRICES[item.id] ?? 0;
  const amount = item.amount || 1;
  const totalSell = Math.floor(basePrice * 0.5) * amount;

  return (
    <div
      className="inv-item-tooltip-floating"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${tooltipWidth}px`,
        borderColor: isOrb ? (item.color || '#a855f7') : undefined,
        boxShadow: isOrb ? `0 10px 30px rgba(0, 0, 0, 0.85), 0 0 16px ${item.color || '#a855f7'}44` : undefined
      }}
    >
      <div className={`inv-item-name rarity-${item.rarityName || 'normal'}`} style={isOrb ? { color: item.color || '#a855f7' } : {}}>
        {item.name}
      </div>
      
      {item.rarityName && !isOrb && (
        <div style={{fontSize: '10px', color: '#94a3b8', marginBottom: '6px', textTransform: 'uppercase', textAlign: 'center'}}>
          Rareza: {item.rarityName === 'normal' ? 'Normal' : item.rarityName === 'magic' ? 'Mágico' : item.rarityName === 'rare' ? 'Raro' : 'Legendario'}
        </div>
      )}
      
      {item.stats && !isOrb && (() => {
        const STAT_LABELS = {
          attack: 'Ataque',
          defense: 'Defensa',
          maxHp: 'Vida Máx.',
          speed: 'Velocidad',
          regen: 'Regeneración',
          critChance: 'Prob. Crítico',
          critDamage: 'Daño Crítico',
          penetration: 'Penetración',
          magicDamage: 'Daño Mágico',
          magicCastSpeed: 'Vel. Lanzamiento Mágico',
          magicCritChance: 'Prob. Crítico Mágico',
          magicCritDamage: 'Daño Crítico Mágico'
        };
        return (
        <div className="inv-item-stats">
          {Object.entries(item.stats).map(([k, v]) => (
            <span key={k} className="stat-badge">
              +{typeof v === 'number' && v < 1 && k !== 'speed' ? Math.round(v * 100) + '%' : v} {STAT_LABELS[k] || k}
            </span>
          ))}
        </div>
        );
      })()}
      
      {item.description && !isOrb && (
        <div className="item-desc" style={item.rarityName === 'legendary' ? { color: '#fbbf24', fontStyle: 'italic', textShadow: '0 0 6px rgba(251,191,36,0.4)' } : {}}>
          "{item.description}"
        </div>
      )}

      {/* ── ORB UPGRADES & STATS DISPLAY ── */}
      {isOrb && (() => {
        const orbLevel = item.orbLevel || 1;
        const orbXP = Math.floor(item.orbXP || 0);
        const orbXPToNext = item.orbXPToNext || 100;
        const orbStats = item.orbStats || {};
        const rangeBonus = orbStats.rangeBonus || 0;
        const cooldownBonus = Math.abs(orbStats.cooldownBonus || 0);
        const speedBonus = orbStats.speedBonus || 0;
        const damageBonus = Math.round((orbStats.damageBonus || 0) * 100);

        const hasStats = rangeBonus > 0 || cooldownBonus > 0 || speedBonus > 0 || damageBonus > 0;
        
        // Element and class info
        const orbColor = item.color || '#a855f7';
        let orbClass = 'Mago';
        let orbElem = 'Arcano';
        let orbIcon = '🔮';
        if (item.id === 'orb_green' || orbColor === '#22c55e' || (item.name && item.name.toLowerCase().includes('verde'))) {
          orbClass = 'Arquero'; orbElem = 'Naturaleza'; orbIcon = '🟢';
        } else if (item.id === 'orb_yellow' || orbColor === '#eab308' || (item.name && item.name.toLowerCase().includes('amarill'))) {
          orbClass = 'Lightning'; orbElem = 'Trueno'; orbIcon = '⚡';
        } else if (item.id === 'orb_blue' || orbColor === '#3b82f6' || (item.name && item.name.toLowerCase().includes('azul'))) {
          orbClass = 'Ice'; orbElem = 'Hielo'; orbIcon = '❄️';
        } else if (item.id === 'orb_red' || orbColor === '#ef4444' || (item.name && item.name.toLowerCase().includes('rojo'))) {
          orbClass = 'Fire'; orbElem = 'Fuego'; orbIcon = '🔥';
        }

        // Active skills resolution (tier 2 replaces tier 1)
        const upgrades = item.orbUpgrades || [];
        const skillsToShow = [];
        
        // Net
        if (upgrades.includes('skill_net_2')) {
          skillsToShow.push({ id: 'skill_net_2', icon: '🕸️', name: 'Red Avanzada (Tier 2)', desc: 'Inmoviliza al enemigo por 1.300ms cada 6 impactos.' });
        } else if (upgrades.includes('skill_net')) {
          skillsToShow.push({ id: 'skill_net', icon: '🕸️', name: 'Red Enraizadora (Tier 1)', desc: 'Inmoviliza al enemigo por 800ms cada 6 impactos.' });
        }
        
        // Deathray
        if (upgrades.includes('skill_deathray_2')) {
          skillsToShow.push({ id: 'skill_deathray_2', icon: '☠️', name: 'Rayo Mortal Avanzado (Tier 2)', desc: '5% de probabilidad de muerte instantánea por impacto.' });
        } else if (upgrades.includes('skill_deathray')) {
          skillsToShow.push({ id: 'skill_deathray', icon: '☠️', name: 'Rayo Mortal (Tier 1)', desc: '3% de probabilidad de muerte instantánea por impacto.' });
        }

        // Chain
        if (upgrades.includes('skill_chain_2')) {
          skillsToShow.push({ id: 'skill_chain_2', icon: '⚡', name: 'Rayo en Cadena Avanzado (Tier 2)', desc: 'El rayo salta a hasta 3 enemigos cercanos.' });
        } else if (upgrades.includes('skill_chain')) {
          skillsToShow.push({ id: 'skill_chain', icon: '⚡', name: 'Rayo en Cadena (Tier 1)', desc: 'El rayo salta a hasta 2 enemigos cercanos (120px).' });
        }

        // Slow
        if (upgrades.includes('skill_slow_2')) {
          skillsToShow.push({ id: 'skill_slow_2', icon: '❄️', name: 'Escarcha Avanzada (Tier 2)', desc: 'Ralentiza un 50% la velocidad enemiga por 3 segundos.' });
        } else if (upgrades.includes('skill_slow')) {
          skillsToShow.push({ id: 'skill_slow', icon: '❄️', name: 'Escarcha (Tier 1)', desc: 'Ralentiza un 50% la velocidad enemiga por 2 segundos.' });
        }

        // Burn
        if (upgrades.includes('skill_burn_2')) {
          skillsToShow.push({ id: 'skill_burn_2', icon: '🔥', name: 'Quemadura Avanzada (Tier 2)', desc: 'Quema por 3.5s con daño continuo aumentado x1.5.' });
        } else if (upgrades.includes('skill_burn')) {
          skillsToShow.push({ id: 'skill_burn', icon: '🔥', name: 'Quemadura (Tier 1)', desc: 'Quema al objetivo por 3.5s con daño continuo (DoT).' });
        }

        // ASCENDED Mega Stat (Nivel 6)
        if (upgrades.includes('stat_range_mega')) {
          skillsToShow.push({ id: 'stat_range_mega', icon: '🎯', name: 'ASCENDED: Rango Ascendido', desc: '+100 px de rango permanente.' });
        } else if (upgrades.includes('stat_cooldown_mega')) {
          skillsToShow.push({ id: 'stat_cooldown_mega', icon: '⚡', name: 'ASCENDED: Velocidad de Ataque Ascendida', desc: '-200 ms de cooldown (mínimo 100 ms).' });
        } else if (upgrades.includes('stat_speed_mega')) {
          skillsToShow.push({ id: 'stat_speed_mega', icon: '☄️', name: 'ASCENDED: Velocidad de Proyectil Ascendida', desc: '+8 px/tick de velocidad de proyectil.' });
        } else if (upgrades.includes('stat_damage_mega')) {
          skillsToShow.push({ id: 'stat_damage_mega', icon: '💥', name: 'ASCENDED: Daño Ascendido', desc: '+50% de daño de impacto permanente.' });
        }

        // GOD TIER Definitiva (Nivel 7)
        if (upgrades.includes('skill_god_natures_apocalypse')) {
          skillsToShow.push({ id: 'skill_god_natures_apocalypse', icon: '🌿', name: "GOD TIER: Nature's Apocalypse", desc: '192 flechas radiales en 8 oleadas (360°), penetra hasta 3 enemigos (0.40D).' });
        } else if (upgrades.includes('skill_god_absolute_annihilation')) {
          skillsToShow.push({ id: 'skill_god_absolute_annihilation', icon: '🔮', name: 'GOD TIER: Absolute Annihilation', desc: 'Descarga arcana de 3D que ejecuta débiles y hasta 8% en élites.' });
        } else if (upgrades.includes('skill_god_divine_cataclysm')) {
          skillsToShow.push({ id: 'skill_god_divine_cataclysm', icon: '⚡', name: 'GOD TIER: Divine Cataclysm', desc: 'Rayos de 3.2D con cadenas de 0.8D (33%, máx 8 saltos) y 20% stun.' });
        } else if (upgrades.includes('skill_god_absolute_zero')) {
          skillsToShow.push({ id: 'skill_god_absolute_zero', icon: '❄️', name: 'GOD TIER: Absolute Zero', desc: 'Congela (x2 daño recibido) + 4 oleadas de hielo (0.35D c/u).' });
        } else if (upgrades.includes('skill_god_infernal_apocalypse')) {
          skillsToShow.push({ id: 'skill_god_infernal_apocalypse', icon: '🔥', name: 'GOD TIER: Infernal Apocalypse', desc: 'Meteoritos de 2.6D + zonas de fuego 4s (0.25D/s, máx 1D).' });
        }

        const hasAnyUpgrades = hasStats || skillsToShow.length > 0;

        return (
          <div style={{ marginTop: '8px', borderTop: `1px solid ${orbColor}55`, paddingTop: '8px' }}>
            {/* Class & Level Badge */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '11px', color: orbColor, fontWeight: 'bold' }}>
                {orbIcon} {orbClass} ({orbElem})
              </span>
              <span style={{ fontSize: '11px', color: orbLevel >= 7 ? '#e879f9' : '#fbbf24', fontWeight: 'bold', background: orbLevel >= 7 ? 'rgba(168,85,247,0.22)' : 'rgba(251,191,36,0.15)', padding: '1px 6px', borderRadius: '4px' }}>
                Nv. {orbLevel}/7
              </span>
            </div>

            {/* EXP Bar */}
            {orbLevel < 7 ? (
              <div style={{ marginBottom: '8px' }}>
                {orbLevel === 6 && (
                  <div style={{ fontSize: '10px', color: '#fbbf24', textAlign: 'center', marginBottom: '3px', fontWeight: 'bold', letterSpacing: '0.5px' }}>
                    ✨ ASCENDED
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8', marginBottom: '2px' }}>
                  <span>Progreso de EXP</span>
                  <span>{orbXP} / {orbXPToNext} EXP</span>
                </div>
                <div style={{ height: '5px', background: 'rgba(0,0,0,0.5)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', background: orbColor, width: `${Math.min(100, (orbXP / orbXPToNext) * 100)}%` }} />
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '10px', color: '#e879f9', textAlign: 'center', marginBottom: '8px', fontWeight: 'bold', letterSpacing: '0.5px' }}>
                👑 GOD TIER — MAX LEVEL
              </div>
            )}

            {/* Stats Upgrades */}
            {hasStats && (
              <div style={{ marginBottom: '8px' }}>
                <div style={{ fontSize: '10px', color: '#cbd5e1', fontWeight: 'bold', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  📈 Atributos Mejorados:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  {rangeBonus > 0 && (
                    <div style={{ fontSize: '11px', color: '#38bdf8', background: 'rgba(56,189,248,0.1)', padding: '2px 6px', borderRadius: '4px', borderLeft: '2px solid #38bdf8' }}>
                      🎯 <strong>+{rangeBonus}px</strong> Rango de Disparo
                    </div>
                  )}
                  {cooldownBonus > 0 && (
                    <div style={{ fontSize: '11px', color: '#fbbf24', background: 'rgba(251,191,36,0.1)', padding: '2px 6px', borderRadius: '4px', borderLeft: '2px solid #fbbf24' }}>
                      ⚡ <strong>-{cooldownBonus}ms</strong> Cooldown (Ataque Rápido)
                    </div>
                  )}
                  {speedBonus > 0 && (
                    <div style={{ fontSize: '11px', color: '#4ade80', background: 'rgba(74,222,128,0.1)', padding: '2px 6px', borderRadius: '4px', borderLeft: '2px solid #4ade80' }}>
                      🏹 <strong>+{speedBonus}px/t</strong> Vel. de Proyectil
                    </div>
                  )}
                  {damageBonus > 0 && (
                    <div style={{ fontSize: '11px', color: '#f87171', background: 'rgba(248,113,113,0.1)', padding: '2px 6px', borderRadius: '4px', borderLeft: '2px solid #f87171' }}>
                      💥 <strong>+{damageBonus}%</strong> Daño de Impacto
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Special Skills */}
            {skillsToShow.length > 0 && (
              <div style={{ marginBottom: '6px' }}>
                <div style={{ fontSize: '10px', color: '#cbd5e1', fontWeight: 'bold', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  ✨ Habilidades Desbloqueadas:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {skillsToShow.map(skill => (
                    <div key={skill.id} style={{ background: 'rgba(255,255,255,0.06)', borderRadius: '4px', padding: '5px 7px', border: `1px solid ${orbColor}44` }}>
                      <div style={{ fontSize: '11px', fontWeight: 'bold', color: orbColor, display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span>{skill.icon}</span>
                        <span>{skill.name}</span>
                      </div>
                      <div style={{ fontSize: '10px', color: '#e2e8f0', marginTop: '2px', lineHeight: '1.25' }}>
                        {skill.desc}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Hint if level 1 without upgrades */}
            {!hasAnyUpgrades && (
              <div style={{ fontSize: '10px', color: '#94a3b8', fontStyle: 'italic', textAlign: 'center', padding: '4px 0', borderTop: '1px dashed rgba(255,255,255,0.1)', marginTop: '4px' }}>
                💡 Elimina enemigos para subir de nivel y desbloquear mejoras de atributos y habilidades.
              </div>
            )}
          </div>
        );
      })()}

      {item.slot === 'fruit' && (() => {
        const isGolden = item.isGolden || item.id === 'golden_fruit' || (item.id && item.id.startsWith('golden_')) || (item.name && item.name.toLowerCase().includes('dorad'));
        return (
          <div style={{ marginTop: '6px', fontSize: '11px', borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '6px' }}>
            {item.heal > 0 && (
              <div style={{ color: isGolden ? '#fbbf24' : '#4ade80', marginBottom: '2px' }}>
                ❤️ Cura: <strong>+{item.heal} HP</strong>
                {isGolden && <span style={{ color: '#fbbf24', marginLeft: '6px', fontWeight: 'bold' }}>✨ x2 (DORADA)</span>}
              </div>
            )}
            {item.stamina > 0 && (
              <div style={{ color: '#38bdf8' }}>
                ⚡ Estamina: <strong>+{item.stamina}</strong>
              </div>
            )}
            {isGolden && (
              <div style={{ color: '#fbbf24', fontSize: '10px', marginTop: '4px', fontStyle: 'italic' }}>
                ✨ Fruta Dorada rara de árboles
              </div>
            )}
          </div>
        );
      })()}
      
      {totalSell > 0 && (
        <div style={{ marginTop: '6px', fontSize: '10px', color: '#fbbf24', borderTop: '1px solid rgba(255,255,255,0.15)', paddingTop: '4px', textAlign: 'center' }}>
          🪙 Vender: <strong>{totalSell}g</strong>{amount > 1 ? ` (${amount}×${Math.floor(basePrice * 0.5)}g)` : ''}
        </div>
      )}
    </div>
  );
}


export default function App() {
  const canvasRef = useRef(null);
  const socketRef = useRef(null);
  // Bootstrap Anticipado: assets y socket pre-cargados en pantalla de selección
  const preloadedAssetsRef = useRef(null); // { slime: Image, ghost: Image, ... }
  const preloadedSocketRef = useRef(null); // socket pre-conectado (sin join)
  
  // Cachés globales compartidos entre Bootstrap Phase y Playing Phase
  const minimapDataRef = useRef(null);
  const minimapCanvasRef = useRef(null);
  const chunkCanvasCacheRef = useRef(new Map()); // 'cx_cy' -> canvas 1000x1000
  const loadedChunkKeysRef = useRef(new Set()); // Chunks pedidos al servidor
  const chunkRenderQueueRef = useRef([]); // Cola de chunks por dibujar
  const clientStaticEntitiesRef = useRef({ trees: {}, obstacles: {}, chests: {} });
  const staticChunkIndexRef = useRef(new Map());

  const indexStaticChunkMap = (category, mapObj) => {
    if (!mapObj) return;
    const idx = staticChunkIndexRef.current;
    for (const id in mapObj) {
      const item = mapObj[id];
      if (!item) continue;
      const key = `${Math.floor(item.x / 1000)}_${Math.floor(item.y / 1000)}`;
      let bucket = idx.get(key);
      if (!bucket) {
        bucket = { trees: {}, obstacles: {}, chests: {} };
        idx.set(key, bucket);
      }
      bucket[category][id] = item;
    }
  };

  const removeStaticChunkItem = (category, id, item) => {
    if (!item) return;
    const key = `${Math.floor(item.x / 1000)}_${Math.floor(item.y / 1000)}`;
    const bucket = staticChunkIndexRef.current.get(key);
    if (bucket && bucket[category]) delete bucket[category][id];
  };

  // ─── Auth / game phase ───
  const [gamePhase, setGamePhase]     = useState('login'); // 'login' | 'characters' | 'playing'
  const [bootstrapState, setBootstrapState] = useState('IDLE'); // 'IDLE' | 'PREPARING_WORLD' | 'READY'
  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [authSession, setAuthSession] = useState(null);    // { token, username, userId }
  const [characters, setCharacters]   = useState([]);
  const [selectedChar, setSelectedChar] = useState(null);
  const [authForm, setAuthForm]       = useState({ username: '', password: '', mode: 'login' });
  const [authError, setAuthError]     = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharClass, setNewCharClass] = useState('Guerrero');
  const [newCharSkin, setNewCharSkin] = useState('recruit'); // 'recruit' (Hombre 3D) | 'recruit_female' (Mujer 3D)
  const [showNewChar, setShowNewChar] = useState(false);
  const [isLoadingChars, setIsLoadingChars] = useState(false);
  const [isCreatingChar, setIsCreatingChar] = useState(false);
  const [showDebugHud, setShowDebugHud] = useState(false);

  const CLASS_EMOJIS = { Guerrero: '⚔️', Mago: '🧙', Arquero: '🏹', Lightning: '⚡', Ice: '❄️', Fire: '🔥' };

  function getCharSkin(char) {
    if (!char) return 'default';
    if (char.equipment?.skin === 'base1' || char.stats_base?.skin === 'base1' || char.skin === 'base1') return 'base1';
    if (char.equipment?.skin === 'recruit_female' || char.stats_base?.skin === 'recruit_female' || char.skin === 'recruit_female') return 'recruit_female';
    if (char.equipment?.skin === 'recruit' || char.stats_base?.skin === 'recruit' || char.skin === 'recruit') return 'recruit';
    if (char.id) {
      const saved = localStorage.getItem('isle_skin_' + char.id);
      if (saved === 'base1' || saved === 'recruit' || saved === 'recruit_female') return saved;
    }
    return 'default';
  }

  const API = window.location.hostname === 'localhost' ? 'http://localhost:3000' : '';

  // Recuperar sesión guardada al cargar
  useEffect(() => {
    const saved = localStorage.getItem('isle_session');
    if (saved) {
      try {
        const session = JSON.parse(saved);
        setAuthSession(session);
        fetchCharacters(session.token);
        setGamePhase('characters');
      } catch { localStorage.removeItem('isle_session'); }
    }
  }, []);

  async function fetchCharacters(token) {
    try {
      setIsLoadingChars(true);
      const r = await fetch(`${API}/api/characters`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!r.ok) {
        if (r.status === 401) {
          setAuthError('Tu sesión ha expirado. Por favor, vuelve a iniciar sesión.');
          logout();
        }
        return;
      }
      const data = await r.json();
      if (Array.isArray(data)) setCharacters(data);
    } catch {} finally {
      setIsLoadingChars(false);
    }
  }

  async function handleAuth(e) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    const { username, password, mode } = authForm;
    try {
      const r = await fetch(`${API}/api/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await r.json();
      if (!r.ok) { setAuthError(data.error || 'Error'); setAuthLoading(false); return; }
      const session = { token: data.token, username: data.username, userId: data.userId };
      localStorage.setItem('isle_session', JSON.stringify(session));
      setAuthSession(session);
      await fetchCharacters(data.token);
      setGamePhase('characters');
    } catch { setAuthError('Error de conexión'); }
    setAuthLoading(false);
  }

  async function handleCreateChar(e) {
    e.preventDefault();
    if (!newCharName.trim() || isCreatingChar) return;
    setIsCreatingChar(true);
    try {
      const randomSkinColor = Math.floor(Math.random() * 10);
      const randomClothesColor = Math.floor(Math.random() * 10);
      const r = await fetch(`${API}/api/characters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authSession.token}` },
        body: JSON.stringify({
          name: newCharName.trim(),
          char_class: 'Guerrero',
          skin: newCharSkin,
          skinColor: randomSkinColor,
          clothesColor: randomClothesColor
        }),
      });
      const data = await r.json();
      if (!r.ok) { alert(data.error); return; }
      if (data && data.id) {
        localStorage.setItem('isle_skin_' + data.id, newCharSkin);
        localStorage.setItem('isle_skinColor_' + data.id, String(data.equipment?.skinColor ?? randomSkinColor));
        localStorage.setItem('isle_clothesColor_' + data.id, String(data.equipment?.clothesColor ?? randomClothesColor));
        data.skin = newCharSkin;
        data.skinColor = data.equipment?.skinColor ?? randomSkinColor;
        data.clothesColor = data.equipment?.clothesColor ?? randomClothesColor;
        data.equipment = {
          ...(data.equipment || {}),
          skin: newCharSkin,
          skinColor: data.skinColor,
          clothesColor: data.clothesColor
        };
      }
      setCharacters(prev => [...prev, data]);
      setSelectedChar(data); // Auto-seleccionar el personaje recién creado
      setNewCharName('');
      setNewCharSkin('recruit');
      setShowNewChar(false);
    } finally {
      setIsCreatingChar(false);
    }
  }

  async function handleDeleteChar(id) {
    if (!confirm('¿Eliminar este personaje? ¡Es permanente!')) return;
    await fetch(`${API}/api/characters/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    setCharacters(prev => prev.filter(c => c.id !== id));
    if (selectedChar?.id === id) setSelectedChar(null);
  }

  function logout() {
    localStorage.removeItem('isle_session');
    setAuthSession(null);
    setGamePhase('login');
    setCharacters([]);
    setSelectedChar(null);
    socketRef.current?.disconnect();
  }

  // ─── Game stats ───
  const [isConnected, setIsConnected] = useState(false);
  const [ping, setPing] = useState(0);
  const staminaBarRef = useRef(null);
  const [playerStats, setPlayerStats] = useState({
    level: 1, exp: 0, expToNext: 100, gold: 0, hp: 100, maxHp: 100,
    stamina: 100, maxStamina: 100,
    attack: 5, defense: 0, speed: 4.5, critChance: 0.05, critDamage: 1.5
  });
  const [inventory, setInventory] = useState({ weapon: null, helmet: null, chestplate: null, ring1: null, ring2: null, amulet: null, orb: null });
  const [shopItems, setShopItems] = useState([]);
  const [showShop, setShowShop] = useState(false);
  const [shopTab, setShopTab] = useState('buy');
  const [nearMerchant, setNearMerchant] = useState(false);
  const nearMerchantRef = useRef(false);
  const merchantQuoteRef = useRef(null);
  const showShopRef = useRef(false);
  useEffect(() => { showShopRef.current = showShop; }, [showShop]);
  const [showInventory, setShowInventory] = useState(false);
  const [showRecipeBook, setShowRecipeBook] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [activeTooltip, setActiveTooltip] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatFocused, setChatFocused] = useState(false);
  const [showChatMsgs, setShowChatMsgs] = useState(false);
  const [playersList, setPlayersList] = useState([]);
  const [showPlayersMenu, setShowPlayersMenu] = useState(false);
  const [playerNameInput, setPlayerNameInput] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [showEventsPanel, setShowEventsPanel] = useState(true);
  const [isCrafting, setIsCrafting] = useState(false);
  const [craftResultItem, setCraftResultItem] = useState(null);
  const [showFullMap, setShowFullMap] = useState(false);
  const [orbLevelUpData, setOrbLevelUpData] = useState(null);
  const [orbGodUnlockData, setOrbGodUnlockData] = useState(null);
  const [godCooldownTick, setGodCooldownTick] = useState(Date.now());
  const godVfxRef = useRef([]);
  const chatHideTimer = useRef(null);
  const chatEndRef = useRef(null);
  const floatingTextsRef = useRef([]);
  const inventoryRef = useRef({ weapon: null, helmet: null, chestplate: null, ring1: null, ring2: null, amulet: null, orb: null });

  // Ticker liviano para actualizar el contador visual del cooldown GOD TIER en el HUD
  useEffect(() => {
    const cdUntil = inventory?.orb?.godTierCooldownUntil || 0;
    if (cdUntil <= Date.now()) return;
    const t = setInterval(() => {
      const now = Date.now();
      setGodCooldownTick(now);
      if (now >= cdUntil) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [inventory?.orb?.godTierCooldownUntil, inventory?.orb?.id]);

  const addNotification = (message, type = 'info') => {
    const id = Date.now() + Math.random();
    setNotifications(prev => [...prev, { id, message, type }]);
    setTimeout(() => setNotifications(prev => prev.filter(n => n.id !== id)), 3500);
  };

  // Conteo reactivo en tiempo real de recursos para verificar recetas de crafteo
  const resourceCounts = useMemo(() => {
    const counts = {};
    const allSlots = [
      ...Array.from({ length: 20 }, (_, i) => `inv${i}`),
      'craft0', 'craft1', 'craft2', 'craft3'
    ];
    for (const s of allSlots) {
      const it = inventory[s];
      if (it && it.slot === 'resource') {
        counts[it.id] = (counts[it.id] || 0) + (it.amount || 1);
      }
    }
    return counts;
  }, [inventory]);

  useEffect(() => {
    if (gamePhase !== 'playing') return; // Solo conectar cuando se elige personaje
    const socketUrl = window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/';

    // Reutilizar socket pre-conectado del bootstrap, o crear uno nuevo si no existe
    let socket;
    if (preloadedSocketRef.current && preloadedSocketRef.current.connected) {
      // Bootstrap exitoso: actualizamos el auth con el characterId elegido y reutilizamos
      socket = preloadedSocketRef.current;
      socket.auth = { token: authSession?.token, characterId: selectedChar?.id };
      socket.emit('joinWithCharacter', { token: authSession?.token, characterId: selectedChar?.id });
      console.log('[Bootstrap] Reutilizando socket pre-conectado ✓');
    } else {
      // Fallback: crear socket nuevo (bootstrap no completado a tiempo)
      socket = io(socketUrl, {
        auth: selectedChar ? {
          token: authSession?.token,
          characterId: selectedChar.id,
        } : {}
      });
      console.log('[Bootstrap] Creando socket nuevo (bootstrap no listo).');
    }
    preloadedSocketRef.current = null; // Limpiar ref
    socketRef.current = socket;

    let myId = null;
    let serverWorld = { players: {}, mobs: [] };

    // --- CLIENT-SIDE PREDICTION ---
    // Posición local del jugador, actualizada a 60 FPS con el input actual.
    // Se reconcilia suavemente con cada snapshot autoritativo del servidor.
    const localPrediction = { x: 0, y: 0, initialized: false };
    let localSpeed = 5.5; // Se sincroniza con statsTotal.speed en cada snapshot
    // Buffer circular de historial de posiciones para reconciliación exacta con RTT
    // Circular buffer de historial de posición (O(1) push/read, sin GC)
    const POS_HIST_SIZE = 64;
    const posHistBuf = new Array(POS_HIST_SIZE);
    let posHistHead = 0; // próximo índice de escritura
    let posHistLen = 0;  // cantidad de entradas válidas

    // Mapa local de timestamps de aparición de drops (keyed by drop.id).
    // Desacopla la animación visual del reloj del servidor (evita clock drift).
    const dropLocalSpawnTimes = new Map();
    const puddleLocalSpawnTimes = new Map();
    const clientStaticEntities = clientStaticEntitiesRef.current;

    // --- GAME FEEL: VISUAL OFFSETS ---
    // Capa visual pura, no afecta la física ni la reconciliación con el servidor.
    let visualBump = { active: false, x: 0, y: 0, time: 0 };
    const localEntityBumps = new Map(); // Guarda el timestamp de impacto por ID de entidad
    const PLAYER_SIZE = 14;

    // --- FUNCIONES UTILITARIAS PARA PREDICCIÓN ---
    // Función ultra-ligera de colisión estática local para evitar predecir entrar en árboles/paredes
    // Opcionalmente recibe `outHit` para reportar contra qué chocamos (solo para feedback visual)
    function isWalkableLocal(x, y, outHit = null) {
      const hw = PLAYER_SIZE / 2;
      const hh = PLAYER_SIZE / 2;
      const playerCX = x + hw;
      const playerCY = y + hh;
      const MARGIN = 1; // Un mínimo margen extra en cliente para evitar "pegajosidad"

      // Paredes del mundo
      const WORLD_WIDTH = minimapDataRef.current?.worldWidth || 14000;
      const WORLD_HEIGHT = minimapDataRef.current?.worldHeight || 9000;
      if (x - hw < 0 || x + hw > WORLD_WIDTH || y - hh < 0 || y + hh > WORLD_HEIGHT) return false;

      // Árboles y obstáculos (hitbox idéntica a server.js inPushRange)
      if (clientStaticEntities.trees) {
        for (const id in clientStaticEntities.trees) {
          const tree = clientStaticEntities.trees[id];
          const isWallVar = tree.variant && tree.variant.startsWith('wall');
          const isOak = (tree.variant === 'tree1' || tree.variant === 'oak');
          const is3DTree = isOak;
          const TREE_HB_HW = isWallVar ? 22 : (is3DTree ? 16 : 12);
          const TREE_HB_HH = isWallVar ? 6 : 7;
          // 3D Tree (Roble / Pino): hitbox solo en zona del tronco inferior (la copa no bloquea el paso)
          const ty = is3DTree ? tree.y - 1 : tree.y + 22;
          
          if (Math.abs(playerCX - tree.x) < TREE_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < TREE_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      if (clientStaticEntities.obstacles) {
        for (const id in clientStaticEntities.obstacles) {
          const obs = clientStaticEntities.obstacles[id];
          const isWall = obs.variant && obs.variant.startsWith('wall');
          const isCactus3D = (obs.variant === 'cactus1' || obs.variant === 'cactus');
          const isStump3D = (obs.variant === 'btree1' || obs.variant === 'stump');
          const isVein3D = (obs.variant === 'vetaoro' || obs.variant === 'vetahierro');
          const OB_HB_HW = isWall ? 18 : (isCactus3D ? 13 : (isStump3D ? 16 : (isVein3D ? 19 : 12)));
          const OB_HB_HH = isWall ? 6 : (isVein3D ? 10 : 7);
          const ty = isCactus3D ? obs.y + 2 : (isStump3D ? obs.y - 1 : (isVein3D ? obs.y - 1 : obs.y + 22));
          
          if (Math.abs(playerCX - obs.x) < OB_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < OB_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      
      // Cofres (hitbox idéntica a server.js inPushRange)
      if (clientStaticEntities.chests) {
        for (const id in clientStaticEntities.chests) {
          const chest = clientStaticEntities.chests[id];
          const CHEST_HB_HW = 12;
          const CHEST_HB_HH = 6;
          const ty = chest.y + 6; // base del cofre
          
          if (Math.abs(playerCX - chest.x) < CHEST_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < CHEST_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      return true;
    }

    // Variantes mineables (deben mostrar ⛏️ y causar mining)
    const MINEABLE_VARIANTS = new Set([
      'tree1', 'tree2',
      'vetaoro', 'vetahierro', 'vetacarbon',
      'wall1', 'wall2', 'wall3', 'column1', 'column2', 'column3',
      'cactus1'
    ]);

    // Detecta proximidad con el mismo modelo que el servidor (circular/AABB real),
    // devuelve lista de { id, category, variant } que el jugador está tocando ahora mismo.
    function checkTouchingEntities(px, py) {
      const playerCX = px + PLAYER_SIZE / 2;
      const playerCY = py + PLAYER_SIZE / 2;
      const half = PLAYER_SIZE / 2;
      const MINE_MARGIN = 6; // Debe coincidir con el servidor
      const touching = [];

      if (clientStaticEntities.trees) {
        for (const id in clientStaticEntities.trees) {
          const tree = clientStaticEntities.trees[id];
          const isWall = tree.variant && tree.variant.startsWith('wall');
          const isOak = (tree.variant === 'tree1' || tree.variant === 'oak');
          const is3DTree = isOak;
          const HW = isWall ? 22 : (is3DTree ? 16 : 12);
          const HH = isWall ? 6 : 7;
          const hbCY = is3DTree ? tree.y - 1 : tree.y + 22;
          const dx = playerCX - tree.x;
          const dy = playerCY - hbCY;
          if (Math.abs(dx) < HW + half + MINE_MARGIN && Math.abs(dy) < HH + half + MINE_MARGIN) {
            touching.push({ id, category: 'trees', variant: tree.variant, x: tree.x, y: hbCY });
          }
        }
      }
      if (clientStaticEntities.obstacles) {
        for (const id in clientStaticEntities.obstacles) {
          const obs = clientStaticEntities.obstacles[id];
          const isWall = obs.variant && obs.variant.startsWith('wall');
          const isCactus3D = (obs.variant === 'cactus1' || obs.variant === 'cactus');
          const isStump3D = (obs.variant === 'btree1' || obs.variant === 'stump');
          const isVein3D = (obs.variant === 'vetaoro' || obs.variant === 'vetahierro');
          const HW = isWall ? 18 : (isCactus3D ? 13 : (isStump3D ? 16 : (isVein3D ? 19 : 12)));
          const HH = isWall ? 6 : (isVein3D ? 10 : 7);
          const hbCY = isCactus3D ? obs.y + 2 : (isStump3D ? obs.y - 1 : (isVein3D ? obs.y - 1 : obs.y + 22));
          const dx = playerCX - obs.x;
          const dy = playerCY - hbCY;
          if (Math.abs(dx) < HW + half + MINE_MARGIN && Math.abs(dy) < HH + half + MINE_MARGIN) {
            touching.push({ id, category: 'obstacles', variant: obs.variant, x: obs.x, y: hbCY });
          }
        }
      }
      if (clientStaticEntities.chests) {
        for (const id in clientStaticEntities.chests) {
          const chest = clientStaticEntities.chests[id];
          const dx = playerCX - chest.x;
          const dy = playerCY - (chest.y + 6);
          if (Math.abs(dx) < 12 + half + MINE_MARGIN && Math.abs(dy) < 6 + half + MINE_MARGIN) {
            touching.push({ id, category: 'chests', variant: 'chest', x: chest.x, y: chest.y + 6 });
          }
        }
      }
      if (serverWorld && serverWorld.mobs) {
        for (let i = 0; i < serverWorld.mobs.length; i++) {
          const m = serverWorld.mobs[i];
          if (!m.alive) continue;
          const mW = m.isElite ? 33 : 22;
          const mH = m.isElite ? 33 : 22;
          const mcX = m.x + mW / 2;
          const mcY = m.y + mH / 2;
          const dx = playerCX - mcX;
          const dy = playerCY - mcY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const hitDist = (Math.max(mW, mH) + PLAYER_SIZE) / 2 + 10;
          if (dist < hitDist) {
            touching.push({ id: m.id, category: 'mobs', variant: m.type, x: mcX, y: mcY });
          }
        }
      }
      return touching;
    }

    // --- CLIENT PROFILER ---
    const clientProfiler = {
      renderFrame: { sum: 0, count: 0, max: 0 },
      renderMap: { sum: 0, count: 0, max: 0 },
      renderDrops: { sum: 0, count: 0, max: 0 },
      renderEntities: { sum: 0, count: 0, max: 0 },
      renderParticles: { sum: 0, count: 0, max: 0 },
      processWorld: { sum: 0, count: 0, max: 0 },
      processChunk: { sum: 0, count: 0, max: 0 }
    };
    function profileBlock(name, startTime) {
      const t = performance.now() - startTime;
      const stat = clientProfiler[name];
      stat.sum += t;
      stat.count++;
      if (t > stat.max) stat.max = t;
    }

    let renderPlayers = {};
    const recruitRenderers = new Map(); // id -> RecruitRenderer (Three.js 3D)
    let inputs = { x: 0, y: 0, sprint: false };
    let lastInputs = { x: 0, y: 0, sprint: false };
    let localStamina = 100;
    let localExhausted = false;
    let canSprint = false;
    let localIsColliding = false;
    let localCollisionTargetAngle = null;
    const slashEffects = []; // { x, y, time, angle }
    let lastEmitTime = 0;
    let targetPos = null;
    let isPointerDown = false;
    let pointerScreenPos = { x: 0, y: 0 };
    let deadUntil = 0;
    // Archer target lock
    let localTargetId = null;
    const ARCHER_RANGE_CLIENT = 250;
    const ARROW_SPEED_CLIENT = 12; // must match server
    // --- CHUNK STREAMING SYSTEM ---
    // Reemplaza el mapCanvas gigante. Cada chunk es un canvas de 1000x1000px
    // que se renderiza una sola vez y se descarta cuando el jugador se aleja.
    const TILE_SIZE = 40;
    const CHUNK_SIZE = 1000; // px por chunk (mismo que servidor)
    const chunkCanvasCache = chunkCanvasCacheRef.current;
    const loadedChunkKeys = loadedChunkKeysRef.current;
    const chunkRenderQueue = chunkRenderQueueRef.current;
    let lastPlayerChunk = { cx: -1, cy: -1 }; // Último chunk donde estaba el jugador
    const CHUNK_LOAD_RADIUS = 2; // Cargar chunks en radio de 2 alrededor del jugador

    // --- SPRITES: Reutilizar los del Bootstrap si ya están pre-cargados ---
    const preAssets = preloadedAssetsRef.current || {};
    const getAsset = (name) => {
      if (preAssets[name]) return preAssets[name];
      const img = new Image(); img.src = `/sprites/${name}.png`; return img;
    };

    // Load mob sprites
    const slimeImg    = getAsset('slime');
    const ghostImg    = getAsset('ghost');
    const skeletonImg = getAsset('skeleton');
    const golemImg    = getAsset('golem');
    const playerImg   = getAsset('ch002');
    const chestImg    = getAsset('chest');
    const puddleImg   = getAsset('puddle_green');
    let slimeImgReady    = true;
    let ghostImgReady    = true;
    let skeletonImgReady = true;
    let golemImgReady    = true;
    let playerImgReady   = true;
    let chestImgReady    = true;
    let puddleImgReady   = true;

    // Load terrain sprites
    const grassImgs = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => getAsset(`grass${n}`));
    const sandImg  = getAsset('sand');
    const piso1Img = getAsset('piso1');
    const dustImg  = getAsset('dust');
    let sandImgReady  = true;
    let piso1ImgReady = true;
    let dustImgReady  = true;
    const onTerrainLoad = () => {
      chunkCanvasCache.clear();
      loadedChunkKeys.clear();
      lastPlayerChunk = { cx: -1, cy: -1 };
    };
    if (!dustImg.complete) dustImg.onload = onTerrainLoad;
    grassImgs.forEach(img => {
      if (img && !img.complete) img.onload = onTerrainLoad;
    });

    const resourceImgs = {
      pisogold:   getAsset('pisogold'),
      pisohierro: getAsset('pisohierro')
    };

    // Load tree and obstacle sprites
    const treeImgs = {};
    const treeReadyMap = {};
    ['tree1', 'tree2', 'vetaoro', 'vetahierro', 'stone4', 'btree1', 'cactus1',
     'wall1', 'wall2', 'wall3', 'column1', 'column2', 'column3'
    ].forEach(name => {
      const img = getAsset(name);
      treeImgs[name] = img;
      treeReadyMap[name] = true;
    });
    preloadedAssetsRef.current = null; // Liberar ref (ya no necesitamos guardarlos)

    // Spritesheet: 4 rows x 4 cols, 25x25px each (total 100x100)
    // Fila 0 = S (abajo), Fila 1 = W (arriba), Fila 2 = Derecha, Fila 3 = Izquierda
    const DIRECTION_ROW = { down: 0, up: 1, right: 2, left: 3 };

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));

    // initMap recibe minimapData (comprimido), NO el worldMap completo
    socket.on('initMap', (data) => {
      minimapDataRef.current = data;
      buildMinimapCanvas();
    });

    // --- TIME BUDGET SETTINGS & METRICS ---
    const CHUNK_BUILD_BUDGET_MS = 2;
    const ENABLE_CHUNK_METRICS = true;
    let chunkMetrics = {
      totalTime: 0,
      maxTime: 0,
      chunksBuilt: 0,
      totalFrameTime: 0,
      maxQueueSize: 0,
      exceededFrames: 0,
      framesProcessed: 0,
      printTimer: performance.now()
    };

    // La cola de chunks es referenciada globalmente para el bootstrap
    // chunkData: el servidor nos manda los tiles de los chunks solicitados
    socket.on('chunkData', (chunks) => {
      for (const chunk of chunks) {
        chunkRenderQueue.push(chunk);
        if (chunkRenderQueue.length > chunkMetrics.maxQueueSize) {
          chunkMetrics.maxQueueSize = chunkRenderQueue.length;
        }
        
        // Agregar entidades estáticas a la memoria local (Phase 2)
        if (chunk.trees) { Object.assign(clientStaticEntities.trees, chunk.trees); indexStaticChunkMap('trees', chunk.trees); }
        if (chunk.obstacles) { Object.assign(clientStaticEntities.obstacles, chunk.obstacles); indexStaticChunkMap('obstacles', chunk.obstacles); }
        if (chunk.chests) { Object.assign(clientStaticEntities.chests, chunk.chests); indexStaticChunkMap('chests', chunk.chests); }
      }
    });

    socket.on('staticUpdate', (update) => {
      const categoryMap = clientStaticEntities[update.category];
      if (!categoryMap) return;
      if (update.type === 'delete') {
        removeStaticChunkItem(update.category, update.id, categoryMap[update.id]);
        delete categoryMap[update.id];
      } else if (update.type === 'add') {
        categoryMap[update.id] = update.data;
        indexStaticChunkMap(update.category, { [update.id]: update.data });
      }
    });

    // Dibuja el minimapa estático 1 sola vez a partir de minimapDataRef.current
    const buildMinimapCanvas = () => {
      if (!minimapDataRef.current) return;
      const { rows, cols, data } = minimapDataRef.current;
      minimapCanvasRef.current = document.createElement('canvas');
      minimapCanvasRef.current.width = cols;
      minimapCanvasRef.current.height = rows;
      const mCtx = minimapCanvasRef.current.getContext('2d');
      const TILE_COLORS_MM = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c', 7:'#a68a5c' };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const color = TILE_COLORS_MM[data[r][c]];
          if (!color) continue; // Agua = fondo oscuro, no dibujamos
          mCtx.fillStyle = color;
          mCtx.fillRect(c, r, 1, 1);
        }
      }
    };

    // Renderiza los tiles de un chunk a su canvas offline
    const renderChunkToCanvas = (chunk) => {
      const { cx, cy, startCol, startRow, tiles } = chunk;
      const key = `${cx}_${cy}`;
      let chunkCanvas = chunkCanvasCache.get(key);
      if (!chunkCanvas) {
        chunkCanvas = document.createElement('canvas');
        chunkCanvas.width = CHUNK_SIZE;
        chunkCanvas.height = CHUNK_SIZE;
        chunkCanvasCache.set(key, chunkCanvas);
      }
      const chunkCtx = chunkCanvas.getContext('2d');
      chunkCtx.fillStyle = '#0d2c4c'; // Agua base
      chunkCtx.fillRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
      for (let r = 0; r < tiles.length; r++) {
        for (let c = 0; c < tiles[r].length; c++) {
          const tile = tiles[r][c];
          if (tile === 0) continue; // Agua ya es el fondo
          const tx = c * TILE_SIZE;
          const ty = r * TILE_SIZE;
          switch(tile) {
            case 1: { // Pasto (usar aleatoriamente grass1..grass9 de forma determinística por coordenadas)
              const tileX = (startCol !== undefined ? startCol : cx * 25) + c;
              const tileY = (startRow !== undefined ? startRow : cy * 25) + r;
              const gIdx = Math.abs((tileX * 73856093) ^ (tileY * 19349663)) % grassImgs.length;
              const gImg = grassImgs[gIdx];
              if (gImg && (gImg.complete ? gImg.naturalWidth > 0 : true)) {
                chunkCtx.drawImage(gImg, tx, ty, TILE_SIZE, TILE_SIZE);
              } else {
                chunkCtx.fillStyle = (c + r) % 2 === 0 ? '#22c55e' : '#20b55a';
                chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              }
              break;
            }
            case 2: // Arena
              if (sandImgReady) { chunkCtx.drawImage(sandImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#fde047'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
            case 3: // Roca
              chunkCtx.fillStyle = '#4b5563'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#374151'; chunkCtx.fillRect(tx+2, ty+2, TILE_SIZE-4, TILE_SIZE-4);
              break;
            case 4: { // Puente
              chunkCtx.fillStyle = '#b45309'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#92400e';
              for (let i = 4; i < TILE_SIZE; i += 8) chunkCtx.fillRect(tx, ty + i, TILE_SIZE, 1);
              break;
            }
            case 5: // Pared
              chunkCtx.fillStyle = '#3f3f46'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#52525b'; chunkCtx.fillRect(tx+1, ty+1, TILE_SIZE-2, TILE_SIZE-2);
              chunkCtx.fillStyle = '#3f3f46'; chunkCtx.fillRect(tx+4, ty+4, TILE_SIZE-8, TILE_SIZE-8);
              break;
            case 6: // Piso cabaña
              const pImg = piso1ImgReady ? piso1Img : null;
              if (pImg) { chunkCtx.drawImage(pImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#78716c'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
            case 7: // Camino polvo (dust)
              if (dustImgReady && dustImg.complete && dustImg.naturalWidth > 0) { chunkCtx.drawImage(dustImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#d4b483'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
          }
        }
      }
    };

    // Solicita al servidor los chunks visibles alrededor del jugador
    const requestVisibleChunks = (playerX, playerY) => {
      const pcx = Math.floor(playerX / CHUNK_SIZE);
      const pcy = Math.floor(playerY / CHUNK_SIZE);
      if (pcx === lastPlayerChunk.cx && pcy === lastPlayerChunk.cy) return; // No cambió de chunk
      lastPlayerChunk = { cx: pcx, cy: pcy };
      const needed = [];
      for (let dy = -CHUNK_LOAD_RADIUS; dy <= CHUNK_LOAD_RADIUS; dy++) {
        for (let dx = -CHUNK_LOAD_RADIUS; dx <= CHUNK_LOAD_RADIUS; dx++) {
          const cx = pcx + dx;
          const cy = pcy + dy;
          if (cx < 0 || cy < 0) continue;
          const key = `${cx}_${cy}`;
          if (!loadedChunkKeys.has(key)) {
            needed.push({ cx, cy });
            loadedChunkKeys.add(key); // Pre-marcar para evitar requests duplicados
          }
        }
      }
      if (needed.length > 0) socket.emit('requestChunks', needed);
    };

    socket.on('yourId', (id) => { myId = id; });
    socket.on('authError', (msg) => {
      alert('Error: ' + msg);
      setGamePhase('characters');
      setIsConnected(false);
    });

    socket.on('floatingText', (data) => {
      floatingTextsRef.current.push({ ...data, life: 1.0 });
    });

    socket.on('world', (world) => {
      const t0 = performance.now();
      
      const packetKb = (JSON.stringify(world).length / 1024).toFixed(2);
      const sTick = world.debug?.tickMs?.toFixed(2) || '0.00';
      const totalMobs = world.debug?.totalMobs ?? '?';
      const visibleMobs = world.debug?.visibleMobs ?? '?';
      const debugHud = document.getElementById('debug-hud-stats');
      if (debugHud) {
        debugHud.innerText = `World Packet: ${packetKb} KB | Server Tick: ${sTick} ms`;
      }
      const mobHud = document.getElementById('debug-hud-mobs');
      if (mobHud) {
        mobHud.innerText = `👾 Mobs: ${visibleMobs} visibles / ${totalMobs} total`;
      }

      serverWorld.players = world.players;
      serverWorld.mobs = world.mobs;
      // Debug: verify chain lightning fields arrive
      const chainMobs = (world.mobs || []).filter(m => m.chainLightningUntil);
      serverWorld.droppedItems = world.droppedItems;
      serverWorld.puddles = world.puddles;
      
      // Keep track of client-side spawn time to avoid clock desync issues
      if (world.projectiles) {
        for (const pid in world.projectiles) {
          const isNewProj = !serverWorld.projectiles || !serverWorld.projectiles[pid];
          if (isNewProj) {
            world.projectiles[pid].clientSpawnTime = Date.now();
            const p = world.projectiles[pid];
            if (p && p.ownerId && recruitRenderers.has(p.ownerId) && p.type !== 'god_arrow' && p.type !== 'chain_lightning' && p.type !== 'net') {
              const r = recruitRenderers.get(p.ownerId);
              if (r) {
                let shootAngle = null;
                if (p.vx !== undefined && p.vy !== undefined && (p.vx !== 0 || p.vy !== 0)) {
                  shootAngle = Math.atan2(p.vx, p.vy);
                } else if (p.targetX !== undefined && p.startX !== undefined) {
                  shootAngle = Math.atan2(p.targetX - p.startX, p.targetY - p.startY);
                }
                r.triggerShoot(shootAngle, p.type || 'arrow');
              }
            }
          } else {
            world.projectiles[pid].clientSpawnTime = serverWorld.projectiles[pid].clientSpawnTime;
          }
        }
      }
      serverWorld.projectiles = world.projectiles || {};
      serverWorld.floatingTexts = world.floatingTexts || [];

      // Invalidate target lock if mob is dead/gone
      if (localTargetId) {
        const targetMob = (serverWorld.mobs || []).find(m => m.id === localTargetId);
        if (!targetMob || !targetMob.alive) {
          localTargetId = null;
          socket.emit('setTarget', null);
        }
      }
      
      // Sync localTargetId with server-authoritative targetId (for auto-targeting)
      // When the server assigns a new target (e.g. auto-retarget after kill), re-emit
      // the current inputs immediately so there's no 1-tick movement gap (stutter fix).
      if (myId && world.players[myId]) {
        const serverTargetId = world.players[myId].targetId || null;
        if (serverTargetId !== localTargetId) {
          localTargetId = serverTargetId;
          // Re-emit current inputs immediately to avoid the server seeing a gap
          socket.emit('input', inputs);
        }
      }

      if (myId && world.players[myId]) {
        const me = world.players[myId];
        if (staminaBarRef.current) {
          const pct = Math.max(0, Math.min(100, me.stamina !== undefined ? me.stamina : 100));
          staminaBarRef.current.style.width = `${pct}%`;
        }
        setPlayerStats(prev => {
          const next = {
            level: me.level || 1,
            exp: me.exp || 0,
            expToNext: me.expToNext || 100,
            gold: me.gold || 0,
            hp: me.hp || 0,
            maxHp: (me.statsTotal && me.statsTotal.maxHp) || me.maxHp || 100,
            stamina: prev.stamina,
            maxStamina: me.maxStamina || 100,
            attack: (me.statsTotal && me.statsTotal.attack) || 5,
            defense: (me.statsTotal && me.statsTotal.defense) || 0,
            speed: me.statsTotal ? parseFloat(me.statsTotal.speed.toFixed(2)) : 4.5,
            critChance: me.statsTotal ? parseFloat((me.statsTotal.critChance * 100).toFixed(1)) : 5,
            critDamage: me.statsTotal ? parseFloat(me.statsTotal.critDamage.toFixed(2)) : 1.5,
            
            baseMaxHp: (me.statsBase && me.statsBase.maxHp) || 100,
            baseAttack: (me.statsBase && me.statsBase.attack) || 5,
            baseDefense: (me.statsBase && me.statsBase.defense) || 0,
            baseSpeed: me.statsBase ? parseFloat(me.statsBase.speed.toFixed(2)) : 4.5,
            baseCritChance: me.statsBase ? parseFloat((me.statsBase.critChance * 100).toFixed(1)) : 5,
            baseCritDamage: me.statsBase ? parseFloat(me.statsBase.critDamage.toFixed(2)) : 1.5,
          };
          // Comparación rápida sin JSON.stringify
          for (const k in next) {
            if (prev[k] !== next[k]) return next;
          }
          return prev;
        });
      }
      // Actualizar velocidad local con la velocidad autoritativa del servidor
      if (myId && world.players[myId]) {
        const spd = world.players[myId].statsTotal?.speed;
        if (spd) localSpeed = spd;
      }
      profileBlock('processWorld', t0);
    });

    socket.on('inventoryUpdate', ({ equipment, gold }) => {
      setInventory(equipment);
      inventoryRef.current = equipment; // Mantener ref sincronizada para el canvas render loop
      setPlayerStats(prev => ({ ...prev, gold }));
    });

    socket.on('shopItems', (items) => { setShopItems(items); });
    socket.on('notification', ({ message, type }) => { addNotification(message, type); });
    socket.on('levelUp', ({ level }) => {
      addNotification('⬆️ ¡NIVEL UP! Ahora eres nivel ' + level, 'levelup');
    });
    socket.on('orbLevelUpChoices', (data) => {
      setOrbLevelUpData(data);
    });
    socket.on('orbGodTierUnlocked', (data) => {
      setOrbGodUnlockData(data);
      if (data?.skill?.name) {
        addNotification(`👑 ¡GOD TIER DESBLOQUEADO: ${data.skill.name}!`, 'levelup');
      }
    });
    socket.on('godSkillVfx', (vfx) => {
      if (!vfx) return;
      godVfxRef.current.push({ ...vfx, createdAt: Date.now() });
    });
    socket.on('godSkillCancel', ({ ownerId }) => {
      if (!ownerId) return;
      godVfxRef.current = godVfxRef.current.filter(v => v.ownerId !== ownerId);
    });
    socket.on('playerDied', (data) => {
      deadUntil = Date.now() + data.respawnTime;
      setShowShop(false);
    });
    socket.on('forceCloseShop', () => {
      setShowShop(false);
    });

    socket.on('craftResult', ({ success, item, error }) => {
      setIsCrafting(false);
      if (success && item) {
        setCraftResultItem(item);
        const rarityLabel = item.rarityName === 'legendary' ? 'Legendario' : item.rarityName === 'rare' ? 'Raro' : item.rarityName === 'magic' ? 'Mágico' : 'Normal';
        addNotification(`✅ Crafteaste: ${item.name} (${rarityLabel})`, 'success');
      } else {
        addNotification(`❌ ${error || 'Error al craftear.'}`, 'error');
      }
    });

    const pingInterval = setInterval(() => { socket.emit('ping', Date.now()); }, 1000);
    socket.on('pong', (timestamp) => { setPing(Date.now() - timestamp); });

    const listInterval = setInterval(() => {
      if (serverWorld && serverWorld.players) {
        setPlayersList(Object.values(serverWorld.players).map(p => ({
          id: p.id, name: p.name || p.id.substring(0,4), level: p.level, kills: p.kills
        })));
      }
    }, 1000);

    let hits = [];
    let lastCombatHitTime = 0;
    socket.on('playerHit', (hit) => { 
      hits.push({ ...hit, time: Date.now() }); 
      // Si el impacto viene de un proyectil o a distancia (> 45px del jugador), NO disparar animación ni efecto de corte cuerpo a cuerpo
      const myP = myId && serverWorld.players[myId];
      const isRangedHit = hit && (
        hit.type === 'projectile' || 
        (myP && hit.px !== undefined && Math.hypot(hit.px - (myP.x + PLAYER_SIZE/2), hit.py - (myP.y + PLAYER_SIZE/2)) > 45)
      );
      if (!isRangedHit) {
        lastCombatHitTime = Date.now();
        if (hit && hit.px !== undefined && hit.py !== undefined) {
          const recent = slashEffects.some(s => Math.hypot(s.x - hit.px, s.y - hit.py) < 30 && (Date.now() - s.time) < 180);
          if (!recent) {
            const randAngle = (Math.random() - 0.5) * 1.6;
            slashEffects.push({ x: hit.px, y: hit.py, time: Date.now(), angle: randAngle });
          }
        }
      }
    });
    socket.on('chatMessage', (msg) => {
      setChatMessages(prev => {
        const next = [...prev, msg];
        return next.slice(-20);
      });
      setShowChatMsgs(true);
      clearTimeout(chatHideTimer.current);
      chatHideTimer.current = setTimeout(() => {
        setShowChatMsgs(false);
      }, 7000);
    });

    // --- Keyboard controls ---
    const keys = { w: false, a: false, s: false, d: false, ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, shift: false };
    const updateInputsFromKeys = () => {
      targetPos = null;
      let x = 0, y = 0;
      if (keys.w || keys.ArrowUp) y -= 1;
      if (keys.s || keys.ArrowDown) y += 1;
      if (keys.a || keys.ArrowLeft) x -= 1;
      if (keys.d || keys.ArrowRight) x += 1;
      if (x !== 0 || y !== 0) { const mag = Math.sqrt(x * x + y * y); inputs.x = x / mag; inputs.y = y / mag; }
      else { inputs.x = 0; inputs.y = 0; }
      inputs.sprint = !!keys.shift;
      socket.emit('input', inputs);
    };
    const handleKey = (e, isDown) => {
      const key = e.key.toLowerCase();
      // Si el usuario está escribiendo en el chat, ignorar las teclas de movimiento
      if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        return;
      }
      if (keys.hasOwnProperty(key)) { keys[key] = isDown; updateInputsFromKeys(); }
    };
      const onKeyDown = (e) => {
        const isInputFocused = document.activeElement && document.activeElement.tagName === 'INPUT';
        if (e.key === 'Escape') { setShowHelp(false); setShowInventory(false); setShowShop(false); setShowFullMap(false); setActiveTooltip(null); setSelectedSlot(null); document.activeElement?.blur(); return; }
        if (!isInputFocused && e.key.toLowerCase() === 'f') {
          if (nearMerchantRef.current) {
            if (showShopRef.current) {
              setShowShop(false);
            } else {
              socketRef.current?.emit('openShop');
              setShowShop(true);
              setShowInventory(false);
              setActiveTooltip(null);
            }
          } else {
            addNotification('Debes acercarte al Mercader Fronterizo (Puente 2) para abrir la tienda.', 'info');
          }
          return;
        }
        if (!isInputFocused && (e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'i')) {
          setShowInventory(prev => { if (prev) setActiveTooltip(null); return !prev; });
          setShowShop(false);
          return;
        }
        if (!isInputFocused && e.key.toLowerCase() === 'm') {
          setShowFullMap(prev => !prev);
          return;
        }
        if (!isInputFocused && e.key.toLowerCase() === 'q') {
          if (socketRef.current) {
            socketRef.current.emit('activateGodTier');
          }
          return;
        }
        if (!isInputFocused && e.key.toLowerCase() === 't') {
        e.preventDefault(); // Evitar que la 't' se escriba en el chat
        // Frenar jugador inmediatamente
        keys.w = keys.a = keys.s = keys.d = keys.ArrowUp = keys.ArrowDown = keys.ArrowLeft = keys.ArrowRight = false;
        updateInputsFromKeys();
        
        document.getElementById('chat-input')?.focus();
        setShowChatMsgs(true);
        clearTimeout(chatHideTimer.current);
        chatHideTimer.current = setTimeout(() => setShowChatMsgs(false), 7000);
        return;
      }
      handleKey(e, true);
    };
    const onKeyUp = (e) => handleKey(e, false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // --- Touch controls ---
    const updateTargetInput = () => {
      if (!targetPos || !myId || !serverWorld.players[myId]) {
        if (targetPos) { inputs.x = 0; inputs.y = 0; socket.emit('input', inputs); targetPos = null; }
        return;
      }
      const player = renderPlayers[myId] || serverWorld.players[myId];
      const dx = targetPos.x - (player.x + 10);
      const dy = targetPos.y - (player.y + 10);
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      // Detenernos si estamos a menos de 15px (evita rubberband y jitter)
      if (dist > 15) { 
        inputs.x = dx / dist; inputs.y = dy / dist; 
      } else { 
        inputs.x = 0; inputs.y = 0; targetPos = null; 
      }
      
      // Solo emitir si los inputs cambiaron significativamente (evita spam de red) o cada 100ms
      if (Math.abs(inputs.x - lastInputs.x) > 0.15 || Math.abs(inputs.y - lastInputs.y) > 0.15 || inputs.sprint !== lastInputs.sprint || Date.now() - lastEmitTime > 100) {
        socket.emit('input', inputs);
        lastInputs.x = inputs.x;
        lastInputs.y = inputs.y;
        lastInputs.sprint = inputs.sprint;
        lastEmitTime = Date.now();
      }
    };
    const handlePointer = (e) => {
      if (!canvasRef.current) return;
      
      const isMobile = window.innerWidth <= 600;
      const MMAP_SIZE = isMobile ? 120 : 200;
      const MMAP_MARGIN = 10;
      const mapX = window.innerWidth - MMAP_SIZE - MMAP_MARGIN;
      const mapY = window.innerHeight - MMAP_SIZE - MMAP_MARGIN;
      
      if (e.type === 'pointerdown') {
        if (e.clientX >= mapX && e.clientX <= mapX + MMAP_SIZE && e.clientY >= mapY && e.clientY <= mapY + MMAP_SIZE) {
          setShowFullMap(true);
          return; // No mover el jugador
        }
      }
      
      // Si el mapa u otros modales están abiertos, no permitir movimiento
      if (document.getElementById('fullmap-canvas')) return;

      isPointerDown = e.type === 'pointerdown' || e.type === 'pointermove';
      pointerScreenPos = { x: e.clientX, y: e.clientY };
      // Compute world coords using the same formula as movement (proven to work)
      let cx = 0, cy = 0;
      if (myId && serverWorld.players[myId]) {
        const rp = renderPlayers[myId] || serverWorld.players[myId];
        cx = rp.x - canvasRef.current.width / 2;
        cy = rp.y - canvasRef.current.height / 2;
      }
      const worldX = e.clientX + cx;
      const worldY = e.clientY + cy;

      // Click sobre el Mercader Fronterizo -> frase simple de mercader
      if (e.type === 'pointerdown') {
        const npcs = minimapDataRef.current?.npcs || [];
        for (const npc of npcs) {
          if (npc.type !== 'merchant') continue;
          const ndx = worldX - npc.x;
          const ndy = worldY - npc.y;
          if (ndx * ndx + ndy * ndy <= 34 * 34) {
            const quotes = [
              '¡Bienvenido al Mercado Fronterizo!',
              '¿Trajiste oro o botín de la isla derecha?',
              'Buen equipo salva vidas al cruzar el puente.',
              'Presioná [F] cuando quieras ver mi mercancía.',
              'Cuidado en la frontera, los esqueletos no descansan.'
            ];
            const text = quotes[Math.floor(Math.random() * quotes.length)];
            merchantQuoteRef.current = { npcId: npc.id, text, until: Date.now() + 3500 };
            isPointerDown = false;
            return;
          }
        }
      }

      // Ranged Target Lock: tap within MOB_TAP_RADIUS px of a mob to target it
      // If click is not near any mob — falls through to movement as normal
      if (e.type === 'pointerdown' && myId && serverWorld.players[myId]) {
        const myPlayer = serverWorld.players[myId];
        const isRanged = myPlayer.charClass === 'Arquero' || myPlayer.charClass === 'Mago' || myPlayer.charClass === 'Lightning' || myPlayer.charClass === 'Ice' || myPlayer.charClass === 'Fire';
        const mobs = serverWorld.mobs || [];
        if (isRanged) {
          const MOB_TAP_RADIUS = 50; // generous hitbox per mob/player
          let foundTarget = null;
          let closestDist = MOB_TAP_RADIUS;
          
          // Check Mobs
          for (const mob of mobs) {
            if (!mob.alive) continue;
            const mobCX = mob.x + 11;
            const mobCY = mob.y + 7;
            const dx = worldX - mobCX;
            const dy = worldY - mobCY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < closestDist) {
              closestDist = dist;
              foundTarget = mob.id;
            }
          }
          
          // Check Players
          if (serverWorld.players) {
            for (const pid in serverWorld.players) {
              if (pid === myId) continue;
              const p = serverWorld.players[pid];
              const pCX = p.x + 7; // PLAYER_SIZE/2
              const pCY = p.y + 7;
              const dx = worldX - pCX;
              const dy = worldY - pCY;
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist < closestDist) {
                closestDist = dist;
                foundTarget = pid;
              }
            }
          }
          
          if (foundTarget !== null) {
            // Clicked near a mob or player — target it, do NOT move
            localTargetId = foundTarget;
            socket.emit('setTarget', foundTarget);
            isPointerDown = false;
            return;
          }
          // Clicked on empty space — fall through to move
        }
      }

      // Movement
      targetPos = { x: worldX, y: worldY };
      updateTargetInput();
    };
    const handlePointerUp = () => { 
      isPointerDown = false;
      // Only stop if no WASD keys are held — otherwise clicking to target a mob
      // while walking would send 0,0 and freeze the player for a tick.
      const anyWasdHeld = keys.w || keys.a || keys.s || keys.d || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
      if (anyWasdHeld) {
        // WASD is still active — re-emit movement so the server doesn't see a gap
        updateInputsFromKeys();
      } else if (!targetPos) {
        inputs.x = 0; inputs.y = 0; socket.emit('input', inputs);
      }
    };
    const handlePointerMove = (e) => { 
      if (isPointerDown) {
        pointerScreenPos = { x: e.clientX, y: e.clientY };
        handlePointer(e);
      }
    };
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.addEventListener('pointerdown', handlePointer);
      canvas.addEventListener('pointermove', handlePointerMove);
      canvas.addEventListener('pointerup', handlePointerUp);
      canvas.addEventListener('pointerleave', handlePointerUp);
    }

    const resizeCanvas = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    // --- Render loop (60 FPS) ---
    let frameCount = 0;
    let lastFpsTime = performance.now();
    let currentFps = 0;
    let lastFrameTime = performance.now(); // Para medir delta real entre frames

    // Camera state (persiste entre frames para el smoothing)
    let cameraX = 0;
    let cameraY = 0;

    let animationFrameId;
    const render = () => {
      const frameStart = performance.now();
      const frameDelta = frameStart - lastFrameTime;
      lastFrameTime = frameStart;

      // --- TIME BUDGET: Procesamiento Dinámico de Chunks ---
      const budgetStart = performance.now();
      let chunksBuiltThisFrame = 0;
      
      while (chunkRenderQueue.length > 0) {
        const timeSpent = performance.now() - budgetStart;
        if (timeSpent >= CHUNK_BUILD_BUDGET_MS) break;

        const t0 = performance.now();
        const chunk = chunkRenderQueue.shift();
        renderChunkToCanvas(chunk);
        loadedChunkKeys.add(`${chunk.cx}_${chunk.cy}`);
        
        const chunkTime = performance.now() - t0;
        chunksBuiltThisFrame++;
        profileBlock('processChunk', t0); // Mantenemos el bloque base para el profiler central

        if (ENABLE_CHUNK_METRICS) {
          chunkMetrics.totalTime += chunkTime;
          chunkMetrics.chunksBuilt++;
          if (chunkTime > chunkMetrics.maxTime) chunkMetrics.maxTime = chunkTime;
        }
      }

      if (ENABLE_CHUNK_METRICS && chunksBuiltThisFrame > 0) {
        const totalFrameSpent = performance.now() - budgetStart;
        chunkMetrics.totalFrameTime += totalFrameSpent;
        chunkMetrics.framesProcessed++;
        if (totalFrameSpent > CHUNK_BUILD_BUDGET_MS) {
          chunkMetrics.exceededFrames++;
        }
      }

      // Imprimir métricas de chunks cada 5s
      if (ENABLE_CHUNK_METRICS && performance.now() - chunkMetrics.printTimer > 5000) {
        if (chunkMetrics.chunksBuilt > 0) {
          console.log(`\n=== CHUNK BUILDER PROFILER (últimos 5s) ===`);
          console.log(`Tiempo Promedio por Chunk : ${(chunkMetrics.totalTime / chunkMetrics.chunksBuilt).toFixed(2)}ms`);
          console.log(`Tiempo Máximo (Pico)      : ${chunkMetrics.maxTime.toFixed(2)}ms`);
          console.log(`Tiempo Promedio por Frame : ${(chunkMetrics.totalFrameTime / chunkMetrics.framesProcessed).toFixed(2)}ms`);
          console.log(`Total Chunks Construidos  : ${chunkMetrics.chunksBuilt}`);
          console.log(`Tamaño Máx de la Cola     : ${chunkMetrics.maxQueueSize}`);
          console.log(`Tamaño Actual de la Cola  : ${chunkRenderQueue.length}`);
          console.log(`Frames que excedieron los ${CHUNK_BUILD_BUDGET_MS}ms : ${chunkMetrics.exceededFrames}`);
          console.log(`===========================================\n`);
        }
        
        chunkMetrics = {
          totalTime: 0, maxTime: 0, chunksBuilt: 0,
          totalFrameTime: 0, maxQueueSize: chunkRenderQueue.length,
          exceededFrames: 0, framesProcessed: 0,
          printTimer: performance.now()
        };
      }

      if (!canvasRef.current) return;
      
      // Calculate FPS
      frameCount++;
      const currentPerformanceNow = performance.now();
      if (currentPerformanceNow - lastFpsTime >= 1000) {
        currentFps = frameCount;
        frameCount = 0;
        lastFpsTime = currentPerformanceNow;
        const fpsEl = document.getElementById('fps-counter');
        if (fpsEl) fpsEl.innerText = `${currentFps} FPS`;
      }

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d', { alpha: false });
      
      const tMap = performance.now();
      // Limpiar con agua profunda
      ctx.fillStyle = '#0d2c4c';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 1. Interpolar posiciones: predicción local para jugador propio, lerp para remotos
      const lerpFactor = 0.3;
      for (const id in serverWorld.players) {
        const sPlayer = serverWorld.players[id];
        if (!renderPlayers[id]) renderPlayers[id] = { x: sPlayer.x, y: sPlayer.y };
        const rPlayer = renderPlayers[id];

        if (id === myId) {
          // CLIENT-SIDE PREDICTION (Phase 1, 2, 3):
          // Inicializar con la posición del servidor la primera vez
          if (!localPrediction.initialized) {
            localPrediction.x = sPlayer.x;
            localPrediction.y = sPlayer.y;
            localPrediction.initialized = true;
          }

          // FASE 2: RECONCILIACIÓN POR HISTORIAL
          // Si tenemos historial, buscamos dónde estábamos hace (ping/2) ms.
          const snapshotTime = Date.now() - (ping > 0 ? ping / 2 : 20);
          
          let pastPrediction = null;
          // Buscar hacia atrás en el buffer circular
          for (let i = 1; i <= posHistLen; i++) {
            const idx = (posHistHead - i + POS_HIST_SIZE) % POS_HIST_SIZE;
            if (posHistBuf[idx] && posHistBuf[idx].time <= snapshotTime) {
              pastPrediction = posHistBuf[idx];
              break;
            }
          }

          if (pastPrediction) {
            const errX = sPlayer.x - pastPrediction.x;
            const errY = sPlayer.y - pastPrediction.y;
            const errorDist = Math.sqrt(errX * errX + errY * errY);

            if (errorDist > 5) {
              if (errorDist > 80) {
                // Snap inmediato (respawn/lag spike)
                localPrediction.x = sPlayer.x;
                localPrediction.y = sPlayer.y;
                posHistLen = 0; posHistHead = 0;
              } else {
                // Corrección suave aplicada a nuestra posición *actual*
                localPrediction.x += errX * 0.15;
                localPrediction.y += errY * 0.15;
              }
            }
          }

          const isMovingLocal = inputs.x !== 0 || inputs.y !== 0;
          const dt = Math.min(frameDelta / 1000, 0.05); // Segundos, max 50ms

          // Sincronizar suavemente con estamina del servidor si está disponible
          if (myId && serverWorld.players[myId] && serverWorld.players[myId].stamina !== undefined) {
            const sStamina = serverWorld.players[myId].stamina;
            if (sStamina > localStamina || Math.abs(localStamina - sStamina) > 15) {
              localStamina = sStamina;
              if (localStamina >= 15) localExhausted = false;
            } else {
              localStamina += (sStamina - localStamina) * 0.05;
            }
          }

          if (isMovingLocal && inputs.sprint && localStamina > 0 && !localExhausted) {
            canSprint = true;
            localStamina = Math.max(0, localStamina - 24 * dt);
            if (localStamina <= 0) {
              localExhausted = true;
              canSprint = false;
            }
          } else {
            canSprint = false;
            if (isMovingLocal) {
              // Caminando normal: recarga un poco (+7/seg)
              localStamina = Math.min(100, localStamina + 7 * dt);
            } else {
              // Quieto: recarga mejor (+22/seg)
              localStamina = Math.min(100, localStamina + 22 * dt);
            }
            if (localStamina >= 15) {
              localExhausted = false;
            }
          }

          // FASE 1: MATEMÁTICA DE VELOCIDAD UNIFICADA
          // El servidor avanza `localSpeed` píxeles por tick (20Hz).
          // Velocidad en pixeles por segundo (con multiplicador 1.4x en sprint):
          const sprintMult = canSprint ? 1.4 : 1.0;
          const speed_pps = localSpeed * 20 * sprintMult; 
          
          let nextX = localPrediction.x + inputs.x * speed_pps * dt;
          let nextY = localPrediction.y + inputs.y * speed_pps * dt;

          // FASE 3: COLISIÓN VISUAL LOCAL (Con Game Feel)
          // Evaluamos colisiones por eje (slide) - para bloquear movimiento
          const hitInfoX = { id: null };
          const hitInfoY = { id: null };
          let isColliding = false;

          if (inputs.x !== 0) {
            if (isWalkableLocal(nextX, localPrediction.y, hitInfoX)) {
              localPrediction.x = nextX;
            } else {
              isColliding = true;
            }
          }
          if (inputs.y !== 0) {
            if (isWalkableLocal(localPrediction.x, nextY, hitInfoY)) {
              localPrediction.y = nextY;
            } else {
              isColliding = true;
            }
          }

          // Detección de proximidad real (mismo modelo que servidor) para feedback visual
          // Se dispara en cualquier ángulo de contacto, no solo cuando bloquea eje
          let lastTouching = [];
          let lastCollidedTarget = null;
          const touching = checkTouchingEntities(localPrediction.x, localPrediction.y);
          lastTouching = touching;
          if (touching.length > 0) {
            isColliding = true;
            // Prioridad al mob con el que se colisiona
            const mobHit = touching.find(t => t.category === 'mobs' && Number.isFinite(t.x) && Number.isFinite(t.y));
            if (mobHit) {
              lastCollidedTarget = { x: mobHit.x, y: mobHit.y };
            } else {
              const validHit = touching.find(t => Number.isFinite(t.x) && Number.isFinite(t.y));
              if (validHit) {
                lastCollidedTarget = { x: validHit.x, y: validHit.y };
              }
            }
            // Knockback visual del jugador al caminar hacia el objeto
            if (inputs.x !== 0 || inputs.y !== 0) {
              if (!visualBump.active || Date.now() - visualBump.time > 250) {
                visualBump = { active: true, x: -inputs.x * 4, y: -inputs.y * 4, time: Date.now() };
              }
            }
            // Feedback visual por entidad tocada
            for (const hit of touching) {
              // Cooldown de 500ms para el feedback local (igual que el servidor)
              const lastBump = localEntityBumps.get(hit.id);
              if (!lastBump || Date.now() - lastBump > 500) {
                localEntityBumps.set(hit.id, Date.now());
              }
            }
          }

          const isCombatHit = (Date.now() - lastCombatHitTime < 250);
          const wasColliding = localIsColliding;
          localIsColliding = isColliding || isCombatHit;

          // Si hay hit de combate pero no había target en touching, buscar mob cercano
          if (!lastCollidedTarget && isCombatHit && serverWorld && serverWorld.mobs) {
            const nearestMob = serverWorld.mobs.find(m => m.alive && Math.hypot((m.x + 11) - (localPrediction.x + PLAYER_SIZE / 2), (m.y + 11) - (localPrediction.y + PLAYER_SIZE / 2)) < 55);
            if (nearestMob && Number.isFinite(nearestMob.x) && Number.isFinite(nearestMob.y)) {
              lastCollidedTarget = { x: nearestMob.x + 11, y: nearestMob.y + 11 };
            }
          }

          // Si colisionó por movimiento contra muro/tile pero no hay objeto en touching:
          if (!lastCollidedTarget && (inputs.x !== 0 || inputs.y !== 0)) {
            lastCollidedTarget = { x: localPrediction.x + PLAYER_SIZE / 2 + inputs.x * 20, y: localPrediction.y + PLAYER_SIZE / 2 + inputs.y * 20 };
          }

          // Calcular ángulo frontal exacto hacia el objetivo para que jamás pegue de espalda o costado
          if (localIsColliding && lastCollidedTarget && Number.isFinite(lastCollidedTarget.x) && Number.isFinite(lastCollidedTarget.y)) {
            const dx = lastCollidedTarget.x - (localPrediction.x + PLAYER_SIZE / 2);
            const dy = lastCollidedTarget.y - (localPrediction.y + PLAYER_SIZE / 2);
            if (Number.isFinite(dx) && Number.isFinite(dy) && (dx !== 0 || dy !== 0)) {
              const angle = Math.atan2(dx, dy);
              localCollisionTargetAngle = Number.isFinite(angle) ? angle : null;
            } else {
              localCollisionTargetAngle = null;
            }
          } else {
            localCollisionTargetAngle = null;
          }

          // Efecto de corte al momento de la colisión (solo para combate cuerpo a cuerpo, NO para usuarios de orbes)
          const hasOrbLocal = !!(inventoryRef.current && inventoryRef.current.orb);
          const isOrbClassLocal = serverWorld.players[myId] && (serverWorld.players[myId].charClass === 'Mago' || serverWorld.players[myId].charClass === 'Lightning' || serverWorld.players[myId].charClass === 'Ice' || serverWorld.players[myId].charClass === 'Fire');
          if (localIsColliding && !wasColliding && !hasOrbLocal && !isOrbClassLocal && inventoryRef.current && inventoryRef.current.weapon) {
            const px = localPrediction.x;
            const py = localPrediction.y;
            const mobHit = lastTouching.find(t => t.category === 'mobs');
            const fxX = mobHit ? mobHit.x : (px + inputs.x * 18);
            const fxY = mobHit ? (mobHit.y - 4) : (py + inputs.y * 18 - 8);
            const angle = (inputs.x !== 0 || inputs.y !== 0) ? Math.atan2(inputs.y, inputs.x) : 0;
            slashEffects.push({ x: fxX, y: fxY, time: Date.now(), angle });
          }

          if (isColliding || isCombatHit) {
            // La colisión quita un poco de estamina (~6 por segundo de empuje)
            localStamina = Math.max(0, localStamina - 6 * dt);
            if (localStamina <= 0) {
              localExhausted = true;
              canSprint = false;
            }
          }

          // Guardar posición actual en el buffer circular (O(1), sin GC)
          posHistBuf[posHistHead] = { time: Date.now(), x: localPrediction.x, y: localPrediction.y };
          posHistHead = (posHistHead + 1) % POS_HIST_SIZE;
          if (posHistLen < POS_HIST_SIZE) posHistLen++;

          // Calcular coordenadas de render finales (Predicción + Visual Bump temporal)
          let renderX = localPrediction.x;
          let renderY = localPrediction.y;
          
          if (visualBump.active) {
            const age = Date.now() - visualBump.time;
            if (age < 120) {
              const progress = Math.sin((age / 120) * Math.PI); // Onda seno de 0 a 1 a 0
              renderX += visualBump.x * progress;
              renderY += visualBump.y * progress;
            } else {
              visualBump.active = false;
            }
          }

          rPlayer.x = renderX;
          rPlayer.y = renderY;
        } else {
          // Otros jugadores: lerp normal para suavizar snapshots de 20Hz
          rPlayer.x += (sPlayer.x - rPlayer.x) * lerpFactor;
          rPlayer.y += (sPlayer.y - rPlayer.y) * lerpFactor;
        }
      }

      // 2. Calcular cámara con smoothing (FASE 4: ajustado a 0.25 para mejor feel)
      // La cámara persiste entre frames y suaviza los movimientos
      if (myId && renderPlayers[myId]) {
        const p = renderPlayers[myId];
        const targetCameraX = p.x - canvas.width / 2;
        const targetCameraY = p.y - canvas.height / 2;
        cameraX += (targetCameraX - cameraX) * 0.25;
        cameraY += (targetCameraY - cameraY) * 0.25;
      }

      ctx.save();
      ctx.translate(-cameraX, -cameraY);

      // 3. Dibujar mapa por chunks con Viewport Culling (solo chunks visibles)
      // Solicitar chunks si el jugador cambió de chunk
      if (myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        requestVisibleChunks(p.x, p.y);
      }

      // Calcular qué chunks están en pantalla
      const viewLeft   = cameraX;
      const viewTop    = cameraY;
      const viewRight  = cameraX + canvas.width;
      const viewBottom = cameraY + canvas.height;

      const isVisible = (x, y, margin = 80) => {
        return x >= viewLeft - margin && x <= viewRight + margin &&
               y >= viewTop - margin && y <= viewBottom + margin;
      };

      const chunkStartX = Math.floor(viewLeft   / CHUNK_SIZE);
      const chunkStartY = Math.floor(viewTop    / CHUNK_SIZE);
      const chunkEndX   = Math.floor(viewRight  / CHUNK_SIZE);
      const chunkEndY   = Math.floor(viewBottom / CHUNK_SIZE);

      for (let cy = chunkStartY; cy <= chunkEndY; cy++) {
        for (let cx = chunkStartX; cx <= chunkEndX; cx++) {
          if (cx < 0 || cy < 0) continue;
          const key = `${cx}_${cy}`;
          const chunkCanvas = chunkCanvasCache.get(key);
          if (chunkCanvas) {
            ctx.drawImage(chunkCanvas, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
          }
        }
      }
      profileBlock('renderMap', tMap);

      const tDrops = performance.now();

      // Charcos (suelo) - Siempre debajo de items y entidades
      if (serverWorld.puddles) {
        for (const pid in serverWorld.puddles) {
          const puddle = serverWorld.puddles[pid];
          if (!isVisible(puddle.x, puddle.y)) continue;
          
          if (!puddleLocalSpawnTimes.has(pid)) {
            puddleLocalSpawnTimes.set(pid, Date.now());
          }
          const localSpawnTime = puddleLocalSpawnTimes.get(pid);
          const age = Date.now() - localSpawnTime;
          
          let scale = 1;
          let alpha = 1;
          let offsetY = 0;
          
          if (age < 300) {
            const progress = age / 300;
            offsetY = -30 * (1 - progress); 
            scale = 0.2 + 0.8 * progress;
          } else if (age > 2500) {
            scale = 1 + Math.sin(age * 0.02) * 0.15;
            alpha = 0.7 + Math.sin(age * 0.03) * 0.3;
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(puddle.x, puddle.y + offsetY);
          ctx.scale(scale, scale);
          if (puddleImgReady) {
            ctx.drawImage(puddleImg, -12, -12, 24, 24); // Tamaño reducido (antes 32x32)
          } else {
            ctx.fillStyle = 'rgba(34, 197, 94, 0.5)';
            ctx.beginPath();
            ctx.arc(0, 0, 12, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 2.5 Drops en el suelo (se dibujan encima de charcos, pero debajo de entidades)
      ctx.textAlign = 'center';

      const pendingDropLabels = [];
      if (serverWorld.droppedItems) {
        ctx.font = '18px Arial';
        for (const did in serverWorld.droppedItems) {
          const drop = serverWorld.droppedItems[did];
          if (!drop || !drop.item) continue;
          if (!isVisible(drop.x, drop.y, 40)) continue;
          
          let emoji;
          const slot = drop.item.slot;
          if (slot === 'fruit') {
            emoji = drop.item.emoji || '🍎';
          } else if (slot === 'gold') {
            emoji = '🪙';
          } else if (slot === 'resource') {
            if (drop.item.id === 'superior_essence') emoji = '💎';
            else if (drop.item.id === 'essence') emoji = '✨';
            else if (drop.item.id === 'ore1') emoji = '🟡'; // mineral oro
            else if (drop.item.id === 'ore2') emoji = '🔩'; // mineral hierro
            else if (drop.item.id === 'wood') emoji = '🪵';
            else if (drop.item.id === 'fiber') emoji = '🧵';
            else if (drop.item.id === 'stone') emoji = '🪨';
            else emoji = drop.item.emoji || '📦';
          } else if (slot === 'weapon') {
            const isRes = drop.item.type === 'resortera' || (drop.item.name && drop.item.name.toLowerCase().includes('resortera'));
            const isBow = drop.item.type === 'bow' || (drop.item.name && drop.item.name.toLowerCase().includes('arco'));
            const isStaff = drop.item.type === 'staff';
            emoji = isRes ? '🎯' : (isBow ? '🏹' : (isStaff ? '🪄' : '⚔️'));
          }
          else if (slot === 'chestplate') emoji = '🛡️';
          else if (slot === 'helmet') emoji = '🪖';
          else if (slot === 'ring') emoji = '💍';
          else if (slot === 'amulet') emoji = '📿';
          else if (slot === 'orb') emoji = '🔮';
          else emoji = '📦';
          
          // Usar timestamp LOCAL del cliente para evitar clock drift con el VPS.
          // La primera vez que vemos este drop ID, guardamos Date.now() del cliente.
          if (!dropLocalSpawnTimes.has(did)) {
            dropLocalSpawnTimes.set(did, Date.now());
          }
          const localSpawnTime = dropLocalSpawnTimes.get(did);
          const age = Date.now() - localSpawnTime; // siempre >= 0, sin riesgo de skip
          
          // Edad real desde el servidor (para calcular cuándo titila)
          const DROP_LIFETIME = 45000;
          const serverAge = drop.spawnTime ? (Date.now() - drop.spawnTime) : age;
          const timeLeft = DROP_LIFETIME - serverAge;
          
          let renderX = drop.x;
          let renderY = drop.y;
          let scale = 1;
          let alpha = 1;

          if (timeLeft < 3000 && timeLeft > 0) {
             // Titila SOLO en los últimos 3 segundos de vida
             alpha = 0.3 + 0.7 * Math.abs(Math.sin(Date.now() * 0.012));
          }

          if (age < 500 && drop.spawnX) {
             const progress = age / 500;
             renderX = drop.spawnX + (drop.x - drop.spawnX) * progress;
             renderY = drop.spawnY + (drop.y - drop.spawnY) * progress - Math.sin(progress * Math.PI) * 40;
             scale = 0.5 + progress * 0.5;
          } else {
             renderY += Math.sin(Date.now() / 200 + drop.x) * 3;
             // Suavizado visual de imán corto (coincide con servidor: 60px)
             if (myId && serverWorld.players[myId]) {
               const pX = localPrediction.x + 7;
               const pY = localPrediction.y + 7;
               const mdx = pX - renderX;
               const mdy = pY - renderY;
               const mDist = Math.hypot(mdx, mdy);
               if (mDist < 35 && mDist > 4) {
                 const pullRatio = (35 - mDist) / 35;
                 renderX += (mdx / mDist) * pullRatio * 5;
                 renderY += (mdy / mDist) * pullRatio * 5;
               }
             }
          }
          
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(renderX, renderY + 6);
          ctx.scale(scale, scale);
          if ((slot === 'resource') && (drop.item.id === 'ore1' || drop.item.id === 'ore2')) {
            const img = drop.item.id === 'ore1' ? resourceImgs.pisogold : resourceImgs.pisohierro;
            if (img && img.complete && img.naturalWidth > 0) {
              ctx.drawImage(img, -14, -14, 28, 28);
            } else {
              // fallback mientras carga
              const oreEmoji = drop.item.id === 'ore1' ? '🟡' : '🔩';
              ctx.drawImage(getEmojiSprite(oreEmoji, 18), -18, -18);
            }
          } else {
            const isGoldenFruit = (slot === 'fruit' && (drop.item.isGolden || drop.item.id === 'golden_fruit' || (drop.item.id && drop.item.id.startsWith('golden_')) || (drop.item.name && drop.item.name.toLowerCase().includes('dorad'))));
            
            // Halo dorado pulsante para frutas doradas (sin shadowBlur costoso)
            if (isGoldenFruit) {
              const pulse = 16 + Math.sin(Date.now() * 0.008) * 4;
              ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
              ctx.beginPath();
              ctx.arc(0, 0, pulse + 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = 'rgba(251, 191, 36, 0.45)';
              ctx.beginPath();
              ctx.arc(0, 0, pulse, 0, Math.PI * 2);
              ctx.fill();
            }

            if (isGoldenFruit) {
              ctx.drawImage(getEmojiSprite(emoji, 22), -22, -22);
            } else {
              ctx.drawImage(getEmojiSprite(emoji, 18), -18, -18);
            }

            if (drop.item.name && slot !== 'resource' && slot !== 'gold') {
              const isGolden = isGoldenFruit || drop.item.rarityName === 'legendary';
              const font = isGolden ? 'bold 12px Arial' : 'bold 11px Arial';
              const rColor = isGolden ? '#fbbf24' : // Dorado
                             drop.item.rarityName === 'rare' ? '#c084fc' : // Violeta
                             drop.item.rarityName === 'magic' ? '#60a5fa' : '#ffffff';
              const displayText = isGolden ? `✨ ${drop.item.name} ✨` : drop.item.name;
              const textY = isGolden ? -24 : -20;
              pendingDropLabels.push({
                x: renderX,
                y: renderY + 6 + textY * scale,
                dropY: drop.y,
                scale,
                alpha,
                font,
                rColor,
                displayText
              });
            }
          }
          ctx.restore();
        }
      }
      profileBlock('renderDrops', tDrops);

      // Only update targetPos from pointer while dragging AND no archer target lock is active
      if (isPointerDown && !localTargetId && canvasRef.current && myId && serverWorld.players[myId]) {
        const rp = renderPlayers[myId] || serverWorld.players[myId];
        const cx = rp.x - canvasRef.current.width / 2;
        const cy = rp.y - canvasRef.current.height / 2;
        targetPos = { x: pointerScreenPos.x + cx, y: pointerScreenPos.y + cy };
      }
      if (targetPos) updateTargetInput();

      // Cleanup disconnected players
      for (const id in renderPlayers) {
        if (!serverWorld.players[id]) {
          delete renderPlayers[id];
          if (recruitRenderers.has(id)) {
            recruitRenderers.get(id).destroy();
            recruitRenderers.delete(id);
          }
        }
      }

      const tEnt = performance.now();
      // --- Y-Sort: Dibujar todo ordenado de arriba a abajo (profundidad) ---
      const TREE_RENDER_SIZE = 60;
      const TREE_HB_HW = 12;
      const TREE_HB_HH = 7;

      const entities = [];
      const staticIndex = staticChunkIndexRef.current;

      // Recorrer solo los chunks visibles (con margen de 1 chunk) en lugar de todo el mapa O(N)
      for (let cy = Math.max(0, chunkStartY - 1); cy <= chunkEndY + 1; cy++) {
        for (let cx = Math.max(0, chunkStartX - 1); cx <= chunkEndX + 1; cx++) {
          const bucket = staticIndex.get(`${cx}_${cy}`);
          if (!bucket) continue;

          // Cofres
          for (const cid in bucket.chests) {
            const chest = bucket.chests[cid];
            if (!isVisible(chest.x, chest.y)) continue;
            entities.push({ type: 'chest', chest, sortY: chest.y + 12 });
          }

          // Árboles (margen 160px porque la copa mide ~152px hacia arriba desde la base)
          for (const tid in bucket.trees) {
            const tree = bucket.trees[tid];
            if (!isVisible(tree.x, tree.y, 160)) continue;
            const isOak = (tree.variant === 'tree1' || tree.variant === 'oak');
            entities.push({ type: 'tree', id: tid, tree, sortY: isOak ? tree.y + 6 : tree.y + 30 });
          }

          // Obstáculos (piedras, cactus, tocón 3D, vetas 3D — tocón mide 152px de alto)
          for (const oid in bucket.obstacles) {
            const obs = bucket.obstacles[oid];
            if (!isVisible(obs.x, obs.y, 160)) continue;
            const isStump = (obs.variant === 'btree1' || obs.variant === 'stump');
            const isVein = (obs.variant === 'vetaoro' || obs.variant === 'vetahierro');
            entities.push({ type: 'tree', id: oid, tree: obs, sortY: isStump ? obs.y + 6 : (isVein ? obs.y + 7 : obs.y + 30) });
          }
        }
      }

      // Jugadores
      for (const id in serverWorld.players) {
        const sPlayer = serverWorld.players[id];
        const rPlayer = renderPlayers[id];
        if (!rPlayer) continue;
        if (id !== myId && !isVisible(rPlayer.x, rPlayer.y, 80)) continue;
        entities.push({ type: 'player', id, sPlayer, rPlayer, sortY: rPlayer.y + 14 });
      }

      // Mobs (Culling masivo: solo procesar y renderizar mobs visibles en pantalla)
      const activeSkeletonIds = new Set();
      const activeGolemIds = new Set();
      const activeGhostIds = new Set();
      const activeSlimeIds = new Set();
      const activeArcherIds = new Set();
      const activeMageIds = new Set();
      for (const mob of (serverWorld.mobs || [])) {
        if (!mob.alive) continue;
        if (mob.type === 'skeleton') activeSkeletonIds.add(mob.id);
        if (mob.type === 'golem') activeGolemIds.add(mob.id);
        if (mob.type === 'ghost') activeGhostIds.add(mob.id);
        if (mob.type === 'slime') activeSlimeIds.add(mob.id);
        if (mob.type === 'skeleton_archer') activeArcherIds.add(mob.id);
        if (mob.type === 'skeleton_mage') activeMageIds.add(mob.id);
        if (!isVisible(mob.x, mob.y, 100)) continue;
        entities.push({ type: 'mob', mob, sortY: mob.y + 10 });
      }
      skeletonMobRenderer.cleanup(activeSkeletonIds);
      golemMobRenderer.cleanup(activeGolemIds);
      ghostMobRenderer.cleanup(activeGhostIds);
      slimeMobRenderer.cleanup(activeSlimeIds);
      archerMobRenderer.cleanup(activeArcherIds);
      mageMobRenderer.cleanup(activeMageIds);

      // Nombres de drops/frutas: siempre encima de oro, cofres, tocones, vetas, columnas y demás obstáculos;
      // solo pueden quedar debajo de árboles y enemigos.
      for (const lbl of pendingDropLabels) {
        let labelSortY = lbl.dropY + 8;
        const lcx = Math.floor(lbl.x / CHUNK_SIZE);
        const lcy = Math.floor(lbl.dropY / CHUNK_SIZE);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const b = staticIndex.get(`${lcx + dx}_${lcy + dy}`);
            if (!b) continue;
            for (const cid in b.chests) {
              const c = b.chests[cid];
              if (Math.abs(c.x - lbl.x) < 90 && c.y >= lbl.dropY - 30 && c.y <= lbl.dropY + 70) {
                labelSortY = Math.max(labelSortY, c.y + 12.5);
              }
            }
            for (const oid in b.obstacles) {
              const o = b.obstacles[oid];
              if (Math.abs(o.x - lbl.x) < 90 && o.y >= lbl.dropY - 30 && o.y <= lbl.dropY + 70) {
                const isStump = (o.variant === 'btree1' || o.variant === 'stump');
                const isVein = (o.variant === 'vetaoro' || o.variant === 'vetahierro');
                const oSortY = isStump ? o.y + 6 : (isVein ? o.y + 7 : o.y + 30);
                labelSortY = Math.max(labelSortY, oSortY + 0.5);
              }
            }
          }
        }
        entities.push({ type: 'dropLabel', lbl, sortY: labelSortY });
      }

      // Ordenar de arriba a abajo (Y menor = se dibuja primero = queda atrás)
      entities.sort((a, b) => a.sortY - b.sortY);

      // --- DIBUJAR NPC MERCADER FRONTERIZO Y PROXIMIDAD ---
      {
        const npcs = minimapDataRef.current?.npcs || [];
        let isNearNow = false;
        const myPlayerObj = serverWorld.players && serverWorld.players[myId];
        for (const npc of npcs) {
          const range = npc.radius || 150;
          ctx.save();
          ctx.beginPath();
          ctx.arc(npc.x, npc.y, 24, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#fbbf24';
          ctx.stroke();

          const drawnMerchant3D = merchantRenderer.draw(ctx, npc);
          if (!drawnMerchant3D) {
            ctx.font = '26px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🧙‍♂️', npc.x, npc.y);
          }

          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = '#fde68a';
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3;
          ctx.textAlign = 'center';
          ctx.strokeText(npc.name || 'Mercader Fronterizo', npc.x, npc.y - 34);
          ctx.fillText(npc.name || 'Mercader Fronterizo', npc.x, npc.y - 34);

          // Burbuja de diálogo al hacerle click
          const mq = merchantQuoteRef.current;
          if (mq && mq.npcId === npc.id && Date.now() < mq.until) {
            ctx.font = 'bold 12px sans-serif';
            const padX = 10;
            const textW = ctx.measureText(mq.text).width;
            const boxW = textW + padX * 2;
            const boxH = 24;
            const boxX = npc.x - boxW / 2;
            const boxY = npc.y - 68;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(boxX, boxY, boxW, boxH, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#fef3c7';
            ctx.textBaseline = 'middle';
            ctx.fillText(mq.text, npc.x, boxY + boxH / 2);
          }

          if (myPlayerObj && myPlayerObj.hp > 0) {
            const dx = (myPlayerObj.x + 7) - npc.x;
            const dy = (myPlayerObj.y + 7) - npc.y;
            if (dx * dx + dy * dy <= range * range) {
              isNearNow = true;
              ctx.font = 'bold 11px sans-serif';
              ctx.fillStyle = '#4ade80';
              ctx.strokeText('[F] Abrir Tienda', npc.x, npc.y + 26);
              ctx.fillText('[F] Abrir Tienda', npc.x, npc.y + 26);
            }
          }
          ctx.restore();
        }
        if (isNearNow !== nearMerchantRef.current) {
          nearMerchantRef.current = isNearNow;
          setNearMerchant(isNearNow);
          if (!isNearNow && showShopRef.current) {
            setShowShop(false);
          }
        }
      }

      for (const entity of entities) {
        if (entity.type === 'dropLabel') {
          const { lbl } = entity;
          ctx.save();
          ctx.globalAlpha = lbl.alpha;
          ctx.translate(lbl.x, lbl.y);
          ctx.scale(lbl.scale, lbl.scale);
          ctx.font = lbl.font;
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
          ctx.lineWidth = 2.5;
          ctx.strokeText(lbl.displayText, 0, 0);
          ctx.fillStyle = lbl.rColor;
          ctx.fillText(lbl.displayText, 0, 0);
          ctx.restore();
          continue;
        }
        if (entity.type === 'chest') {
          const { chest } = entity;
          ctx.textAlign = 'center';
          let offsetX = 0;
          let offsetY = 0;
          if (myId && chest.lastHitBy && chest.lastHitBy[myId]) {
            if (Date.now() - chest.lastHitBy[myId] < 200) {
              offsetX = (Math.random() - 0.5) * 4;
              offsetY = (Math.random() - 0.5) * 4;
            }
          }
          if (chestImgReady) {
            ctx.drawImage(chestImg, chest.x - 12 + offsetX, chest.y - 12 + offsetY, 24, 24);
          } else {
            ctx.font = '24px Arial';
            ctx.fillText('🧰', chest.x + offsetX, chest.y + 8 + offsetY);
          }

          // === DEBUG HITBOX COFRE ===
          {
            const CHEST_HB_HW = 12;
            const CHEST_HB_HH = 6;
            const hbCY = chest.y + 6;
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 215, 0, 0.95)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.strokeRect(chest.x - CHEST_HB_HW + offsetX, hbCY - CHEST_HB_HH + offsetY, CHEST_HB_HW * 2, CHEST_HB_HH * 2);
            ctx.fillStyle = 'rgba(255, 215, 0, 0.2)';
            ctx.fillRect(chest.x - CHEST_HB_HW + offsetX, hbCY - CHEST_HB_HH + offsetY, CHEST_HB_HW * 2, CHEST_HB_HH * 2);
            ctx.restore();
          }

        } else if (entity.type === 'tree') {
          const { id, tree } = entity;
          ctx.textAlign = 'center';
          let offsetX = 0;
          let offsetY = 0;
          
          // Efecto de hit del servidor (cuando alguien mina de verdad)
          if (myId && tree.lastHitBy && tree.lastHitBy[myId]) {
            if (Date.now() - tree.lastHitBy[myId] < 200) {
              offsetX = (Math.random() - 0.5) * 4;
              offsetY = (Math.random() - 0.5) * 4;
            }
          }

          // FASE 3: GAME FEEL - Feedback de minado visual local
          let isLocalBumping = false;
          const bumpTime = localEntityBumps.get(id);
          const age = bumpTime ? Date.now() - bumpTime : 9999;
          if (age < 150) {
            isLocalBumping = true;
            // Shake horizontal rápido
            offsetX += Math.sin(age / 15) * 2;
          } else if (bumpTime) {
            localEntityBumps.delete(id);
          }

          const VARIANT_SIZES = {
            'tree1': { w: 60, h: 97 },   // 514x825 ratio ~1.61
            'tree2': { w: 60, h: 72 },   // 515x614 ratio ~1.19
            'vetaoro': { w: 40, h: 36 },
            'vetahierro': { w: 40, h: 35 },
            'stone4': { w: 45, h: 30 },
            'btree1': { w: 40, h: 40 },
            'cactus1': { w: 30, h: 40 },
            'wall1': { w: 50, h: 25 },
            'wall2': { w: 45, h: 25 },
            'wall3': { w: 45, h: 30 },
            'column1': { w: 35, h: 60 },
            'column2': { w: 35, h: 53 },
            'column3': { w: 35, h: 54 },
          };
          const size = VARIANT_SIZES[tree.variant] || { w: 60, h: 60 };
          const img = treeImgs[tree.variant];
          const ready = treeReadyMap[tree.variant];

          const isOak = (tree.variant === 'tree1' || tree.variant === 'oak');
          const isCactus = (tree.variant === 'cactus1' || tree.variant === 'cactus');
          const isStump = (tree.variant === 'btree1' || tree.variant === 'stump');
          const isVein = (tree.variant === 'vetaoro' || tree.variant === 'vetahierro');
          const isTreeHit = isLocalBumping || (tree.lastHitBy && myId && Date.now() - (tree.lastHitBy[myId] || 0) < 200);
          const oakCanvas = isOak && oakTreeRenderer.isReady ? oakTreeRenderer.getTreeCanvas(id, isTreeHit) : null;
          const cactusCanvas = isCactus && cactusRenderer.isReady ? cactusRenderer.getCactusCanvas(id, isTreeHit) : null;
          const stumpCanvas = isStump && stumpRenderer.isReady ? stumpRenderer.getStumpCanvas(id, isTreeHit) : null;
          const veinCanvas = isVein && veinRenderer.isReady ? veinRenderer.getVeinCanvas(tree.variant, id, isTreeHit) : null;

          if (oakCanvas) {
            // Roble 3D: árbol más ancho (138px) con tronco notorio
            const oakW = 138;
            const oakH = 152;
            ctx.drawImage(oakCanvas, tree.x - oakW / 2 + offsetX, tree.y + 42 - oakH + offsetY, oakW, oakH);
          } else if (cactusCanvas) {
            // Cactus 3D: vista cenital (como antes) y tamaño ampliado (86x90)
            const cactusW = 86;
            const cactusH = 90;
            ctx.drawImage(cactusCanvas, tree.x - cactusW / 2 + offsetX, tree.y + 32 - cactusH + offsetY, cactusW, cactusH);
          } else if (stumpCanvas) {
            // Tocón 3D (stump-animations.glb): perspectiva y ancho idénticos al roble 3D
            const stumpW = 138;
            const stumpH = 152;
            ctx.drawImage(stumpCanvas, tree.x - stumpW / 2 + offsetX, tree.y + 42 - stumpH + offsetY, stumpW, stumpH);
          } else if (veinCanvas) {
            // Veta de mineral 3D (Oro / Hierro)
            const veinW = 86;
            const veinH = 86;
            const vx = tree.x - veinW / 2 + offsetX;
            const vy = tree.y + 30 - veinH + offsetY;
            ctx.drawImage(veinCanvas, vx, vy, veinW, veinH);

            // Destello / brillo periódico sobre las partes de mineral
            const isGold = tree.variant === 'vetaoro';
            const now = Date.now();
            const phase = ((now / 1400) + ((tree.x * 0.17 + tree.y * 0.31) % 10)) % 1;
            if (phase < 0.22) {
              const sparkProgress = phase / 0.22;
              const sparkAlpha = Math.sin(sparkProgress * Math.PI);
              if (sparkAlpha > 0.05) {
                const sparkX = vx + veinW * 0.5 + Math.sin(tree.x * 12.3) * (veinW * 0.14);
                const sparkY = vy + veinH * 0.44 + Math.cos(tree.y * 7.7) * (veinH * 0.12);
                const sparkSize = 3.5 + sparkAlpha * 4.5;

                ctx.save();
                ctx.fillStyle = isGold ? `rgba(255, 240, 130, ${sparkAlpha * 0.95})` : `rgba(210, 240, 255, ${sparkAlpha * 0.95})`;

                // Destello estrella de 4 puntas
                ctx.beginPath();
                ctx.moveTo(sparkX, sparkY - sparkSize);
                ctx.quadraticCurveTo(sparkX, sparkY, sparkX + sparkSize, sparkY);
                ctx.quadraticCurveTo(sparkX, sparkY, sparkX, sparkY + sparkSize);
                ctx.quadraticCurveTo(sparkX, sparkY, sparkX - sparkSize, sparkY);
                ctx.quadraticCurveTo(sparkX, sparkY, sparkX, sparkY - sparkSize);
                ctx.fill();

                // Núcleo blanco
                ctx.beginPath();
                ctx.arc(sparkX, sparkY, 1.2, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(255, 255, 255, ${sparkAlpha})`;
                ctx.fill();
                ctx.restore();
              }
            }
          } else if (ready && img) {
            // Anclar la base (borde inferior del sprite) a tree.y + 30
            ctx.drawImage(img, tree.x - size.w / 2 + offsetX, tree.y + 30 - size.h + offsetY, size.w, size.h);
          } else {
            ctx.font = '36px Arial';
            const fallbackEmoji = tree.variant && tree.variant.startsWith('stone') ? '🪨' : (tree.variant && tree.variant.includes('cactus') ? '🌵' : '🪵');
            ctx.fillText(fallbackEmoji, tree.x + offsetX, tree.y + 8 + offsetY);
          }

          // === DEBUG HITBOX (TODOS LOS OBJETOS COLISIONABLES) ===
          {
            let hbHW = 12, hbHH = 7, hbCY = tree.y + 22;
            let hbColor = 'rgba(160, 200, 255, 0.95)';
            let hbFill = 'rgba(160, 200, 255, 0.2)';
            const isWallVar = tree.variant && tree.variant.startsWith('wall');
            const isBTree = (tree.variant === 'btree1');
            const isStone = tree.variant && (tree.variant.startsWith('stone') || tree.variant.startsWith('veta'));

            if (isOak) {
              hbHW = 16;
              hbHH = 7;
              hbCY = tree.y - 1;
              hbColor = 'rgba(255, 70, 70, 0.95)'; // Rojo: Roble 3D
              hbFill = 'rgba(255, 70, 70, 0.22)';
            } else if (isCactus) {
              hbHW = 13;
              hbHH = 7;
              hbCY = tree.y + 2;
              hbColor = 'rgba(34, 197, 94, 0.95)'; // Verde: Cactus
              hbFill = 'rgba(34, 197, 94, 0.22)';
            } else if (isBTree) {
              hbHW = 16;
              hbHH = 7;
              hbCY = tree.y - 1;
              hbColor = 'rgba(249, 115, 22, 0.95)'; // Naranja: Árbol roto / tocón 3D
              hbFill = 'rgba(249, 115, 22, 0.25)';
            } else if (isWallVar) {
              hbHW = 18;
              hbHH = 6;
              hbCY = tree.y + 22;
              hbColor = 'rgba(217, 119, 6, 0.95)'; // Ámbar/muro
              hbFill = 'rgba(217, 119, 6, 0.25)';
            } else if (isStone) {
              const isVein = (tree.variant === 'vetaoro' || tree.variant === 'vetahierro');
              hbHW = isVein ? 19 : 12;
              hbHH = isVein ? 10 : 7;
              hbCY = isVein ? tree.y - 1 : tree.y + 22;
              hbColor = tree.variant === 'vetaoro' ? 'rgba(234, 179, 8, 0.95)' : (tree.variant === 'vetahierro' ? 'rgba(147, 197, 253, 0.95)' : 'rgba(56, 189, 248, 0.95)');
              hbFill = tree.variant === 'vetaoro' ? 'rgba(234, 179, 8, 0.25)' : (tree.variant === 'vetahierro' ? 'rgba(147, 197, 253, 0.25)' : 'rgba(56, 189, 248, 0.22)');
            } else {
              // Árboles 2D clásicos (tree2, tree3)
              hbHW = 12;
              hbHH = 7;
              hbCY = tree.y + 22;
              hbColor = 'rgba(163, 230, 53, 0.95)'; // Verde lima: Otros árboles
              hbFill = 'rgba(163, 230, 53, 0.22)';
            }

            ctx.save();
            ctx.strokeStyle = hbColor;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.strokeRect(tree.x - hbHW + offsetX, hbCY - hbHH + offsetY, hbHW * 2, hbHH * 2);
            ctx.fillStyle = hbFill;
            ctx.fillRect(tree.x - hbHW + offsetX, hbCY - hbHH + offsetY, hbHW * 2, hbHH * 2);
            ctx.restore();
          }
          // === FIN DEBUG HITBOX ===

          // Dibujar el pickaxe animado solo en obstáculos mineables
          if (isLocalBumping && MINEABLE_VARIANTS.has(tree.variant)) {
            ctx.save();
            ctx.font = '16px Arial';
            ctx.globalAlpha = 1 - (age / 150);
            const riseY = (age / 150) * 10;
            ctx.fillText('⛏️', tree.x, tree.y + 30 - size.h - 10 - riseY);
            ctx.restore();
          }

        } else if (entity.type === 'player') {
          const { id, sPlayer, rPlayer } = entity;
          if (!sPlayer || !rPlayer) continue;

          // Sprite del jugador (3D Three.js para Recluta / Base1 o 2D Canvas clásico)
          const playerSkin = (id === myId && selectedChar)
            ? getCharSkin(selectedChar)
            : (sPlayer.skin || (sPlayer.characterId && localStorage.getItem('isle_skin_' + sPlayer.characterId)) || 'default');
          const is3D = playerSkin === 'recruit' || playerSkin === 'base1' || playerSkin === 'recruit_female';
          let drawn3D = false;

          if (is3D) {
            const playerSkinColor = (id === myId && selectedChar?.equipment?.skinColor !== undefined)
              ? selectedChar.equipment.skinColor
              : (sPlayer.skinColor !== undefined
                  ? sPlayer.skinColor
                  : (sPlayer.equipment?.skinColor !== undefined
                      ? sPlayer.equipment.skinColor
                      : (sPlayer.characterId && parseInt(localStorage.getItem('isle_skinColor_' + sPlayer.characterId), 10)) || 0));

            const playerClothesColor = (id === myId && selectedChar?.equipment?.clothesColor !== undefined)
              ? selectedChar.equipment.clothesColor
              : (sPlayer.clothesColor !== undefined
                  ? sPlayer.clothesColor
                  : (sPlayer.equipment?.clothesColor !== undefined
                      ? sPlayer.equipment.clothesColor
                      : (sPlayer.characterId && parseInt(localStorage.getItem('isle_clothesColor_' + sPlayer.characterId), 10)) || 0));

            if (!recruitRenderers.has(id) || recruitRenderers.get(id).skin !== playerSkin) {
              if (recruitRenderers.has(id)) {
                recruitRenderers.get(id).destroy();
              }
              recruitRenderers.set(id, new RecruitRenderer(128, 128, false, playerSkin, playerSkinColor, playerClothesColor));
            }
            const rRenderer = recruitRenderers.get(id);
            if (rRenderer && rRenderer.isReady) {
              const isMoving = id === myId
                ? (inputs.x !== 0 || inputs.y !== 0)
                : ((sPlayer.frame && sPlayer.frame > 0) || (sPlayer.inputs && (sPlayer.inputs.x !== 0 || sPlayer.inputs.y !== 0)));

              const isSprinting = id === myId
                ? (isMoving && canSprint)
                : (isMoving && !!(sPlayer.isSprinting || (sPlayer.inputs && sPlayer.inputs.sprint)));

              // Determinar si tiene arma equipada y si es usuario de orbes:
              // Para usuarios de orbes (Mago, Lightning, Ice, Fire o con orbe en mano), no se hace animación de golpe de espada
              const hasOrbEquipped = id === myId
                ? !!(inventoryRef.current && inventoryRef.current.orb)
                : (sPlayer.charClass === 'Mago' || sPlayer.charClass === 'Lightning' || sPlayer.charClass === 'Ice' || sPlayer.charClass === 'Fire');
              const isOrbUser = hasOrbEquipped || (sPlayer.charClass === 'Mago' || sPlayer.charClass === 'Lightning' || sPlayer.charClass === 'Ice' || sPlayer.charClass === 'Fire');

              const hasWeapon = id === myId
                ? (!!(inventoryRef.current && inventoryRef.current.weapon) || !!(sPlayer && sPlayer.hasWeapon))
                : !!(sPlayer.hasWeapon);

              const isBow = id === myId
                ? !!(inventoryRef.current?.weapon && (inventoryRef.current.weapon.type === 'bow' || inventoryRef.current.weapon.id?.startsWith('bow') || (inventoryRef.current.weapon.name && inventoryRef.current.weapon.name.toLowerCase().includes('arco'))))
                : !!sPlayer.isBow;

              const isStaff = id === myId
                ? !!(inventoryRef.current?.weapon && (inventoryRef.current.weapon.type === 'staff' || inventoryRef.current.weapon.id?.startsWith('staff') || (inventoryRef.current.weapon.name && (inventoryRef.current.weapon.name.toLowerCase().includes('báculo') || inventoryRef.current.weapon.name.toLowerCase().includes('bastón') || inventoryRef.current.weapon.name.toLowerCase().includes('cetro') || inventoryRef.current.weapon.name.toLowerCase().includes('vara')))))
                : !!sPlayer.isStaff;

              const orbColor = id === myId
                ? (inventoryRef.current?.orb?.color || null)
                : (sPlayer.orbColor || null);

              const hasHelmet = id === myId
                ? !!inventoryRef.current?.helmet
                : !!sPlayer.hasHelmet;

              const hasChestplate = id === myId
                ? !!inventoryRef.current?.chestplate
                : !!sPlayer.hasChestplate;

              rRenderer.update({
                isMoving,
                isSprinting,
                isColliding: (id === myId ? localIsColliding : false) && !isOrbUser,
                direction: sPlayer.direction || 'down',
                inputVector: id === myId ? inputs : (sPlayer.inputs || null),
                hasWeapon: hasWeapon,
                isBow,
                isStaff,
                orbColor,
                isOrb: isOrbUser,
                hasHelmet,
                hasChestplate,
                collisionTargetAngle: id === myId ? localCollisionTargetAngle : null,
                skinColor: playerSkinColor,
                clothesColor: playerClothesColor
              });

              // Dibujar canvas Three.js (tamaño agrandado a 50x50)
              ctx.drawImage(
                rRenderer.getCanvas(),
                rPlayer.x - 18, rPlayer.y - 31, 50, 50
              );
              drawn3D = true;
            }
          }

          if (!drawn3D) {
            if (playerImgReady && playerImg.complete && playerImg.naturalWidth > 0) {
              const PLAYER_DIRECTION_ROW = { down: 0, up: 1, left: 2, right: 3 };
              const row = PLAYER_DIRECTION_ROW[sPlayer.direction || 'down'] ?? 0;
              const col = sPlayer.frame || 0;
              const FRAME_SIZE = 256;
              ctx.drawImage(
                playerImg,
                col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                rPlayer.x - 9, rPlayer.y - 18, 32, 32
              );
            } else {
              ctx.fillStyle = sPlayer.color;
              ctx.beginPath();
              ctx.roundRect(rPlayer.x, rPlayer.y, 14, 14, 2);
              ctx.fill();
            }
          }

          // Offset vertical para que las barras y el nombre nunca tapen la cara del modelo 3D (o 2D)
          const uiYOffset = drawn3D ? 18 : 4;

          // Separación limpia entre barras y textos
          const hpBarY = rPlayer.y - 28 - uiYOffset;
          const stamBarY = rPlayer.y - 20 - uiYOffset; // 4px de espacio libre entre HP (alto 4) y Stamina
          const nameY = rPlayer.y - 36 - uiYOffset;
          const badgeY = rPlayer.y - 41 - uiYOffset;

          // Nombre de jugador
          ctx.fillStyle = id === myId ? '#a5b4fc' : '#ffffff';
          ctx.font = id === myId ? 'bold 11px Arial' : '10px Arial';
          ctx.textAlign = 'center';
          const displayName = sPlayer.name || (id === myId ? 'Tú' : id.substring(0, 4));
          ctx.fillText(displayName, rPlayer.x + 7, nameY);

          // Level badge
          const lvl = sPlayer.level || 1;
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.beginPath();
          ctx.roundRect(rPlayer.x + 15, badgeY, 18, 12, 3);
          ctx.fill();
          ctx.fillStyle = '#ffd700';
          ctx.font = 'bold 8px Arial';
          ctx.textAlign = 'center';
          ctx.fillText('L' + lvl, rPlayer.x + 24, badgeY + 9);

          // HP bar
          const maxHp = (sPlayer.statsTotal && sPlayer.statsTotal.maxHp) || sPlayer.maxHp || 100;
          const hpPercent = Math.max(0, sPlayer.hp / maxHp);
          ctx.fillStyle = '#550000';
          ctx.fillRect(rPlayer.x - 5, hpBarY, 20, 4);
          ctx.fillStyle = hpPercent > 0.5 ? '#00dd00' : hpPercent > 0.25 ? '#ffaa00' : '#ff2200';
          ctx.fillRect(rPlayer.x - 5, hpBarY, 20 * hpPercent, 4);
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.strokeRect(rPlayer.x - 5, hpBarY, 20, 4);

          // Barra de estamina (visible cuando corre o recarga, separada limpiamente de la de vida)
          if (id === myId) {
            const stamPct = Math.max(0, Math.min(1, localStamina / 100));
            if (stamPct < 0.99 || localExhausted) {
              ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
              ctx.fillRect(rPlayer.x - 5, stamBarY, 20, 2.5);
              ctx.fillStyle = localExhausted ? '#ef4444' : '#38bdf8';
              ctx.fillRect(rPlayer.x - 5, stamBarY, 20 * stamPct, 2.5);
              ctx.strokeStyle = '#000';
              ctx.lineWidth = 0.5;
              ctx.strokeRect(rPlayer.x - 5, stamBarY, 20, 2.5);
            }
          }

          // === DEBUG HITBOX JUGADOR ===
          {
            const hbSize = 14; // PLAYER_SIZE
            ctx.save();
            ctx.strokeStyle = id === myId ? 'rgba(100, 180, 255, 1.0)' : 'rgba(255, 200, 60, 1.0)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.strokeRect(rPlayer.x, rPlayer.y, hbSize, hbSize);
            ctx.fillStyle = id === myId ? 'rgba(100, 180, 255, 0.15)' : 'rgba(255, 200, 60, 0.15)';
            ctx.fillRect(rPlayer.x, rPlayer.y, hbSize, hbSize);
            ctx.restore();
          }
          // === FIN DEBUG HITBOX JUGADOR ===

        } else if (entity.type === 'mob') {
          const { mob } = entity;
          const scale = mob.isElite ? 1.25 : 1.0;

          // ===== SPRITE (scaled for elite) =====
          ctx.save();
          ctx.translate(mob.x + 11, mob.y + 7);
          ctx.scale(scale, scale);
          ctx.translate(-(mob.x + 11), -(mob.y + 7));

          if (mob.type === 'ghost') {
            const nowTime = Date.now();
            let isGhostColliding = false;
            let targetAngle = null;

            // 1. Detección de proximidad con jugadores (para estocada 'thrust')
            const players = serverWorld.players || {};
            let closestDist = Infinity;
            for (const pid in players) {
              const p = players[pid];
              if (!p) continue;
              const pCenterX = (pid === myId ? localPrediction.x : p.x) + 7;
              const pCenterY = (pid === myId ? localPrediction.y : p.y) + 7;
              const mCenterX = mob.x + 11;
              const mCenterY = mob.y + 7;
              const d = Math.hypot(pCenterX - mCenterX, pCenterY - mCenterY);
              if (d < 32) {
                isGhostColliding = true;
                if (d < closestDist) {
                  closestDist = d;
                  targetAngle = Math.atan2(pCenterX - mCenterX, pCenterY - mCenterY);
                }
              }
            }

            // 2. Feedback de bump local o playerHit cercano
            if (!isGhostColliding) {
              if (localEntityBumps.has(mob.id) && (nowTime - localEntityBumps.get(mob.id) < 400)) {
                isGhostColliding = true;
              } else if (hits.some(h => Math.hypot(h.px - (mob.x + 11), h.py - (mob.y + 7)) < 30 && (nowTime - h.time < 350))) {
                isGhostColliding = true;
              }
            }

            const drawn3D = ghostMobRenderer.draw(ctx, mob, scale, { isColliding: isGhostColliding, targetAngle });
            if (!drawn3D) {
              if (ghostImgReady) {
                const row = DIRECTION_ROW[mob.direction] ?? 0;
                const col = mob.frame || 0;
                const FRAME_SIZE = 32;
                ctx.drawImage(ghostImg,
                  col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                  mob.x - 3, mob.y - 15, 28, 28
                );
              } else {
                ctx.fillStyle = '#9333ea';
                ctx.beginPath();
                ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else if (mob.type === 'skeleton') {
            const drawn3D = skeletonMobRenderer.draw(ctx, mob, scale);
            if (!drawn3D) {
              if (skeletonImgReady) {
                const row = DIRECTION_ROW[mob.direction] ?? 0;
                const col = mob.frame || 0;
                const FRAME_SIZE = 256;
                ctx.drawImage(skeletonImg,
                  col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                  mob.x - 10, mob.y - 24, 40, 40
                );
              } else {
                ctx.fillStyle = '#d4b896';
                ctx.beginPath();
                ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else if (mob.type === 'golem') {
            const nowTime = Date.now();
            let isGolemColliding = false;
            let targetAngle = null;

            // 1. Detección de proximidad con jugadores (para estocada)
            const players = serverWorld.players || {};
            let closestDist = Infinity;
            for (const pid in players) {
              const p = players[pid];
              if (!p) continue;
              const pCenterX = (pid === myId ? localPrediction.x : p.x) + 7;
              const pCenterY = (pid === myId ? localPrediction.y : p.y) + 7;
              const mCenterX = mob.x + 11;
              const mCenterY = mob.y + 7;
              const d = Math.hypot(pCenterX - mCenterX, pCenterY - mCenterY);
              if (d < 38) {
                isGolemColliding = true;
                if (d < closestDist) {
                  closestDist = d;
                  targetAngle = Math.atan2(pCenterX - mCenterX, pCenterY - mCenterY);
                }
              }
            }

            // 2. Feedback de bump local o playerHit cercano
            if (!isGolemColliding) {
              if (localEntityBumps.has(mob.id) && (nowTime - localEntityBumps.get(mob.id) < 400)) {
                isGolemColliding = true;
              } else if (hits.some(h => Math.hypot(h.px - (mob.x + 11), h.py - (mob.y + 7)) < 36 && (nowTime - h.time < 350))) {
                isGolemColliding = true;
              }
            }

            const drawn3D = golemMobRenderer.draw(ctx, mob, scale, { isColliding: isGolemColliding, targetAngle });
            if (!drawn3D) {
              if (golemImgReady) {
                const row = DIRECTION_ROW[mob.direction] ?? 0;
                const col = mob.frame || 0;
                const FRAME_SIZE = 32;
                ctx.drawImage(golemImg,
                  col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                  mob.x - 12, mob.y - 26, 48, 48
                );
              } else {
                ctx.fillStyle = '#dc2626';
                ctx.beginPath();
                ctx.arc(mob.x + 11, mob.y + 7, 14, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else if (mob.type === 'skeleton_archer') {
            // === ARQUERO ESQUELETO 3D ===
            const nowTime = Date.now();
            let isArcherColliding = false;
            let targetAngle = null;

            // Colisión melee (thrust) si el jugador está muy cerca
            const players = serverWorld.players || {};
            let closestDist = Infinity;
            for (const pid in players) {
              const p = players[pid];
              if (!p) continue;
              const pCenterX = (pid === myId ? localPrediction.x : p.x) + 7;
              const pCenterY = (pid === myId ? localPrediction.y : p.y) + 7;
              const mCenterX = mob.x + 11;
              const mCenterY = mob.y + 7;
              const d = Math.hypot(pCenterX - mCenterX, pCenterY - mCenterY);
              if (d < 28) {
                isArcherColliding = true;
                if (d < closestDist) {
                  closestDist = d;
                  targetAngle = Math.atan2(pCenterX - mCenterX, pCenterY - mCenterY);
                }
              }
            }
            if (!isArcherColliding) {
              if (localEntityBumps.has(mob.id) && (nowTime - localEntityBumps.get(mob.id) < 400)) {
                isArcherColliding = true;
              }
            }

            archerMobRenderer.draw(ctx, mob, scale, { isColliding: isArcherColliding, targetAngle });
          } else if (mob.type === 'skeleton_mage') {
            // === MAGO ESQUELETO 3D ===
            let targetAngle = null;
            const players = serverWorld.players || {};
            let closestDist = Infinity;
            for (const pid in players) {
              const p = players[pid];
              if (!p) continue;
              const pCenterX = (pid === myId ? localPrediction.x : p.x) + 7;
              const pCenterY = (pid === myId ? localPrediction.y : p.y) + 7;
              const mCenterX = mob.x + 11;
              const mCenterY = mob.y + 7;
              const d = Math.hypot(pCenterX - mCenterX, pCenterY - mCenterY);
              if (d < closestDist && d < 360) {
                closestDist = d;
                targetAngle = Math.atan2(pCenterX - mCenterX, pCenterY - mCenterY);
              }
            }
            mageMobRenderer.draw(ctx, mob, scale, { targetAngle });
          } else {
            // === SLIME (3D slime_zombie-animations.glb) ===
            const nowTime = Date.now();
            let isSlimeColliding = false;
            let targetAngle = null;

            const players = serverWorld.players || {};
            let closestDist = Infinity;
            for (const pid in players) {
              const p = players[pid];
              if (!p) continue;
              const pCenterX = (pid === myId ? localPrediction.x : p.x) + 7;
              const pCenterY = (pid === myId ? localPrediction.y : p.y) + 7;
              const mCenterX = mob.x + 11;
              const mCenterY = mob.y + 7;
              const d = Math.hypot(pCenterX - mCenterX, pCenterY - mCenterY);
              if (d < 30) {
                isSlimeColliding = true;
                if (d < closestDist) {
                  closestDist = d;
                  targetAngle = Math.atan2(pCenterX - mCenterX, pCenterY - mCenterY);
                }
              }
            }

            if (!isSlimeColliding) {
              if (localEntityBumps.has(mob.id) && (nowTime - localEntityBumps.get(mob.id) < 400)) {
                isSlimeColliding = true;
              } else if (hits.some(h => Math.hypot(h.px - (mob.x + 11), h.py - (mob.y + 7)) < 28 && (nowTime - h.time < 350))) {
                isSlimeColliding = true;
              }
            }

            const drawn3D = slimeMobRenderer.draw(ctx, mob, scale, { isColliding: isSlimeColliding, targetAngle });
            if (!drawn3D) {
              if (slimeImgReady) {
                const row = DIRECTION_ROW[mob.direction] ?? 0;
                const col = mob.frame || 0;
                const FRAME_SIZE = 25;
                ctx.drawImage(slimeImg,
                  col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                  mob.x - 4, mob.y - 16, 30, 30
                );
              } else {
                ctx.fillStyle = '#22c55e';
                ctx.beginPath();
                ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
          ctx.restore();
          // ===== NET ROOT AURA =====
          if (mob.rootedUntil && Date.now() < mob.rootedUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const rootT = Date.now();
            
            ctx.save();
            ctx.translate(mcx, mcy);
            
            // Halo sutil en el suelo
            const haloGrad = ctx.createRadialGradient(0, 5 * scale, 0, 0, 5 * scale, 28 * scale);
            haloGrad.addColorStop(0, 'rgba(34, 197, 94, 0.4)');
            haloGrad.addColorStop(1, 'rgba(34, 197, 94, 0)');
            ctx.beginPath();
            ctx.ellipse(0, 5 * scale, 28 * scale, 14 * scale, 0, 0, Math.PI * 2);
            ctx.fillStyle = haloGrad;
            ctx.fill();

            // Dibujar líneas entrelazadas de red sobre el mob
            ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
            ctx.lineWidth = 1.5;
            ctx.shadowColor = '#22c55e';
            ctx.shadowBlur = 4;
            
            // Movimiento muy leve de forcejeo
            const struggle = Math.sin(rootT / 40) * 1;
            
            const lines = 8;
            const expandR = 24 * scale;
            for (let li = 0; li < lines; li++) {
              const angle = (Math.PI * 2 / lines) * li + (struggle * 0.1);
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.lineTo(Math.cos(angle) * expandR, Math.sin(angle) * expandR * 0.7); // achatado
              ctx.stroke();
            }
            
            // Círculos de la red (telaraña)
            for (let ci = 1; ci <= 3; ci++) {
              ctx.beginPath();
              ctx.ellipse(0, 0, expandR * (ci / 3), expandR * 0.7 * (ci / 3), 0, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(74, 222, 128, ${1.0 / ci})`;
              ctx.stroke();
            }
            
            ctx.restore();
          }

          // ===== CHAIN LIGHTNING VISUAL =====
          if (mob.chainLightningUntil && Date.now() < mob.chainLightningUntil && mob.chainLightningFrom) {
            const fx = mob.chainLightningFrom.x;
            const fy = mob.chainLightningFrom.y;
            const tx = mob.x + 11;
            const ty = mob.y + 7;
            const alpha = Math.max(0, Math.min(1.0, (mob.chainLightningUntil - Date.now()) / 150));
            const dx = tx - fx;
            const dy = ty - fy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;
              const segments = Math.max(4, Math.floor(dist / 14));
              const nx = -dy / dist;
              const ny = dx / dist;
              ctx.beginPath();
              ctx.moveTo(fx, fy);
              for (let i = 1; i < segments; i++) {
                const t2 = i / segments;
                const bx = fx + dx * t2;
                const by = fy + dy * t2;
                const jitter = Math.sin(t2 * Math.PI) * (6 + Math.random() * 8);
                const off = (Math.random() - 0.5) * jitter;
                ctx.lineTo(bx + nx * off, by + ny * off);
              }
              ctx.lineTo(tx, ty);
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.7)';
              ctx.lineWidth = 7;
              ctx.stroke();
              ctx.strokeStyle = '#bbf7d0';
              ctx.lineWidth = 3;
              ctx.stroke();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(tx, ty, 8 + Math.random() * 4, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(134, 239, 172, 0.7)';
              ctx.fill();
              ctx.restore();
            }
          }

          // ===== FROZEN AURA (ABSOLUTE ZERO x2) =====
          if (mob.frozenUntil && Date.now() < mob.frozenUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            ctx.save();
            ctx.translate(mcx, mcy);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.9)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(-14 * scale, -16 * scale, 28 * scale, 30 * scale, 5 * scale);
            ctx.fill();
            ctx.stroke();
            ctx.font = 'bold 10px sans-serif';
            ctx.fillStyle = '#e0f2fe';
            ctx.textAlign = 'center';
            ctx.fillText('❄️ x2', 0, -20 * scale);
            ctx.restore();
          }

          // ===== STUN AURA (DIVINE CATACLYSM) =====
          if (mob.stunnedUntil && Date.now() < mob.stunnedUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const st = Date.now() / 70;
            ctx.save();
            ctx.translate(mcx, mcy - 14 * scale);
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.ellipse(0, 0, 12 * scale, 4 * scale, 0, 0, Math.PI * 2);
            ctx.stroke();
            for (let si = 0; si < 3; si++) {
              const sa = st + (Math.PI * 2 / 3) * si;
              ctx.beginPath();
              ctx.arc(Math.cos(sa) * 12 * scale, Math.sin(sa) * 4 * scale, 2, 0, Math.PI * 2);
              ctx.fillStyle = '#fef08a';
              ctx.fill();
            }
            ctx.restore();
          }

          // ===== ICE SLOW AURA =====
          if (mob.slowedUntil && Date.now() < mob.slowedUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const auraT = Date.now();
            const auraPulse = 0.35 + Math.sin(auraT / 80) * 0.15;
            ctx.save();
            // Outer frost glow (sprite pre-horneado)
            const frostSprite = getGlowSprite('frost_aura', 24, [
              [0, 'rgba(125, 211, 252, 0.8)'],
              [0.6, 'rgba(56, 189, 248, 0.4)'],
              [1, 'rgba(14, 165, 233, 0)']
            ]);
            const frostR = 18 * scale;
            ctx.globalAlpha = auraPulse;
            ctx.drawImage(frostSprite, mcx - frostR, mcy - frostR, frostR * 2, frostR * 2);
            ctx.globalAlpha = 1.0;
            // Snowflake icon above mob
            ctx.font = `bold ${8 * scale}px Arial`;
            ctx.textAlign = 'center';
            ctx.fillStyle = `rgba(186, 230, 253, ${auraPulse + 0.2})`;
            ctx.fillText('❄', mcx, mcy - 20 * scale);
            ctx.restore();
          }

          // ===== FIRE BURN AURA =====
          if (mob.burningUntil && Date.now() < mob.burningUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const fireT = Date.now();
            const firePulse = 0.4 + Math.sin(fireT / 60) * 0.2;
            ctx.save();

            // Outer fire glow (sprite pre-horneado)
            const burnSprite = getGlowSprite('burn_aura', 24, [
              [0, 'rgba(251, 146, 60, 0.85)'],
              [0.5, 'rgba(220, 38, 38, 0.5)'],
              [1, 'rgba(127, 29, 29, 0)']
            ]);
            const burnR = 20 * scale;
            ctx.globalAlpha = Math.min(1, firePulse + 0.15);
            ctx.drawImage(burnSprite, mcx - burnR, mcy - burnR, burnR * 2, burnR * 2);
            ctx.globalAlpha = 1.0;

            // Llamas animadas (pequeños arcos sobre el mob)
            const numFlames = 4;
            for (let f = 0; f < numFlames; f++) {
              const fAngle = (fireT / 180 + (f * Math.PI * 2) / numFlames) % (Math.PI * 2);
              const fr = (13 + Math.sin(fireT / 80 + f) * 3) * scale;
              const fx = mcx + Math.cos(fAngle) * fr * 0.6;
              const fy = mcy + Math.sin(fAngle) * fr * 0.4 - 4 * scale; // ligeramente arriba
              ctx.beginPath();
              ctx.arc(fx, fy, (2 + Math.sin(fireT / 50 + f * 1.3)) * scale, 0, Math.PI * 2);
              ctx.fillStyle = f % 2 === 0
                ? `rgba(251, 191, 36, ${firePulse + 0.3})`
                : `rgba(239, 68, 68, ${firePulse + 0.2})`;
              ctx.fill();
            }

            // Icono 🔥 sobre el mob
            ctx.font = `bold ${9 * scale}px Arial`;
            ctx.textAlign = 'center';
            ctx.fillStyle = `rgba(255, 200, 50, ${firePulse + 0.4})`;
            ctx.fillText('\uD83D\uDD25', mcx, mcy - 22 * scale);
            ctx.restore();
          }

          // ===== ELITE NAME in RED above everything =====
          if (mob.isElite) {
            const eliteNames = { slime: 'ELITE SLIME', ghost: 'ELITE ZOMBIE', skeleton: 'ELITE SKELETON', skeleton_archer: 'ELITE ARCHER', skeleton_mage: 'ELITE MAGE', golem: 'ELITE GOLEM' };
            const eName = eliteNames[mob.type] || 'ELITE';
            ctx.font = 'bold 9px Arial';
            ctx.textAlign = 'center';
            const nameW = ctx.measureText(eName).width + 8;
            
            // Red background pill
            ctx.fillStyle = 'rgba(180, 0, 0, 0.8)';
            ctx.beginPath();
            ctx.roundRect(mob.x + 11 - nameW / 2, mob.y - 58, nameW, 14, 4);
            ctx.fill();
            
            // Name text
            ctx.fillStyle = '#ffffff';
            ctx.fillText(eName, mob.x + 11, mob.y - 47);
          }

          // ===== LEVEL BADGE =====
          const mLvl = mob.level || 1;
          const myPlayer = serverWorld.players[socketRef.current?.id] || {};
          const pLvl = myPlayer.level || 1;
          const lvlDiff = mLvl - pLvl;
          
          let lvlColor = '#ffffff';
          if (mob.isElite) lvlColor = '#ff4444';
          else if (lvlDiff >= 5) lvlColor = '#ef4444';
          else if (lvlDiff <= -5) lvlColor = '#9ca3af';
          else if (lvlDiff >= 2) lvlColor = '#f97316';
          
          const txt = (mob.isElite ? '⚔ L' : 'L') + mLvl;
          ctx.font = 'bold 8px Arial';
          const txtWidth = ctx.measureText(txt).width + 10;
          
          ctx.fillStyle = mob.isElite ? 'rgba(100,0,0,0.75)' : 'rgba(0,0,0,0.65)';
          ctx.beginPath();
          ctx.roundRect(mob.x + 11 - txtWidth/2, mob.y - 46, txtWidth, 12, 3);
          ctx.fill();
          
          ctx.fillStyle = lvlColor;
          ctx.textAlign = 'center';
          ctx.fillText(txt, mob.x + 11, mob.y - 36);

          // ===== HP BAR =====
          const mobHpPct = Math.max(0, mob.hp / mob.maxHp);
          const barW = 24 * scale;
          ctx.fillStyle = '#550000';
          ctx.fillRect(mob.x + 11 - barW/2, mob.y - 32, barW, 4);
          ctx.fillStyle = mobHpPct > 0.5 ? '#00dd00' : mobHpPct > 0.25 ? '#ffaa00' : '#ff2200';
          ctx.fillRect(mob.x + 11 - barW/2, mob.y - 32, barW * mobHpPct, 4);
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.strokeRect(mob.x + 11 - barW/2, mob.y - 32, barW, 4);

          // === DEBUG HITBOX MOB ===
          {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const mr = (mob.type === 'golem' ? 14 : 9) * scale;
            ctx.save();
            ctx.strokeStyle = 'rgba(236, 72, 153, 0.95)'; // Magenta
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            ctx.arc(mcx, mcy, mr, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = 'rgba(236, 72, 153, 0.2)';
            ctx.fill();
            ctx.restore();
          }
        }
      }

      // Hit effects
      const now = Date.now();
      for (let i = hits.length - 1; i >= 0; i--) {
        const hit = hits[i];
        const age = now - hit.time;
        if (age > 350) { hits.splice(i, 1); }
        else if (typeof hit.px === 'number' && typeof hit.py === 'number' && !isNaN(hit.px) && !isNaN(hit.py)) {
          const alpha = 1 - age / 350;
          const radius = 8 + (age / 350) * 20;
          ctx.beginPath();
          ctx.arc(hit.px, hit.py, radius, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,80,0,' + alpha + ')';
          ctx.fill();
          ctx.font = 'bold ' + Math.floor(14 + age / 25) + 'px Arial';
          ctx.fillStyle = 'rgba(255,255,0,' + alpha + ')';
          ctx.textAlign = 'center';
          ctx.fillText('💥', hit.px, hit.py - age / 9);
        } else {
          hits.splice(i, 1); // Remove invalid hits to prevent memory leaks
        }
      }

      // Dibujar marcador de tap-to-move si existe targetPos y no estamos manteniendo apretado
      if (targetPos && !isPointerDown) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const pulse = Math.sin(Date.now() / 150) * 2;
        ctx.arc(targetPos.x, targetPos.y, 8 + pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.fill();
        // Crucecita interna
        ctx.beginPath();
        ctx.moveTo(targetPos.x - 4, targetPos.y);
        ctx.lineTo(targetPos.x + 4, targetPos.y);
        ctx.moveTo(targetPos.x, targetPos.y - 4);
        ctx.lineTo(targetPos.x, targetPos.y + 4);
        ctx.stroke();
        ctx.restore();
      }

      // --- RANGED CLASS: Range Indicator & Target Reticle ---
      const myClass = myId && serverWorld.players[myId] ? serverWorld.players[myId].charClass : null;
      const isRangedClass = myClass === 'Arquero' || myClass === 'Mago' || myClass === 'Lightning' || myClass === 'Ice' || myClass === 'Fire';

      const eq = inventoryRef.current || {};
      const myOrb = eq.orb;
      const hasGreenOrb = myOrb && (myOrb.id === 'orb_green' || myOrb.color === '#22c55e' || (myOrb.name && myOrb.name.toLowerCase().includes('verde')));
      const orbRangeBonus = myOrb?.orbStats?.rangeBonus || 0;
      const archerRange = hasGreenOrb ? (250 + orbRangeBonus) : 175;

      const classRange = myClass === 'Mago' ? (180 + orbRangeBonus)
        : (myClass === 'Lightning' || myClass === 'Ice') ? (220 + orbRangeBonus)
        : myClass === 'Fire' ? (230 + orbRangeBonus)
        : archerRange;

      if (isRangedClass && myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        const pcx = p.x + 10;
        const pcy = p.y + 10;

        // Range circle
        ctx.save();
        ctx.beginPath();
        ctx.arc(pcx, pcy, classRange, 0, Math.PI * 2);
        ctx.fillStyle = myClass === 'Mago' ? 'rgba(160, 40, 255, 0.04)' : myClass === 'Lightning' ? 'rgba(234, 179, 8, 0.05)' : 'rgba(255, 255, 255, 0.03)';
        ctx.fill();
        ctx.strokeStyle = myClass === 'Mago' ? 'rgba(180, 60, 255, 0.35)' : myClass === 'Lightning' ? 'rgba(250, 204, 21, 0.5)' : 'rgba(255, 255, 255, 0.3)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        // Target reticle
        if (localTargetId) {
          const targetMob = (serverWorld.mobs || []).find(m => m.id === localTargetId);
          if (targetMob && targetMob.alive) {
            const mcx = targetMob.x + 11;
            const mcy = targetMob.y + 7;
            const dist = Math.sqrt(Math.pow(mcx - pcx, 2) + Math.pow(mcy - pcy, 2));
            const inRange = dist <= classRange;
            const t = Date.now();
            const pulse = Math.sin(t / 200) * 3;
            const rotAngle = (t / 800) % (Math.PI * 2);

            ctx.save();
            ctx.translate(mcx, mcy);
            ctx.rotate(rotAngle);

            if (myClass === 'Mago') {
              ctx.strokeStyle = inRange ? 'rgba(200, 80, 255, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = inRange ? 'rgba(180, 60, 255, 0.12)' : 'rgba(255, 80, 80, 0.08)';
              ctx.fill();
            } else if (myClass === 'Lightning') {
              ctx.strokeStyle = inRange ? 'rgba(250, 204, 21, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = inRange ? 'rgba(250, 204, 21, 0.15)' : 'rgba(255, 80, 80, 0.08)';
              ctx.fill();
            } else {
              ctx.strokeStyle = inRange ? 'rgba(34, 197, 94, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
            }

            const r = 14 + pulse;
            const tick = 5;
            for (let i = 0; i < 4; i++) {
              const a = (Math.PI / 2) * i;
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * (r - tick), Math.sin(a) * (r - tick));
              ctx.lineTo(Math.cos(a) * (r + tick), Math.sin(a) * (r + tick));
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      // --- PROJECTILE RENDERING (Archer arrows + Mage orbs) ---
      if (serverWorld.projectiles) {
        for (const projId in serverWorld.projectiles) {
          const proj = serverWorld.projectiles[projId];
          if (!proj) continue;

          if (proj.type === 'lightning') {
            // === LIGHTNING BEAM: Rayo amarillo eléctrico que se estira y desvanece ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 250;
            if (elapsed > duration) continue;

            const progress = Math.min(1.0, elapsed / 70); // se estira al 100% en 70ms
            const alpha = Math.max(0, Math.min(1.0, (duration - elapsed) / 120)); // desvanece en los últimos 120ms

            const sx = proj.startX !== undefined ? proj.startX : proj.x;
            const sy = proj.startY !== undefined ? proj.startY : proj.y;
            const tx = proj.targetX !== undefined ? proj.targetX : proj.x;
            const ty = proj.targetY !== undefined ? proj.targetY : proj.y;

            const curTx = sx + (tx - sx) * progress;
            const curTy = sy + (ty - sy) * progress;

            const dx = curTx - sx;
            const dy = curTy - sy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;

              const segments = Math.max(4, Math.floor(dist / 18));
              const nx = -dy / dist;
              const ny = dx / dist;

              ctx.beginPath();
              ctx.moveTo(sx, sy);

              for (let i = 1; i < segments; i++) {
                const t = i / segments;
                const basePx = sx + dx * t;
                const basePy = sy + dy * t;
                const jitterMag = Math.sin(t * Math.PI) * (10 + Math.random() * 12);
                const offset = (Math.random() - 0.5) * jitterMag;
                const px = basePx + nx * offset;
                const py = basePy + ny * offset;
                ctx.lineTo(px, py);
              }
              ctx.lineTo(curTx, curTy);

              // Brillo exterior amarillo
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
              ctx.lineWidth = 7;
              ctx.stroke();

              // Línea media amarilla brillante
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = 3;
              ctx.stroke();

              // Núcleo blanco
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.stroke();

              // Destello de impacto al llegar al objetivo
              if (progress >= 0.95) {
                ctx.beginPath();
                ctx.arc(curTx, curTy, 10 + Math.random() * 6, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(254, 240, 138, 0.6)';
                ctx.fill();

                for (let sp = 0; sp < 4; sp++) {
                  const sa = Math.random() * Math.PI * 2;
                  const sl = 8 + Math.random() * 10;
                  ctx.beginPath();
                  ctx.moveTo(curTx, curTy);
                  ctx.lineTo(curTx + Math.cos(sa) * sl, curTy + Math.sin(sa) * sl);
                  ctx.strokeStyle = '#ffffff';
                  ctx.lineWidth = 1.5;
                  ctx.stroke();
                }
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'chain_lightning') {
            // === CHAIN LIGHTNING: rayo verde-amarillo que salta de mob a mob ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 250;
            if (elapsed > duration) continue;

            const progress = Math.min(1.0, elapsed / 80);
            const alpha = Math.max(0, Math.min(1.0, (duration - elapsed) / 100));

            const sx = proj.startX;
            const sy = proj.startY;
            const tx = proj.targetX;
            const ty = proj.targetY;
            if (sx === undefined || tx === undefined) continue;

            const curTx = sx + (tx - sx) * progress;
            const curTy = sy + (ty - sy) * progress;
            const dx = curTx - sx;
            const dy = curTy - sy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;

              const segments = Math.max(4, Math.floor(dist / 14));
              const nx = -dy / dist;
              const ny = dx / dist;

              ctx.beginPath();
              ctx.moveTo(sx, sy);
              for (let i = 1; i < segments; i++) {
                const t2 = i / segments;
                const basePx = sx + dx * t2;
                const basePy = sy + dy * t2;
                const jitter = Math.sin(t2 * Math.PI) * (8 + Math.random() * 10);
                const offset = (Math.random() - 0.5) * jitter;
                ctx.lineTo(basePx + nx * offset, basePy + ny * offset);
              }
              ctx.lineTo(curTx, curTy);

              // Glow exterior verde
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
              ctx.lineWidth = 6;
              ctx.stroke();

              // Línea interior amarillo-verde
              ctx.strokeStyle = '#bbf7d0';
              ctx.lineWidth = 2.5;
              ctx.stroke();

              // Núcleo blanco
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1;
              ctx.stroke();

              if (progress >= 0.9) {
                ctx.beginPath();
                ctx.arc(curTx, curTy, 8 + Math.random() * 5, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(134, 239, 172, 0.6)';
                ctx.fill();
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'net') {
            // === NET: red verde que vuela y se expande al impactar ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 500;
            if (elapsed > duration) continue;

            const sx = proj.startX;
            const sy = proj.startY;
            const tx = proj.targetX;
            const ty = proj.targetY;
            if (sx === undefined || tx === undefined) continue;

            const flyDuration = duration * 0.5; // primera mitad: vuela
            const expandDuration = duration * 0.5; // segunda mitad: se expande

            if (elapsed < flyDuration) {
              // FASE 1: red viajando como proyectil
              const t2 = elapsed / flyDuration;
              const cx = sx + (tx - sx) * t2;
              const cy = sy + (ty - sy) * t2;
              const alpha = 0.9;

              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.translate(cx, cy);

              // Nodo central
              ctx.beginPath();
              ctx.arc(0, 0, 3, 0, Math.PI * 2);
              ctx.fillStyle = '#22c55e';
              ctx.fill();

              // Hilos de la red
              const lines = 8;
              const lineLen = 9;
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
              ctx.lineWidth = 1.5;
              for (let li = 0; li < lines; li++) {
                const angle = (Math.PI * 2 / lines) * li;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(angle) * lineLen, Math.sin(angle) * lineLen);
                ctx.stroke();
              }
              // Círculos concéntricos
              for (let ci = 1; ci <= 3; ci++) {
                ctx.beginPath();
                ctx.arc(0, 0, lineLen * (ci / 2), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(74, 222, 128, ${0.6 / ci})`;
                ctx.lineWidth = 1;
                ctx.stroke();
              }

              ctx.restore();
            } else {
              // FASE 2: red expandiéndose en el objetivo
              const t2 = (elapsed - flyDuration) / expandDuration;
              const expandR = 4 + t2 * 20;
              const alpha = Math.max(0, 1 - t2);

              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.translate(tx, ty);

              // Red expandida: líneas radiales
              const lines = 8;
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
              ctx.lineWidth = 1.5;
              for (let li = 0; li < lines; li++) {
                const angle = (Math.PI * 2 / lines) * li;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(angle) * expandR, Math.sin(angle) * expandR);
                ctx.stroke();
              }
              // Círculos de la red
              for (let ci = 1; ci <= 3; ci++) {
                ctx.beginPath();
                ctx.arc(0, 0, expandR * (ci / 3), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(74, 222, 128, ${alpha * 0.7})`;
                ctx.lineWidth = 1;
                ctx.stroke();
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'mob_saturn_orb') {
            // === ORBE SATURNO DEL MAGO ESQUELETO: muy grande, violeta con anillos tipo Saturno ===
            const t = Date.now();
            const pulse = Math.sin(t / 140) * 1.8;
            const orbR = 14 + pulse;
            const ringTilt = -0.35 + Math.sin(t / 450) * 0.08;

            ctx.save();
            ctx.translate(proj.x, proj.y);

            // Halo exterior violeta
            const saturnGlow = getGlowSprite('saturn_orb_glow', 32, [
              [0, 'rgba(192, 92, 255, 0.72)'],
              [0.45, 'rgba(147, 51, 234, 0.35)'],
              [1, 'rgba(88, 28, 135, 0)']
            ]);
            const gR = orbR * 3.0;
            ctx.drawImage(saturnGlow, -gR, -gR, gR * 2, gR * 2);

            // Mitad trasera del anillo de Saturno
            ctx.save();
            ctx.rotate(ringTilt);
            ctx.beginPath();
            ctx.ellipse(0, 0, orbR * 2.15, orbR * 0.56, 0, Math.PI, Math.PI * 2);
            ctx.strokeStyle = 'rgba(216, 180, 254, 0.75)';
            ctx.lineWidth = 4.5;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(0, 0, orbR * 1.85, orbR * 0.46, 0, Math.PI, Math.PI * 2);
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.9)';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.restore();

            // Cuerpo principal del orbe violeta
            const bodyGrad = ctx.createRadialGradient(-orbR * 0.3, -orbR * 0.3, orbR * 0.15, 0, 0, orbR);
            bodyGrad.addColorStop(0, '#f5d0fe');
            bodyGrad.addColorStop(0.45, '#a855f7');
            bodyGrad.addColorStop(1, '#581c87');
            ctx.beginPath();
            ctx.arc(0, 0, orbR, 0, Math.PI * 2);
            ctx.fillStyle = bodyGrad;
            ctx.fill();

            // Brillo especular
            ctx.beginPath();
            ctx.arc(-orbR * 0.32, -orbR * 0.35, orbR * 0.28, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.fill();

            // Mitad delantera del anillo de Saturno (cruza por encima del orbe)
            ctx.save();
            ctx.rotate(ringTilt);
            ctx.beginPath();
            ctx.ellipse(0, 0, orbR * 2.15, orbR * 0.56, 0, 0, Math.PI);
            ctx.strokeStyle = 'rgba(233, 213, 255, 0.92)';
            ctx.lineWidth = 4.5;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(0, 0, orbR * 1.85, orbR * 0.46, 0, 0, Math.PI);
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.95)';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.restore();

            // Partículas arcanas orbitando
            const sparkAngle = (t / 340) % (Math.PI * 2);
            for (let s = 0; s < 5; s++) {
              const sa = sparkAngle + (Math.PI * 2 / 5) * s;
              const sr = orbR * 2.1;
              ctx.beginPath();
              ctx.arc(Math.cos(sa) * sr, Math.sin(sa) * sr * 0.6, 2.2, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(240, 171, 252, 0.95)';
              ctx.fill();
            }

            ctx.restore();

          } else if (proj.type === 'orb') {
            // === MAGE ORB: bola mágica violeta con glow ===
            const t = Date.now();
            const pulse = Math.sin(t / 120) * 1.5;
            const orbR = 6 + pulse;

            ctx.save();
            ctx.translate(proj.x, proj.y);

            // Outer glow (sprite pre-horneado)
            const orbGlowSprite = getGlowSprite('purple_orb_glow', 24, [
              [0, 'rgba(180, 60, 255, 0.55)'],
              [0.5, 'rgba(120, 20, 200, 0.25)'],
              [1, 'rgba(80, 0, 160, 0)']
            ]);
            const gR = orbR * 2.8;
            ctx.drawImage(orbGlowSprite, -gR, -gR, gR * 2, gR * 2);

            // Core orb
            ctx.beginPath();
            ctx.arc(0, 0, orbR, 0, Math.PI * 2);
            ctx.fillStyle = '#c050ff';
            ctx.fill();

            // Highlight shine
            ctx.beginPath();
            ctx.arc(-orbR * 0.3, -orbR * 0.35, orbR * 0.28, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.fill();

            // Sparkle particles orbiting
            const numSparks = 4;
            const sparkAngle = (t / 300) % (Math.PI * 2);
            for (let s = 0; s < numSparks; s++) {
              const sa = sparkAngle + (Math.PI * 2 / numSparks) * s;
              const sr = orbR * 1.6;
              const sx = Math.cos(sa) * sr;
              const sy = Math.sin(sa) * sr;
              ctx.beginPath();
              ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(220, 140, 255, 0.9)';
              ctx.fill();
            }

            ctx.restore();

          } else if (proj.type === 'ice_shard') {
            // === ICE SHARD: fragmento de hielo cristalino azul ===
            const angle = Math.atan2(proj.vy, proj.vx);
            const tIce = Date.now();
            const iceGlow = 0.7 + Math.sin(tIce / 90) * 0.3; // pulso suave

            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.rotate(angle);

            // Halo exterior (glow de hielo)
            ctx.beginPath();
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(100, 200, 255, ${iceGlow * 0.25})`;
            ctx.fill();

            // Cuerpo del cristal (rombo alargado)
            ctx.beginPath();
            ctx.moveTo(11, 0);      // punta delantera
            ctx.lineTo(4, -3.5);
            ctx.lineTo(-9, 0);      // cola
            ctx.lineTo(4, 3.5);
            ctx.closePath();
            const shardGrad = ctx.createLinearGradient(-9, 0, 11, 0);
            shardGrad.addColorStop(0, '#bfefff');
            shardGrad.addColorStop(0.4, '#7dd3fc');
            shardGrad.addColorStop(1, '#38bdf8');
            ctx.fillStyle = shardGrad;
            ctx.fill();

            // Borde cristalino
            ctx.strokeStyle = 'rgba(224, 247, 255, 0.9)';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Destello central (línea reflejo)
            ctx.beginPath();
            ctx.moveTo(9, -1);
            ctx.lineTo(1, -2);
            ctx.strokeStyle = 'rgba(255,255,255,0.85)';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            // Partícula de escarcha al frente
            ctx.beginPath();
            ctx.arc(11, 0, 2.2, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(224, 247, 255, ${iceGlow})`;
            ctx.fill();

            ctx.restore();

          } else if (proj.type === 'fire_orb') {
            // === FIRE ORB: bola de fuego cálida con glow naranja/rojo ===
            const tFire = Date.now();
            const firePulse = 0.85 + Math.sin(tFire / 70) * 0.15;
            const fireR = 6 * firePulse;

            ctx.save();
            ctx.translate(proj.x, proj.y);

            // Halo exterior (sprite pre-horneado)
            const fireHaloSprite = getGlowSprite('fire_orb_halo', 24, [
              [0, 'rgba(255, 120, 20, 0.65)'],
              [0.4, 'rgba(220, 60, 0, 0.35)'],
              [1, 'rgba(180, 0, 0, 0)']
            ]);
            const fhR = fireR * 3.5;
            ctx.globalAlpha = firePulse;
            ctx.drawImage(fireHaloSprite, -fhR, -fhR, fhR * 2, fhR * 2);
            ctx.globalAlpha = 1.0;

            // Núcleo
            ctx.beginPath();
            ctx.arc(0, 0, fireR, 0, Math.PI * 2);
            ctx.fillStyle = '#fb923c';
            ctx.fill();

            // Reflejo (brillo interno)
            ctx.beginPath();
            ctx.arc(-fireR * 0.3, -fireR * 0.3, fireR * 0.3, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,200,0.6)';
            ctx.fill();

            // Chispas orbitando
            const numSparks = 5;
            const sparkAngle = (tFire / 200) % (Math.PI * 2);
            for (let s = 0; s < numSparks; s++) {
              const sa = sparkAngle + (Math.PI * 2 / numSparks) * s;
              const sr = fireR * 2.0;
              const sx = Math.cos(sa) * sr;
              const sy = Math.sin(sa) * sr;
              const sparkSize = 1.2 + Math.sin(tFire / 60 + s) * 0.6;
              ctx.beginPath();
              ctx.arc(sx, sy, sparkSize, 0, Math.PI * 2);
              ctx.fillStyle = s % 2 === 0 ? 'rgba(255, 200, 50, 0.95)' : 'rgba(255, 100, 20, 0.8)';
              ctx.fill();
            }

            ctx.restore();

          } else if (proj.type === 'pebble') {
            // === PEBBLE / PIEDRITA (Resortera) ===
            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.beginPath();
            ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = '#78716c';
            ctx.fill();
            ctx.strokeStyle = '#44403c';
            ctx.lineWidth = 1;
            ctx.stroke();
            // Reflejo
            ctx.beginPath();
            ctx.arc(-1, -1, 1.2, 0, Math.PI * 2);
            ctx.fillStyle = '#d6d3d1';
            ctx.fill();
            ctx.restore();

          } else if (proj.type === 'god_arrow') {
            // === NATURE'S APOCALYPSE: flecha esmeralda penetrante con estela energética ===
            const angle = Math.atan2(proj.vy, proj.vx);
            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.rotate(angle);

            // Halo / estela exterior
            const tailGrad = ctx.createLinearGradient(-22, 0, 10, 0);
            tailGrad.addColorStop(0, 'rgba(34, 197, 94, 0)');
            tailGrad.addColorStop(0.6, 'rgba(74, 222, 128, 0.75)');
            tailGrad.addColorStop(1, 'rgba(220, 252, 231, 0.95)');
            ctx.strokeStyle = tailGrad;
            ctx.lineWidth = 5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-22, 0);
            ctx.lineTo(6, 0);
            ctx.stroke();

            // Núcleo blanco brillante
            ctx.strokeStyle = '#ecfdf5';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-10, 0);
            ctx.lineTo(8, 0);
            ctx.stroke();

            // Punta energética
            ctx.fillStyle = '#86efac';
            ctx.strokeStyle = '#15803d';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(13, 0);
            ctx.lineTo(3, -4);
            ctx.lineTo(5.5, 0);
            ctx.lineTo(3, 4);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();

          } else {
            // === ARCHER ARROW: flecha compacta y rápida ===
            const isEnemyArrow = proj.type === 'mob_arrow';
            const angle = Math.atan2(proj.vy, proj.vx);
            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.rotate(angle);

            // Shaft
            ctx.strokeStyle = isEnemyArrow ? '#7f1d1d' : '#a0720a';
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(3, 0);
            ctx.stroke();

            // Arrowhead
            ctx.fillStyle = isEnemyArrow ? '#ef4444' : '#d4a017';
            ctx.strokeStyle = isEnemyArrow ? '#450a0a' : '#7a4e00';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(9, 0);       // punta
            ctx.lineTo(3, -3);      // ala izquierda
            ctx.lineTo(4, 0);       // muesca central
            ctx.lineTo(3, 3);       // ala derecha
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Fletching
            ctx.strokeStyle = 'rgba(220, 235, 255, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(-11, -3.5);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(-11, 3.5);
            ctx.stroke();

            ctx.restore();
          }
        }
      }

      // ─────────── EFECTOS VISUALES GOD TIER (IMPACTO CINEMATOGRÁFICO) ───────────
      const nowGod = Date.now();
      for (let gi = godVfxRef.current.length - 1; gi >= 0; gi--) {
        const gfx = godVfxRef.current[gi];
        const age = nowGod - gfx.createdAt;
        const maxAge = gfx.duration || (gfx.type === 'infernal_apocalypse_start' ? 340 : 1200);
        if (age > maxAge) {
          godVfxRef.current.splice(gi, 1);
          continue;
        }
        const prog = age / maxAge;
        const alpha = 1 - prog;

        if (gfx.type === 'natures_apocalypse') {
          // Seguir al jugador dueño si sigue visible, o quedar en última posición
          const ownerP = gfx.ownerId ? (renderPlayers[gfx.ownerId] || serverWorld.players[gfx.ownerId]) : null;
          const cx = ownerP ? ownerP.x + 12 : gfx.x;
          const cy = ownerP ? ownerP.y + 12 : gfx.y;
          const wavePulse = (age % 500) / 500;
          const fadeOut = age > maxAge - 400 ? Math.max(0, (maxAge - age) / 400) : 1;

          ctx.save();
          ctx.translate(cx, cy);
          // Aura rúnica giratoria bajo el arquero durante las 8 oleadas
          ctx.rotate(age / 380);
          ctx.strokeStyle = `rgba(74, 222, 128, ${fadeOut * 0.75})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, 34, 0, Math.PI * 2);
          ctx.stroke();
          for (let ri = 0; ri < 8; ri++) {
            const ra = (Math.PI * 2 / 8) * ri;
            ctx.beginPath();
            ctx.moveTo(Math.cos(ra) * 26, Math.sin(ra) * 26);
            ctx.lineTo(Math.cos(ra) * 44, Math.sin(ra) * 44);
            ctx.stroke();
          }
          // Onda expansiva cada 500ms sincronizada con cada oleada de 24 flechas
          ctx.rotate(-age / 380);
          const shockR = 24 + gfx.radius * 0.45 * wavePulse;
          ctx.strokeStyle = `rgba(134, 239, 172, ${(1 - wavePulse) * fadeOut * 0.65})`;
          ctx.lineWidth = 3 * (1 - wavePulse) + 1;
          ctx.beginPath();
          ctx.arc(0, 0, shockR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

        } else if (gfx.type === 'absolute_annihilation') {
          const cx = gfx.x;
          const cy = gfx.y;
          ctx.save();
          ctx.translate(cx, cy);
          const curR = gfx.radius * (0.15 + 0.85 * Math.min(1, prog * 2.2));
          // Supernova arcana con múltiples anillos y rayos radiales
          const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, curR);
          grad.addColorStop(0, `rgba(250, 232, 255, ${alpha * 0.65})`);
          grad.addColorStop(0.35, `rgba(192, 132, 252, ${alpha * 0.48})`);
          grad.addColorStop(0.75, `rgba(147, 51, 234, ${alpha * 0.3})`);
          grad.addColorStop(1, 'rgba(59, 7, 100, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, curR, 0, Math.PI * 2);
          ctx.fill();

          // Doble onda de choque
          ctx.strokeStyle = `rgba(240, 171, 252, ${alpha * 0.9})`;
          ctx.lineWidth = 4 * alpha + 1;
          ctx.beginPath();
          ctx.arc(0, 0, curR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = `rgba(216, 180, 254, ${alpha * 0.5})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, curR * 0.65, 0, Math.PI * 2);
          ctx.stroke();

          // Rayos arcanos radiales
          for (let ar = 0; ar < 12; ar++) {
            const ang = (Math.PI * 2 / 12) * ar + prog * 0.8;
            ctx.strokeStyle = `rgba(232, 121, 249, ${alpha * 0.65})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(Math.cos(ang) * 18, Math.sin(ang) * 18);
            ctx.lineTo(Math.cos(ang) * curR * 0.92, Math.sin(ang) * curR * 0.92);
            ctx.stroke();
          }
          ctx.restore();

          // Vórtices de ejecución en cada enemigo aniquilado
          if (Array.isArray(gfx.executedTargets)) {
            for (const et of gfx.executedTargets) {
              ctx.save();
              ctx.translate(et.x, et.y);
              ctx.rotate(prog * 3.5);
              const r = (et.isElite ? 34 : 22) * (0.4 + prog * 0.9);
              ctx.fillStyle = `rgba(217, 70, 239, ${alpha * 0.35})`;
              ctx.beginPath();
              ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = `rgba(250, 232, 255, ${alpha})`;
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.arc(0, 0, r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(-r * 1.25, 0); ctx.lineTo(r * 1.25, 0);
              ctx.moveTo(0, -r * 1.25); ctx.lineTo(0, r * 1.25);
              ctx.stroke();
              ctx.restore();
            }
          }

        } else if (gfx.type === 'divine_cataclysm') {
          ctx.save();
          // Flash eléctrico sutil en todo el radio de la tormenta
          const cx = gfx.x;
          const cy = gfx.y;
          if (prog < 0.35) {
            const flashA = (1 - prog / 0.35) * 0.22;
            ctx.fillStyle = `rgba(254, 240, 138, ${flashA})`;
            ctx.beginPath();
            ctx.arc(cx, cy, gfx.radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha * 0.55})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, gfx.radius * Math.min(1, 0.3 + prog * 1.5), 0, Math.PI * 2);
          ctx.stroke();

          ctx.globalAlpha = Math.max(0, alpha);
          if (Array.isArray(gfx.strikes)) {
            for (const s of gfx.strikes) {
              const sx = s.x;
              const sy = s.y;
              // Rayo exterior dorado + núcleo blanco
              const x1 = sx + (Math.random() - 0.5) * 22;
              const y1 = sy - 200;
              const x2 = sx + (Math.random() - 0.5) * 26;
              const y2 = sy - 110;
              const x3 = sx + (Math.random() - 0.5) * 16;
              const y3 = sy - 45;
              ctx.strokeStyle = '#eab308';
              ctx.lineWidth = 7;
              ctx.beginPath();
              ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(sx, sy);
              ctx.stroke();
              ctx.strokeStyle = '#fef9c3';
              ctx.lineWidth = 2.5;
              ctx.stroke();
              // Onda de impacto en el suelo
              ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.ellipse(sx, sy, 22 * (0.4 + prog), 11 * (0.4 + prog), 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
          if (Array.isArray(gfx.arcs)) {
            for (const a of gfx.arcs) {
              const fx = a.fromX;
              const fy = a.fromY;
              const tx = a.toX;
              const ty = a.toY;
              const mx1 = fx + (tx - fx) * 0.33 + (Math.random() - 0.5) * 22;
              const my1 = fy + (ty - fy) * 0.33 + (Math.random() - 0.5) * 22;
              const mx2 = fx + (tx - fx) * 0.66 + (Math.random() - 0.5) * 22;
              const my2 = fy + (ty - fy) * 0.66 + (Math.random() - 0.5) * 22;
              ctx.strokeStyle = '#facc15';
              ctx.lineWidth = 5;
              ctx.beginPath();
              ctx.moveTo(fx, fy); ctx.lineTo(mx1, my1); ctx.lineTo(mx2, my2); ctx.lineTo(tx, ty);
              ctx.stroke();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.8;
              ctx.stroke();
            }
          }
          ctx.restore();

        } else if (gfx.type === 'absolute_zero' || gfx.type === 'absolute_zero_wave') {
          ctx.save();
          ctx.translate(gfx.x, gfx.y);
          const curR = gfx.type === 'absolute_zero' ? gfx.radius * Math.min(1, prog * 2.1) : gfx.radius;
          const iceGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, curR);
          iceGrad.addColorStop(0, `rgba(186, 230, 253, ${alpha * 0.32})`);
          iceGrad.addColorStop(0.7, `rgba(56, 189, 248, ${alpha * 0.22})`);
          iceGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
          ctx.fillStyle = iceGrad;
          ctx.beginPath();
          ctx.arc(0, 0, curR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(186, 230, 253, ${alpha * 0.85})`;
          ctx.lineWidth = 3;
          ctx.stroke();

          // Estrella/copo cristalino giratorio en el área
          ctx.save();
          ctx.rotate((gfx.waveIndex || 0) * 0.4 + prog * 0.6);
          ctx.strokeStyle = `rgba(224, 242, 254, ${alpha * 0.45})`;
          ctx.lineWidth = 2;
          for (let ci = 0; ci < 6; ci++) {
            const ca = (Math.PI / 3) * ci;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(ca) * curR * 0.9, Math.sin(ca) * curR * 0.9);
            ctx.stroke();
          }
          ctx.restore();

          // Estacas y cristales de hielo cayendo desde el cielo
          for (let fi = 0; fi < 22; fi++) {
            const ang = (fi * 2.39996) + (gfx.waveIndex || 0) * 1.1;
            const dist = ((fi + 1) / 23) * gfx.radius * 0.92;
            const fx = Math.cos(ang) * dist;
            const fy = Math.sin(ang) * dist - (1 - prog) * 65;
            ctx.fillStyle = `rgba(224, 242, 254, ${alpha})`;
            ctx.strokeStyle = `rgba(56, 189, 248, ${alpha})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(fx, fy - 11);
            ctx.lineTo(fx + 5, fy);
            ctx.lineTo(fx, fy + 11);
            ctx.lineTo(fx - 5, fy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();

        } else if (gfx.type === 'infernal_apocalypse_start' && Array.isArray(gfx.meteors)) {
          ctx.save();
          for (const m of gfx.meteors) {
            const tx = m.x;
            const ty = m.y;
            const dropY = ty - (1 - prog) * 220;
            const dropX = tx + (1 - prog) * 65;
            // Sombra y marca de impacto en el suelo (sin gradientes por frame)
            ctx.fillStyle = `rgba(0, 0, 0, ${0.25 + prog * 0.35})`;
            ctx.beginPath();
            ctx.ellipse(tx, ty, 22 * prog + 8, 11 * prog + 4, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = `rgba(239, 68, 68, ${0.45 + prog * 0.5})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(tx, ty, 38 * (1 - prog * 0.45), 24 * (1 - prog * 0.45), 0, 0, Math.PI * 2);
            ctx.stroke();

            // Estela de fuego del meteorito (2 trazos rápidos, high FPS)
            ctx.lineCap = 'round';
            ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
            ctx.lineWidth = 18;
            ctx.beginPath();
            ctx.moveTo(dropX, dropY);
            ctx.lineTo(dropX + 26, dropY - 72);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(dropX, dropY);
            ctx.lineTo(dropX + 16, dropY - 44);
            ctx.stroke();

            // Roca/núcleo del meteorito
            ctx.fillStyle = '#ea580c';
            ctx.beginPath();
            ctx.arc(dropX, dropY, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(dropX - 2, dropY + 2, 6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

        } else if (gfx.type === 'infernal_apocalypse_impact' && Array.isArray(gfx.zones)) {
          // Sprites pre-horneados estilo Diablo 2 (cero createRadialGradient por frame = High FPS)
          const scorchSprite = getGlowSprite('d2_fire_scorch', 32, [
            [0, 'rgba(15, 6, 4, 0.72)'],
            [0.55, 'rgba(45, 14, 6, 0.48)'],
            [1, 'rgba(20, 5, 2, 0)']
          ]);
          const emberSprite = getGlowSprite('d2_fire_ember', 32, [
            [0, 'rgba(251, 146, 60, 0.65)'],
            [0.45, 'rgba(220, 38, 38, 0.42)'],
            [0.8, 'rgba(127, 29, 29, 0.16)'],
            [1, 'rgba(80, 10, 10, 0)']
          ]);

          const fadeAlpha = age > maxAge - 500 ? Math.max(0, (maxAge - age) / 500) : 1;
          const shockProg = Math.min(1, age / 300);
          const flickerT = nowGod * 0.012;

          ctx.save();
          // 1) Capa de suelo quemado + brasas irregulares por lóbulos (coincide con hitbox real)
          for (let zi = 0; zi < gfx.zones.length; zi++) {
            const z = gfx.zones[zi];
            if (age < 300) {
              ctx.globalAlpha = (1 - shockProg) * 0.85;
              ctx.strokeStyle = '#fde047';
              ctx.lineWidth = 3.5 * (1 - shockProg) + 1;
              ctx.beginPath();
              ctx.ellipse(z.x, z.y, z.radius * (0.3 + shockProg * 0.9), z.radius * 0.7 * (0.3 + shockProg * 0.9), 0, 0, Math.PI * 2);
              ctx.stroke();
            }

            const lobes = z.lobes || [{ dx: 0, dy: 0, r: z.radius }];
            ctx.globalAlpha = fadeAlpha;
            for (let li = 0; li < lobes.length; li++) {
              const l = lobes[li];
              const lx = z.x + l.dx;
              const ly = z.y + l.dy;
              const rx = l.r * 1.15;
              const ry = l.r * 0.82;
              ctx.drawImage(scorchSprite, lx - rx, ly - ry, rx * 2, ry * 2);
              ctx.drawImage(emberSprite, lx - rx * 0.9, ly - ry * 0.9, rx * 1.8, ry * 1.8);
            }
          }

          // 2) Capa de lenguas de fuego estilo Meteoro de Diablo 2 sobre cada lóbulo
          for (let zi = 0; zi < gfx.zones.length; zi++) {
            const z = gfx.zones[zi];
            const lobes = z.lobes || [{ dx: 0, dy: 0, r: z.radius }];
            for (let li = 0; li < lobes.length; li++) {
              const l = lobes[li];
              const lx = z.x + l.dx;
              const ly = z.y + l.dy;
              // 3 lenguas de fuego por lóbulo (oscilación orgánica rápida)
              for (let fi = 0; fi < 3; fi++) {
                const seed = zi * 17 + li * 7 + fi * 3;
                const phase = flickerT + seed;
                const ox = Math.sin(seed * 1.9) * (l.r * 0.45);
                const oy = Math.cos(seed * 2.3) * (l.r * 0.28);
                const sway = Math.sin(phase) * 4.5;
                const h = 15 + Math.sin(phase * 1.4 + 1) * 6 + (fi === 0 ? 5 : 0);
                const w = 6 + (fi === 0 ? 2 : 0);
                const bx = lx + ox;
                const by = ly + oy;

                // Llama exterior naranja-roja
                ctx.globalAlpha = fadeAlpha * 0.82;
                ctx.fillStyle = fi % 2 === 0 ? '#f97316' : '#ef4444';
                ctx.beginPath();
                ctx.moveTo(bx - w, by);
                ctx.quadraticCurveTo(bx - w * 0.5, by - h * 0.55, bx + sway, by - h);
                ctx.quadraticCurveTo(bx + w * 0.5, by - h * 0.55, bx + w, by);
                ctx.closePath();
                ctx.fill();

                // Núcleo amarillo incandescente
                ctx.globalAlpha = fadeAlpha * 0.9;
                ctx.fillStyle = '#fde047';
                ctx.beginPath();
                ctx.moveTo(bx - w * 0.45, by);
                ctx.lineTo(bx + sway * 0.7, by - h * 0.62);
                ctx.lineTo(bx + w * 0.45, by);
                ctx.closePath();
                ctx.fill();
              }
            }
          }
          ctx.restore();
        }
      }

      // ─────────── EFECTOS DE CORTE DE ESPADA ───────────
      // Dibujados en espacio de mundo (dentro del translate de cámara) justo antes de restaurar
      const now2D = Date.now();
      for (let si = slashEffects.length - 1; si >= 0; si--) {
        const fx = slashEffects[si];
        const age = now2D - fx.time;
        const dur = 280;
        if (age > dur) { slashEffects.splice(si, 1); continue; }
        const t = age / dur;           // 0→1
        const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
        const scale = 0.75 + t * 0.7;  // crece dinámicamente con el golpe
        ctx.save();
        ctx.translate(fx.x - cameraX, fx.y - cameraY);
        ctx.rotate(fx.angle - Math.PI * 0.15);
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        
        // 1. Resplandor exterior (glow cian / azul mágico)
        ctx.strokeStyle = `rgba(56, 189, 248, ${alpha * 0.8})`;
        ctx.lineWidth = 5.5 - t * 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 16 * scale, -0.7, 0.7);
        ctx.stroke();

        // 2. Filo central nítido (blanco puro brillante)
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.95})`;
        ctx.lineWidth = 2.5 - t * 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 16 * scale, -0.6, 0.6);
        ctx.stroke();

        // 3. Destello de impacto central
        if (t < 0.35) {
          const flashAlpha = (0.35 - t) / 0.35;
          const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 15 * scale);
          glow.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha * 0.95})`);
          glow.addColorStop(0.4, `rgba(56, 189, 248, ${flashAlpha * 0.6})`);
          glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(0, 0, 15 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.restore(); // Restaurar translate de cámara

      // ─────────── MAPA (ZOOM Y COMPLETO) ───────────
      if (minimapDataRef.current && minimapCanvasRef.current) {
        const isMobile = window.innerWidth <= 600;
        const MMAP_ROWS   = minimapDataRef.current.rows;
        const MMAP_COLS   = minimapDataRef.current.cols;
        const WORLD_W     = minimapDataRef.current.worldWidth || (MMAP_COLS * 40);
        const WORLD_H     = minimapDataRef.current.worldHeight || (MMAP_ROWS * 40);
        
        let pWorldX = 0, pWorldY = 0;
        if (serverWorld.players[myId]) {
          pWorldX = serverWorld.players[myId].x;
          pWorldY = serverWorld.players[myId].y;
        }

        const fullMapCanvas = document.getElementById('fullmap-canvas');

        if (fullMapCanvas) {
          // MAPA COMPLETO CENTRADO (Renderizado en el DOM Modal)
          // Configuramos la resolución real del canvas del modal si no está seteada
          const dpr = window.devicePixelRatio || 1;
          const rect = fullMapCanvas.getBoundingClientRect();
          if (fullMapCanvas.width !== rect.width * dpr || fullMapCanvas.height !== rect.height * dpr) {
            fullMapCanvas.width = rect.width * dpr;
            fullMapCanvas.height = rect.height * dpr;
          }
          const fCtx = fullMapCanvas.getContext('2d');
          fCtx.clearRect(0, 0, fullMapCanvas.width, fullMapCanvas.height);
          
          // Ajustamos tamaño para que mantenga proporción cuadrada
          const mapSize = Math.min(fullMapCanvas.width, fullMapCanvas.height);
          const mapX = (fullMapCanvas.width - mapSize) / 2;
          const mapY = (fullMapCanvas.height - mapSize) / 2;
          
          // Dibujar el canvas original completo
          fCtx.drawImage(minimapCanvasRef.current, mapX, mapY, mapSize, mapSize);
          
          // --- DIBUJAR ENTIDADES EN EL MODAL ---
          const drawDotFull = (worldX, worldY, color, size, shape = 'square') => {
            const cx2 = mapX + (worldX / WORLD_W) * mapSize;
            const cy2 = mapY + (worldY / WORLD_H) * mapSize;
            
            fCtx.fillStyle = color;
            if (shape === 'circle') {
              fCtx.beginPath();
              fCtx.arc(cx2, cy2, size * dpr, 0, Math.PI * 2);
              fCtx.fill();
              if (color === '#ffffff') {
                fCtx.strokeStyle = '#60a5fa';
                fCtx.lineWidth = 1.5 * dpr;
                fCtx.stroke();
              }
            } else {
              fCtx.fillRect(cx2 - (size*dpr)/2, cy2 - (size*dpr)/2, size*dpr, size*dpr);
            }
          };

          if (clientStaticEntities.chests) {
            for (const cid in clientStaticEntities.chests) {
              const ch = clientStaticEntities.chests[cid];
              drawDotFull(ch.x, ch.y, '#ffd700', 3, 'square');
            }
          }
          for (const mob of serverWorld.mobs || []) {
            if (!mob.alive) continue;
            const color = mob.type === 'ghost' ? '#c084fc' : mob.type === 'golem' ? '#ef4444' : mob.type === 'skeleton_archer' ? '#f59e0b' : mob.type === 'skeleton_mage' ? '#9333ea' : mob.type === 'skeleton' ? '#d4b896' : '#22c55e';
            drawDotFull(mob.x, mob.y, color, 2, 'square');
          }
          for (const pid in serverWorld.players) {
            const p = serverWorld.players[pid];
            if (!p) continue;
            const isMe = pid === myId;
            const pColor = isMe ? '#ffffff' : (p.color || '#ff8844');
            drawDotFull(p.x, p.y, pColor, 4, 'circle');
          }
          
        } else {
          // MINIMAPA ZOOMEADO (En el canvas principal)
          const mapSize = isMobile ? 120 : 200;
          const MMAP_MARGIN = 10;
          const mapX = canvas.width - mapSize - MMAP_MARGIN;
          const mapY = canvas.height - mapSize - MMAP_MARGIN;
          
          ctx.fillStyle   = 'rgba(0,0,0,0.7)';
          ctx.strokeStyle = 'rgba(255,255,255,0.3)';
          ctx.lineWidth   = 1.5;
          ctx.beginPath();
          ctx.roundRect(mapX - 2, mapY - 2, mapSize + 4, mapSize + 4, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#0d2c4c';
          ctx.fillRect(mapX, mapY, mapSize, mapSize);

          const zoomTiles = isMobile ? 50 : 80;
          const pCol = pWorldX / 40;
          const pRow = pWorldY / 40;
          const srcX = pCol - (zoomTiles / 2);
          const srcY = pRow - (zoomTiles / 2);
          
          ctx.drawImage(
            minimapCanvasRef.current, 
            srcX, srcY, zoomTiles, zoomTiles, 
            mapX, mapY, mapSize, mapSize
          );
          
          ctx.fillStyle = 'rgba(255,255,255,0.7)';
          ctx.font = 'bold 9px Arial';
          ctx.textAlign = 'left';
          ctx.fillText('MAPA (M)', mapX + 3, mapY - 3);

          // --- DIBUJAR ENTIDADES EN EL MINIMAPA ---
          const drawDotZoom = (worldX, worldY, color, size, shape = 'square') => {
            const pxOffset = (worldX - pWorldX) / 40;
            const pyOffset = (worldY - pWorldY) / 40;
            
            if (Math.abs(pxOffset) > zoomTiles/2 || Math.abs(pyOffset) > zoomTiles/2) return;
            
            const scale = mapSize / zoomTiles;
            const cx2 = mapX + (mapSize / 2) + (pxOffset * scale);
            const cy2 = mapY + (mapSize / 2) + (pyOffset * scale);
            
            ctx.fillStyle = color;
            if (shape === 'circle') {
              ctx.beginPath();
              ctx.arc(cx2, cy2, size, 0, Math.PI * 2);
              ctx.fill();
              if (color === '#ffffff') {
                ctx.strokeStyle = '#60a5fa';
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
            } else {
              ctx.fillRect(cx2 - size/2, cy2 - size/2, size, size);
            }
          };

          if (clientStaticEntities.chests) {
            for (const cid in clientStaticEntities.chests) {
              const ch = clientStaticEntities.chests[cid];
              drawDotZoom(ch.x, ch.y, '#ffd700', 4, 'square');
            }
          }
          for (const mob of serverWorld.mobs || []) {
            if (!mob.alive) continue;
            const color = mob.type === 'ghost' ? '#c084fc' : mob.type === 'golem' ? '#ef4444' : mob.type === 'skeleton_archer' ? '#f59e0b' : mob.type === 'skeleton_mage' ? '#9333ea' : mob.type === 'skeleton' ? '#d4b896' : '#22c55e';
            drawDotZoom(mob.x, mob.y, color, 3, 'square');
          }
          for (const pid in serverWorld.players) {
            const p = serverWorld.players[pid];
            if (!p) continue;
            const isMe = pid === myId;
            const pColor = isMe ? '#ffffff' : (p.color || '#ff8844');
            drawDotZoom(p.x, p.y, pColor, isMe ? 5 : 4, 'circle');
          }
        }
      }
      // ────────────────────────────────

      // Floating Texts
      const tPart = performance.now();
      for (let i = floatingTextsRef.current.length - 1; i >= 0; i--) {
        const ft = floatingTextsRef.current[i];
        ft.life -= 0.015;
        ft.y -= 0.5;
        
        if (ft.life <= 0) {
          floatingTextsRef.current.splice(i, 1);
          continue;
        }
        
        // ft.x and ft.y are in world coords; canvas is already translated
        ctx.fillStyle = ft.color || '#ffffff';
        ctx.globalAlpha = Math.max(0, ft.life);
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.globalAlpha = 1.0;
      profileBlock('renderParticles', tPart);

      // Death overlay
      if (Date.now() < deadUntil) {
        const remaining = ((deadUntil - Date.now()) / 1000).toFixed(1);
        ctx.fillStyle = 'rgba(0,0,0,0.82)';
        ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        ctx.fillStyle = '#ff3333';
        ctx.font = 'bold 52px Arial';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#ff0000';
        ctx.shadowBlur = 24;
        ctx.fillText('💀 ¡HAS MUERTO! 💀', canvasRef.current.width / 2, canvasRef.current.height / 2 - 25);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.font = '26px Arial';
        ctx.fillText('Reapareciendo en ' + remaining + 's...', canvasRef.current.width / 2, canvasRef.current.height / 2 + 35);
      }

      // Garbage Collection de Chunks (cada 60 frames, ~1s)
      if (frameCount % 60 === 0 && myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        const pcx = Math.floor(p.x / 1000);
        const pcy = Math.floor(p.y / 1000);
        for (const key of loadedChunkKeys) {
          const [strCx, strCy] = key.split('_');
          const cx = parseInt(strCx);
          const cy = parseInt(strCy);
          if (Math.abs(cx - pcx) > 3 || Math.abs(cy - pcy) > 3) {
            loadedChunkKeys.delete(key);
            chunkCanvasCache.delete(key);
          }
        }

        // Garbage Collection de staticEntities para evitar fugas de memoria y lag
        for (const category of ['trees', 'obstacles', 'chests']) {
          if (clientStaticEntities[category]) {
            for (const id in clientStaticEntities[category]) {
              const e = clientStaticEntities[category][id];
              const dx = e.x - p.x;
              const dy = e.y - p.y;
              // Borramos si está a más de 4000px (~4 chunks)
              if (dx * dx + dy * dy > 4000 * 4000) {
                removeStaticChunkItem(category, id, e);
                delete clientStaticEntities[category][id];
              }
            }
          }
        }
      }

      profileBlock('renderFrame', frameStart);

      // HUD de objetos y render time (actualiza cada ~10 frames para no sobrecargar DOM)
      if (frameCount % 10 === 0) {
        const renderTime = performance.now() - frameStart;
        const hudEl = document.getElementById('debug-hud-objects');
        if (hudEl) {
          const numPlayers = Object.keys(serverWorld.players || {}).length;
          const numMobs    = (serverWorld.mobs || []).filter(m => m.alive).length;
          const numDrops   = Object.keys(serverWorld.droppedItems || {}).length;
          const numChunks  = chunkCanvasCache.size;
          hudEl.innerText =
            `Render: ${renderTime.toFixed(1)}ms | Obj: P${numPlayers} M${numMobs} D${numDrops} C${numChunks}`;
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };
    render();

    // Telemetry Emit Interval
    const telemetryInterval = setInterval(() => {
      const stats = {};
      let hasData = false;
      for (const k in clientProfiler) {
        if (clientProfiler[k].count > 0) {
          hasData = true;
          stats[k] = {
             avg: (clientProfiler[k].sum / clientProfiler[k].count).toFixed(2) + 'ms',
             max: clientProfiler[k].max.toFixed(2) + 'ms'
          };
          // Reset
          clientProfiler[k].sum = 0;
          clientProfiler[k].count = 0;
          clientProfiler[k].max = 0;
        }
      }
      if (hasData && socket) {
        socket.emit('clientMetrics', stats);
      }
    }, 5000);

    return () => {
      // CRÍTICO: remover todos los listeners ANTES de desconectar.
      // socket.disconnect() NO limpia listeners en Socket.IO.
      // Sin esto, cada re-ejecución del useEffect acumula handlers duplicados
      // (pong, world, etc.), lo que causa el falso "300-500ms" en el indicador MS.
      socket.removeAllListeners();
      socket.disconnect();
      clearInterval(pingInterval);
      clearInterval(listInterval);
      clearInterval(telemetryInterval);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', resizeCanvas);
      if (canvas) {
        canvas.removeEventListener('pointerdown', handlePointer);
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerup', handlePointerUp);
        canvas.removeEventListener('pointerleave', handlePointerUp);
      }
      recruitRenderers.forEach(r => r.destroy());
      recruitRenderers.clear();
      skeletonMobRenderer.destroy();
      golemMobRenderer.destroy();
      ghostMobRenderer.destroy();
      slimeMobRenderer.destroy();
      archerMobRenderer.destroy();
      mageMobRenderer.destroy();
      cancelAnimationFrame(animationFrameId);
    };
  }, [gamePhase, selectedChar, authSession]);

  // ─── LOADING BOOTSTRAP ANTICIPADO ───────────────────────────────────────────
  // Mientras el jugador mira la pantalla de selección de personaje, pre-calentamos
  // silenciosamente la conexión socket y todos los sprites del juego.
  // Esto elimina el "cold start" de ~100-400ms que ocurría al presionar JUGAR.
  useEffect(() => {
    if (gamePhase !== 'characters') return;

    // 0. Pre-cargar modelos 3D Recruit, Base1, Skeletons y Golem
    loadRecruitModel().catch(() => {});
    loadPlayerModel('base1').catch(() => {});
    loadSkeletonModel(false).catch(() => {});
    loadSkeletonModel(true).catch(() => {});
    loadGolemModel().catch(() => {});
    loadGhostModel().catch(() => {});
    loadSlimeModel().catch(() => {});
    loadArcherModel().catch(() => {});
    loadMageModel().catch(() => {});
    loadOakModel().catch(() => {});
    loadCactusModel().catch(() => {});
    loadStumpModel().catch(() => {});
    loadGoldVeinModel().catch(() => {});
    loadIronVeinModel().catch(() => {});

    // 1. Pre-cargar todos los sprites del mundo
    const SPRITE_NAMES = [
      'slime', 'ghost', 'golem', 'skeleton', 'ch002', 'chest', 'puddle_green',
      'grass1', 'grass2', 'grass3', 'grass4', 'grass5', 'grass6', 'grass7', 'grass8', 'grass9',
      'sand', 'piso1', 'pisogold', 'pisohierro',
      'tree1', 'tree2', 'vetaoro', 'vetahierro', 'stone4',
      'btree1', 'cactus1', 'wall1', 'wall2', 'wall3',
      'column1', 'column2', 'column3'
    ];
    const imgs = {};
    let loadedCount = 0;
    setAssetsLoaded(false);
    
    SPRITE_NAMES.forEach(name => {
      const img = new Image();
      const onImageReady = () => {
        loadedCount++;
        if (loadedCount === SPRITE_NAMES.length) {
          setAssetsLoaded(true);
          console.log('[Bootstrap] Todos los sprites cargados ✓');
        }
      };
      img.onload = onImageReady;
      img.onerror = onImageReady; // Si falla, lo contamos igual para no bloquear
      img.src = `/sprites/${name}.png`;
      imgs[name] = img;
    });
    preloadedAssetsRef.current = imgs;
    console.log('[Bootstrap] Sprites pre-cargando en segundo plano...');

    // 2. Warmup del emoji sprite cache (los emojis más frecuentes del juego)
    ['🪙','💎','🌿','🧱','⚔️','🛡️','🔥','❤️','🍄','🪨'].forEach(e => getEmojiSprite(e));
    console.log('[Bootstrap] Emoji cache pre-calentado ✓');

    // 3. Pre-conexión socket (sin join) para eliminar el handshake TCP/WebSocket
    // El join real con characterId ocurre solo al presionar JUGAR.
    const socketUrl = window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/';
    const preSocket = io(socketUrl, {
      auth: { token: authSession?.token } // Solo token, sin characterId todavía
    });
    preSocket.on('connect', () => console.log('[Bootstrap] Socket pre-conectado ✓'));
    preloadedSocketRef.current = preSocket;

    return () => {
      // Limpieza: si el usuario hace logout sin jugar, desconectar el socket
      if (preloadedSocketRef.current && preloadedSocketRef.current !== socketRef.current) {
        preloadedSocketRef.current.disconnect();
        preloadedSocketRef.current = null;
        console.log('[Bootstrap] Socket pre-conectado limpiado.');
      }
    };
  }, [gamePhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── WORLD BOOTSTRAP (Fase 2) ───────────────────────────────────────────
  // Cuando el jugador selecciona un personaje, pedimos al servidor su punto de spawn
  // y generamos los chunks iniciales en silencio ANTES de entrar al mundo.
  useEffect(() => {
    if (gamePhase !== 'characters' || !selectedChar || !preloadedSocketRef.current) return;
    const preSocket = preloadedSocketRef.current;
    
    setBootstrapState('PREPARING_WORLD');
    
    // Limpiar cachés por si cambió de personaje
    chunkRenderQueueRef.current.length = 0;
    loadedChunkKeysRef.current.clear();
    chunkCanvasCacheRef.current.clear();
    clientStaticEntitiesRef.current = { trees: {}, obstacles: {}, chests: {} };
    staticChunkIndexRef.current.clear();
    
    const handleWorldPrepared = (data) => {
      // 1. Guardar minimapa y prepararlo
      minimapDataRef.current = data.minimapData;
      const { rows, cols } = data.minimapData;
      minimapCanvasRef.current = document.createElement('canvas');
      minimapCanvasRef.current.width = cols;
      minimapCanvasRef.current.height = rows;
      const mCtx = minimapCanvasRef.current.getContext('2d');
      const TILE_COLORS_MM = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c' };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          mCtx.fillStyle = TILE_COLORS_MM[data.minimapData.data[r][c]] || '#0d2c4c';
          mCtx.fillRect(c, r, 1, 1);
        }
      }

      // 2. Pedir chunks iniciales al rededor del spawn
      const pcx = Math.floor(data.spawn.x / 1000);
      const pcy = Math.floor(data.spawn.y / 1000);
      const needed = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (pcx + dx < 0 || pcy + dy < 0) continue;
          needed.push({ cx: pcx + dx, cy: pcy + dy });
        }
      }
      if (needed.length > 0) preSocket.emit('requestChunks', needed);
      else setBootstrapState('READY');
    };
    
    const handleChunkData = (chunks) => {
      for (const chunk of chunks) {
        chunkRenderQueueRef.current.push(chunk);
        if (chunk.trees) { Object.assign(clientStaticEntitiesRef.current.trees, chunk.trees); indexStaticChunkMap('trees', chunk.trees); }
        if (chunk.obstacles) { Object.assign(clientStaticEntitiesRef.current.obstacles, chunk.obstacles); indexStaticChunkMap('obstacles', chunk.obstacles); }
        if (chunk.chests) { Object.assign(clientStaticEntitiesRef.current.chests, chunk.chests); indexStaticChunkMap('chests', chunk.chests); }
      }
    };
    
    preSocket.on('worldPrepared', handleWorldPrepared);
    preSocket.on('chunkData', handleChunkData);
    preSocket.emit('prepareWorld', { token: authSession?.token, characterId: selectedChar.id });
    
    // 3. Mini-bucle Time Budget para rasterizar chunks de forma silenciosa
    let rafId;
    const processChunks = () => {
      const queue = chunkRenderQueueRef.current;
      if (queue.length > 0) {
        const budgetStart = performance.now();
        while (queue.length > 0) {
          if (performance.now() - budgetStart >= 2) break; // 2ms budget
          const chunk = queue.shift();
          const key = `${chunk.cx}_${chunk.cy}`;
          let chunkCanvas = chunkCanvasCacheRef.current.get(key);
          if (!chunkCanvas) {
            chunkCanvas = document.createElement('canvas');
            chunkCanvas.width = 1000;
            chunkCanvas.height = 1000;
            chunkCanvasCacheRef.current.set(key, chunkCanvas);
          }
          const chunkCtx = chunkCanvas.getContext('2d');
          chunkCtx.fillStyle = '#0d2c4c'; 
          chunkCtx.fillRect(0, 0, 1000, 1000);
          const TILE_COLORS = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c' };
          for (let r = 0; r < chunk.tiles.length; r++) {
            for (let c = 0; c < chunk.tiles[r].length; c++) {
              if (chunk.tiles[r][c] === 0) continue;
              chunkCtx.fillStyle = TILE_COLORS[chunk.tiles[r][c]];
              chunkCtx.fillRect(c * 40, r * 40, 40, 40);
            }
          }
          loadedChunkKeysRef.current.add(key);
        }
      }
      
      // Si ya hay chunks cargados y la cola está vacía, estamos listos para entrar
      if (loadedChunkKeysRef.current.size > 0 && queue.length === 0 && bootstrapState !== 'READY') {
        setBootstrapState('READY');
      }
      rafId = requestAnimationFrame(processChunks);
    };
    rafId = requestAnimationFrame(processChunks);
    
    // Safety timeout: si el bootstrap tarda más de 1200ms, liberar automáticamente
    const safetyTimeout = setTimeout(() => {
      setBootstrapState('READY');
    }, 1200);

    return () => {
      clearTimeout(safetyTimeout);
      preSocket.off('worldPrepared', handleWorldPrepared);
      preSocket.off('chunkData', handleChunkData);
      cancelAnimationFrame(rafId);
      setBootstrapState('IDLE');
    };
  }, [gamePhase, selectedChar, authSession]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollTop = chatEndRef.current.scrollHeight;
    }
  }, [chatMessages, showChatMsgs]);

  const getPingColor = () => {
    if (ping < 100) return '#4ade80';
    if (ping < 200) return '#facc15';
    return '#ef4444';
  };

  const openShop = () => {
    if (!nearMerchantRef.current) {
      addNotification('Debes acercarte al Mercader Fronterizo (Puente 2) para usar la tienda.', 'error');
      return;
    }
    socketRef.current?.emit('openShop');
    setShowShop(true);
    setShowInventory(false);
    setActiveTooltip(null);
  };

  const closeAll = () => {
    setShowShop(false);
    setShowInventory(false);
    setActiveTooltip(null);
    setSelectedSlot(null);
  };

  const buyItem = (itemId, slot) => { socketRef.current?.emit('buyItem', { itemId, slot }); };
  const sellItem = (slot) => { socketRef.current?.emit('sellItem', { slot }); };

  const renderSlot = (slot, label, slotClass = '') => {
    const item = inventory[slot];
    const isSelected = selectedSlot === slot;

    const handleMouseEnter = (e) => {
      if (item) {
        const rect = e.currentTarget.getBoundingClientRect();
        setActiveTooltip({ item, slot, rect });
      }
    };

    const handleMouseLeave = () => {
      if (!selectedSlot || selectedSlot !== slot) {
        setActiveTooltip(null);
      }
    };

    return (
      <div 
        key={slot} 
        className={`inv-slot-wrapper ${slotClass} ${isSelected ? 'is-selected' : ''}`}
        style={{ position: 'relative' }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div 
          className={`inv-slot ${item ? `has-item rarity-${item.rarityName || 'normal'}` : 'empty'} ${isSelected ? 'selected-slot' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            if (selectedSlot === slot) {
              setSelectedSlot(null);
              setActiveTooltip(null);
            } else if (item) {
              setSelectedSlot(slot);
              setActiveTooltip({ item, slot, rect });
            } else {
              setSelectedSlot(null);
              setActiveTooltip(null);
            }
          }}
          draggable={!!item}
          onDragStart={(e) => {
            setActiveTooltip(null);
            e.dataTransfer.setData('text/plain', slot);
            document.body.classList.add('is-dragging-global');
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            document.body.classList.remove('is-dragging-global');
            const source = e.dataTransfer.getData('text/plain');
            if (source && source !== slot) {
              socketRef.current?.emit('moveItem', { sourceSlot: source, targetSlot: slot });
            }
          }}
          onDragEnd={() => {
            document.body.classList.remove('is-dragging-global');
          }}
        >
          <div className="inv-slot-label">{label}</div>
          {item ? (
            <>
              <div className="inv-item-icon">
                  {item.slot === 'resource' ? (
                    item.id === 'superior_essence' ? <span className="essence-glow" style={{color: '#a855f7', textShadow: '0 0 8px #a855f7'}}>💎</span> :
                    item.id === 'essence' ? <span className="essence-glow">✨</span> : 
                    item.id === 'ore1' ? <img src="/sprites/pisogold.png" style={{width: '32px', height: '32px', imageRendering: 'pixelated'}} /> : 
                    item.id === 'ore2' ? <img src="/sprites/pisohierro.png" style={{width: '32px', height: '32px', imageRendering: 'pixelated'}} /> :
                    item.id === 'wood' ? '🪵' :
                    item.id === 'fiber' ? '🧵' :
                    item.id === 'stone' ? '🪨' : (item.emoji || '📦')
                  ) : item.slot === 'fruit' ? (
                    (item.isGolden || item.id === 'golden_fruit' || (item.id && item.id.startsWith('golden_')) || (item.name && item.name.toLowerCase().includes('dorad'))) ? (
                      <span style={{ display: 'inline-block', filter: 'drop-shadow(0 0 6px #fbbf24)', textShadow: '0 0 10px #fbbf24' }}>
                        {item.emoji || '🍎'}
                      </span>
                    ) : (
                      <span>{item.emoji || '🍎'}</span>
                    )
                  ) : item.slot === 'orb' ? (
                    <span className="orb-icon-glow" style={{
                      display: 'inline-block',
                      filter: `drop-shadow(0 0 6px ${item.color || '#a855f7'})`,
                      textShadow: `0 0 10px ${item.color || '#a855f7'}`
                    }}>
                      🔮
                    </span>
                  ) : (item.slot === 'weapon' && (item.type === 'resortera' || item.icon === '/sprites/resortera.png' || (item.name && (item.name.toLowerCase().includes('resortera') || item.name.toLowerCase().includes('gomera'))))) ? (
                    <img src="/sprites/resortera.png" alt="Resortera" style={{ width: '28px', height: '28px', objectFit: 'contain' }} />
                  ) : (item.slot === 'weapon' && (item.type === 'bow' || (item.name && item.name.toLowerCase().includes('arco')))) ? '🏹' : (item.slot === 'weapon' && (item.type === 'staff' || (item.name && (item.name.toLowerCase().includes('báculo') || item.name.toLowerCase().includes('bastón') || item.name.toLowerCase().includes('cetro') || item.name.toLowerCase().includes('vara') || item.name.toLowerCase().includes('staff'))))) ? '🪄' : (ITEM_EMOJIS[item.slot] || '📦')}
              </div>
              {item.amount > 1 && <div className="item-amount-badge">{item.amount}</div>}
            </>
          ) : null}
        </div>
      </div>
    );
  };

  const weapons = shopItems.filter(i => i.type === 'weapon');
  const armors = shopItems.filter(i => i.type === 'chestplate');
  const helmets = shopItems.filter(i => i.type === 'helmet');
  const rings = shopItems.filter(i => i.type === 'ring');
  const amulets = shopItems.filter(i => i.type === 'amulet');
  const orbs = shopItems.filter(i => i.type === 'orb');

  const shopSections = [
    ['⚔️ Armas', weapons, 'weapon'],
    ['🛡️ Armaduras', armors, 'chestplate'],
    ['⛑️ Cascos', helmets, 'helmet'],
    ['💍 Anillos (Slot 1)', rings, 'ring1'],
    ['💍 Anillos (Slot 2)', rings, 'ring2'],
    ['🧿 Amuletos', amulets, 'amulet'],
    ['🔮 Orbes', orbs, 'orb']
  ];

  return (
    <div className="game-wrapper">

      {/* ── PANTALLA LOGIN ── */}
      {gamePhase === 'login' && (
        <div style={{
          position:'fixed', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
          background:'linear-gradient(135deg,#0d1b2a 0%,#1a2a4a 50%,#0d2c4c 100%)'
        }}>
          <div style={{
            background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.15)',
            borderRadius:16, padding:'40px 36px', width:340, backdropFilter:'blur(12px)',
            boxShadow:'0 20px 60px rgba(0,0,0,0.5)'
          }}>
            <h1 style={{ textAlign:'center', color:'#fff', marginBottom:8, fontSize:26 }}>⚔️ IsleSurvivors</h1>
            <p style={{ textAlign:'center', color:'#94a3b8', marginBottom:28, fontSize:13 }}>
              {authForm.mode === 'login' ? 'Inicia sesión para continuar' : 'Crea tu cuenta gratis'}
            </p>
            <form onSubmit={handleAuth}>
              <input
                placeholder="Nombre de usuario"
                value={authForm.username}
                onChange={e => setAuthForm(f => ({...f, username: e.target.value}))}
                style={{ width:'100%', padding:'10px 12px', borderRadius:8, border:'1px solid rgba(255,255,255,0.2)',
                  background:'rgba(0,0,0,0.3)', color:'#fff', fontSize:14, marginBottom:12, boxSizing:'border-box' }}
                autoFocus required
              />
              <input
                type="password" placeholder="Contraseña (mín. 6)"
                value={authForm.password}
                onChange={e => setAuthForm(f => ({...f, password: e.target.value}))}
                style={{ width:'100%', padding:'10px 12px', borderRadius:8, border:'1px solid rgba(255,255,255,0.2)',
                  background:'rgba(0,0,0,0.3)', color:'#fff', fontSize:14, marginBottom:16, boxSizing:'border-box' }}
                required
              />
              {authError && <p style={{ color:'#f87171', fontSize:13, marginBottom:12, textAlign:'center' }}>{authError}</p>}
              <button type="submit" disabled={authLoading} style={{
                width:'100%', padding:'11px', borderRadius:8, border:'none', cursor:'pointer',
                background: authLoading ? '#374151' : (authForm.mode==='login' ? '#4f46e5' : '#059669'),
                color:'#fff', fontSize:15, fontWeight:'bold', transition:'background 0.2s'
              }}>
                {authLoading ? 'Cargando...' : (authForm.mode==='login' ? 'Iniciar Sesión' : 'Registrarse')}
              </button>
            </form>
            <p style={{ textAlign:'center', marginTop:16, color:'#94a3b8', fontSize:13 }}>
              {authForm.mode === 'login' ? '¿No tenés cuenta? ' : '¿Ya tenés cuenta? '}
              <span
                onClick={() => setAuthForm(f => ({...f, mode: f.mode==='login'?'register':'login'}))}
                style={{ color:'#818cf8', cursor:'pointer', textDecoration:'underline' }}
              >
                {authForm.mode === 'login' ? 'Registrate' : 'Inicia sesión'}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* ── PANTALLA SELECCIÓN DE PERSONAJE ── */}
      {gamePhase === 'characters' && (
        <div style={{
          position:'fixed', inset:0, display:'flex', flexDirection:'column', alignItems:'center', 
          justifyContent:'flex-start', overflowY:'auto', padding:'40px 20px',
          background:'linear-gradient(135deg,#0d1b2a 0%,#1a2a4a 50%,#0d2c4c 100%)'
        }}>
          <h1 style={{ color:'#fff', marginBottom:4 }}>⚔️ IsleSurvivors</h1>
          <p style={{ color:'#94a3b8', marginBottom:28 }}>Hola, <strong style={{color:'#a5b4fc'}}>{authSession?.username}</strong> — Elige tu personaje</p>

          <div style={{ display:'flex', gap:16, flexWrap:'wrap', justifyContent:'center', marginBottom:24 }}>
            {isLoadingChars && characters.length === 0 && (
              <div style={{ color: '#94a3b8', fontSize: 16, padding: '40px 0' }}>
                ⏳ Cargando personajes...
              </div>
            )}

            {!isLoadingChars && characters.map(char => {
              const skin = getCharSkin(char);
              const is3DChar = skin === 'recruit' || skin === 'base1' || skin === 'recruit_female';
              return (
                <div key={char.id} style={{
                  background: selectedChar?.id===char.id ? 'rgba(79,70,229,0.3)' : 'rgba(255,255,255,0.05)',
                  border: selectedChar?.id===char.id ? '2px solid #4f46e5' : '2px solid rgba(255,255,255,0.1)',
                  borderRadius:12, padding:'20px 22px', width:180, cursor:'pointer',
                  backdropFilter:'blur(8px)', transition:'all 0.2s',
                  boxShadow: selectedChar?.id===char.id ? '0 0 20px rgba(79,70,229,0.5)' : 'none'
                }}
                  onClick={() => {
                    const skinColor = char.equipment?.skinColor ?? char.stats_base?.skinColor ?? (char.skinColor !== undefined ? char.skinColor : (parseInt(localStorage.getItem('isle_skinColor_' + char.id), 10) || 0));
                    const clothesColor = char.equipment?.clothesColor ?? char.stats_base?.clothesColor ?? (char.clothesColor !== undefined ? char.clothesColor : (parseInt(localStorage.getItem('isle_clothesColor_' + char.id), 10) || 0));
                    setSelectedChar({
                      ...char,
                      skin,
                      skinColor,
                      clothesColor,
                      equipment: { ...(char.equipment || {}), skin, skinColor, clothesColor }
                    });
                  }}
                >
                  <div style={{ fontSize:40, textAlign:'center', marginBottom:4 }}>
                    {skin === 'recruit' ? '🎖️' : skin === 'recruit_female' ? '👩‍✈️' : skin === 'base1' ? '🛡️' : (CLASS_EMOJIS[char.char_class] || '⚔️')}
                  </div>
                  <h3 style={{ color:'#fff', margin:'0 0 4px', textAlign:'center' }}>{char.name}</h3>
                  <div style={{ display:'flex', justifyContent:'center', marginBottom:4 }}>
                    <span style={{
                      background: skin === 'recruit' ? 'rgba(16,185,129,0.2)' : skin === 'recruit_female' ? 'rgba(236,72,153,0.2)' : skin === 'base1' ? 'rgba(59,130,246,0.2)' : 'rgba(99,102,241,0.2)',
                      color: skin === 'recruit' ? '#34d399' : skin === 'recruit_female' ? '#f472b6' : skin === 'base1' ? '#60a5fa' : '#a5b4fc',
                      fontSize:10, padding:'2px 6px', borderRadius:4, fontWeight:'bold', textTransform:'uppercase'
                    }}>
                      {skin === 'recruit' ? '🎖️ Recluta 3D' : skin === 'recruit_female' ? '👩‍✈️ Recluta F 3D' : skin === 'base1' ? '🛡️ Base 1 3D' : '⚔️ Clásico 2D'}
                    </span>
                  </div>
                  {is3DChar && (() => {
                    const skinColorIdx = char.equipment?.skinColor ?? char.stats_base?.skinColor ?? (char.skinColor !== undefined ? char.skinColor : (parseInt(localStorage.getItem('isle_skinColor_' + char.id), 10) || 0));
                    const clothesColorIdx = char.equipment?.clothesColor ?? char.stats_base?.clothesColor ?? (char.clothesColor !== undefined ? char.clothesColor : (parseInt(localStorage.getItem('isle_clothesColor_' + char.id), 10) || 0));
                    const sPal = getSkinPalette(skinColorIdx);
                    const cPal = getClothesPalette(clothesColorIdx);
                    return (
                      <div style={{ display:'flex', gap:6, justifyContent:'center', alignItems:'center', margin:'4px 0' }}>
                        <span title={`Piel: ${sPal.name}`} style={{ width:12, height:12, borderRadius:'50%', background:sPal.base, border:'1px solid rgba(255,255,255,0.4)', display:'inline-block' }} />
                        <span title={`Ropa: ${cPal.name}`} style={{ width:12, height:12, borderRadius:'50%', background:cPal.shirt, border:'1px solid rgba(255,255,255,0.4)', display:'inline-block' }} />
                      </div>
                    );
                  })()}
                  <p style={{ color:'#94a3b8', fontSize:12, textAlign:'center', margin:0 }}>Nivel {char.level}</p>
                  <p style={{ color:'#fbbf24', fontSize:12, textAlign:'center', margin:'2px 0 10px' }}>🪙 {char.gold}</p>
                  <p style={{ color:'#6b7280', fontSize:11, textAlign:'center', margin:0 }}>{char.kills} kills</p>
                  <button
                    onClick={e => { e.stopPropagation(); handleDeleteChar(char.id); }}
                    style={{ marginTop:12, width:'100%', padding:'5px', borderRadius:6, border:'1px solid #ef4444',
                      background:'transparent', color:'#ef4444', cursor:'pointer', fontSize:12 }}
                  >Eliminar</button>
                </div>
              );
            })}

            {characters.length < 3 && !showNewChar && (
              <div
                onClick={() => { setShowNewChar(true); setNewCharSkin('recruit'); }}
                style={{
                  background:'rgba(255,255,255,0.03)', border:'2px dashed rgba(255,255,255,0.15)',
                  borderRadius:12, padding:'20px 22px', width:180, cursor:'pointer',
                  display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:8
                }}
              >
                <span style={{ fontSize:36, color:'#4f46e5' }}>+</span>
                <span style={{ color:'#94a3b8', fontSize:13 }}>Nueva Aventura</span>
              </div>
            )}

            {showNewChar && (
              <form onSubmit={handleCreateChar} style={{
                background:'rgba(255,255,255,0.06)', border:'2px solid #4f46e5',
                borderRadius:12, padding:'16px 18px', width:260,
                display:'flex', flexDirection:'column', gap:10,
                backdropFilter:'blur(10px)'
              }}>
                <span style={{ color:'#fff', fontSize:14, fontWeight:'bold', textAlign:'center' }}>Nuevo personaje</span>
                
                <input
                  placeholder="Nombre..."
                  value={newCharName}
                  onChange={e => setNewCharName(e.target.value)}
                  style={{ padding:'8px 10px', borderRadius:6, border:'1px solid #4f46e5',
                    background:'rgba(0,0,0,0.5)', color:'#fff', fontSize:13, textAlign:'center' }}
                  autoFocus maxLength={16} required disabled={isCreatingChar}
                />

                {/* Selector Modelo: Recluta M / Recluta F */}
                <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                  <span style={{ color:'#94a3b8', fontSize:10, textAlign:'center', fontWeight:'bold' }}>
                    TIPO DE PERSONAJE:
                  </span>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(2, 1fr)', gap:5 }}>
                    <button
                      type="button"
                      onClick={() => setNewCharSkin('recruit')}
                      style={{
                        padding:'8px 4px', borderRadius:6, fontSize:11, fontWeight:'bold',
                        border: newCharSkin === 'recruit' ? '2px solid #10b981' : '1px solid rgba(255,255,255,0.15)',
                        background: newCharSkin === 'recruit' ? 'rgba(16,185,129,0.35)' : 'rgba(0,0,0,0.3)',
                        color: newCharSkin === 'recruit' ? '#34d399' : '#94a3b8', cursor:'pointer'
                      }}
                    >
                      🧑 Hombre
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewCharSkin('recruit_female')}
                      style={{
                        padding:'8px 4px', borderRadius:6, fontSize:11, fontWeight:'bold',
                        border: newCharSkin === 'recruit_female' ? '2px solid #ec4899' : '1px solid rgba(255,255,255,0.15)',
                        background: newCharSkin === 'recruit_female' ? 'rgba(236,72,153,0.35)' : 'rgba(0,0,0,0.3)',
                        color: newCharSkin === 'recruit_female' ? '#f472b6' : '#94a3b8', cursor:'pointer'
                      }}
                    >
                      👩 Mujer
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={isCreatingChar} style={{
                  marginTop:4, padding:'9px', borderRadius:6, border:'none',
                  background: isCreatingChar ? '#374151' : (newCharSkin === 'recruit_female' ? '#db2777' : '#059669'),
                  color:'#fff', cursor: isCreatingChar ? 'wait' : 'pointer', fontWeight:'bold', fontSize:13 }}>
                    {isCreatingChar ? 'Creando...' : 'Crear'}
                </button>
                <button type="button" onClick={() => setShowNewChar(false)} disabled={isCreatingChar} style={{
                  padding:'5px', borderRadius:6, border:'1px solid #374151',
                  background:'transparent', color:'#94a3b8', cursor:'pointer', fontSize:11 }}>Cancelar</button>
              </form>
            )}
          </div>

          <div style={{ display:'flex', gap:12 }}>
            <button
              disabled={!selectedChar}
              onClick={() => { 
                if (selectedChar) {
                  chunkCanvasCacheRef.current.clear();
                  loadedChunkKeysRef.current.clear();
                  setGamePhase('playing'); 
                }
              }}
              style={{
                padding:'12px 32px', borderRadius:10, border:'none', fontSize:16, fontWeight:'bold',
                background: selectedChar ? '#4f46e5' : '#374151', 
                color:'#fff', cursor: selectedChar ? 'pointer' : 'not-allowed',
                transition:'background 0.2s', boxShadow: selectedChar ? '0 4px 20px rgba(79,70,229,0.4)' : 'none'
              }}
            >
              {!selectedChar ? 'Selecciona un Personaje' : '▶ Jugar'}
            </button>
            <button onClick={logout} style={{
              padding:'12px 20px', borderRadius:10, border:'1px solid rgba(255,255,255,0.15)',
              background:'transparent', color:'#94a3b8', cursor:'pointer', fontSize:14
            }}>Cerrar sesión</button>
          </div>
        </div>
      )}

      {/* ── JUEGO (solo se muestra en fase 'playing') ── */}
      {gamePhase === 'playing' && (
        <div className="hud-container">

      {/* ── 1. ARRIBA IZQUIERDA: Identidad, Estado, Nivel/EXP, Vida y Energía + FPS/Ping opcional ── */}
      <div className="hud-corner hud-top-left">
        <div className="rpg-panel hud-status-card">
          <div className="hud-card-header">
            <div className="hud-identity">
              <span className="hud-char-name">{selectedChar?.name || 'Aventurero'}</span>
              <span className="hud-status-pill" style={{ color: isConnected ? '#4ade80' : '#f87171' }}>
                <span className={`status-dot ${isConnected ? 'online' : 'offline'}`} />
                {isConnected ? 'Online' : 'Offline'}
              </span>
            </div>
            <div className="hud-header-right">
              <span className="level-badge">Nv. {playerStats.level}</span>
              <button
                className={`hud-mini-toggle ${showDebugHud ? 'active' : ''}`}
                onClick={() => setShowDebugHud(!showDebugHud)}
                title="Mostrar / ocultar FPS y Ping"
              >
                {showDebugHud ? '−' : '+'} FPS
              </button>
            </div>
          </div>

          {/* Barra de Vida */}
          <div className="hud-bar-row">
            <span className="hud-bar-icon" title="Vida">❤️</span>
            <div className="rpg-bar-track hp-track">
              <div
                className="rpg-bar-fill hp-fill"
                style={{ width: `${Math.max(0, Math.min(100, (playerStats.hp / Math.max(1, playerStats.maxHp)) * 100))}%` }}
              />
              <span className="rpg-bar-label">{Math.ceil(playerStats.hp)} / {playerStats.maxHp}</span>
            </div>
          </div>

          {/* Barra de Energía / Estamina */}
          <div className="hud-bar-row" title="Estamina (Shift para correr)">
            <span className="hud-bar-icon">⚡</span>
            <div className="rpg-bar-track stamina-track">
              <div
                ref={staminaBarRef}
                className="rpg-bar-fill stamina-fill"
                style={{ width: `${Math.max(0, Math.min(100, playerStats.stamina ?? 100))}%` }}
              />
              <span className="rpg-bar-label stamina-label">Energía</span>
            </div>
          </div>

          {/* Barra de Experiencia */}
          <div className="hud-bar-row">
            <span className="hud-bar-icon" title="Experiencia">⭐</span>
            <div className="rpg-bar-track exp-track">
              <div
                className="rpg-bar-fill exp-fill"
                style={{ width: `${Math.min(100, (playerStats.exp / (playerStats.expToNext || 1)) * 100)}%` }}
              />
              <span className="rpg-bar-label exp-label">{playerStats.exp}/{playerStats.expToNext} EXP</span>
            </div>
          </div>
        </div>

        {showDebugHud && (
          <div id="debug-hud" className="rpg-panel hud-debug-card">
            <div className="hud-debug-row">
              <span id="fps-counter">60 FPS</span>
              <span style={{ color: getPingColor() }}>RTT: {ping} ms</span>
            </div>
            <div id="debug-hud-frame" style={{ color: '#facc15' }}>Frame Delta: 0.0 ms</div>
            <div id="debug-hud-stats">Pkt: 0.00 KB | Tick: 0.00 ms</div>
            <div id="debug-hud-mobs" style={{ color: '#fb923c' }}>👾 Mobs: 0 visibles / 0 total</div>
            <div id="debug-hud-objects" style={{ color: '#60a5fa' }}>Render: 0ms | Obj: P0 M0 D0 C0</div>
          </div>
        )}
      </div>

      {/* ── 2. ARRIBA DERECHA: Eventos Activos / Orbe (plegable) + Toasts ── */}
      <div className="hud-corner hud-top-right">
        <div className="rpg-panel hud-events-card">
          <button
            className="hud-events-toggle"
            onClick={() => setShowEventsPanel(v => !v)}
            title="Plegar o desplegar eventos activos"
          >
            <span>✨ Eventos Activos</span>
            <span className="hud-events-caret">{showEventsPanel ? '▾' : '▸'}</span>
          </button>

          {showEventsPanel && (
            <div className="hud-events-body">
              {inventory.orb ? (() => {
                const orbLvl = inventory.orb.orbLevel || 1;
                const isAsc = orbLvl === 6;
                const isGod = orbLvl >= 7;
                const upgrades = inventory.orb.orbUpgrades || [];
                const godMeta = upgrades.includes('skill_god_natures_apocalypse')
                  ? { icon: '🌿', name: "Nature's Apocalypse", color: '#22c55e' }
                  : upgrades.includes('skill_god_absolute_annihilation')
                  ? { icon: '🔮', name: 'Absolute Annihilation', color: '#a855f7' }
                  : upgrades.includes('skill_god_divine_cataclysm')
                  ? { icon: '⚡', name: 'Divine Cataclysm', color: '#eab308' }
                  : upgrades.includes('skill_god_absolute_zero')
                  ? { icon: '❄️', name: 'Absolute Zero', color: '#3b82f6' }
                  : upgrades.includes('skill_god_infernal_apocalypse')
                  ? { icon: '🔥', name: 'Infernal Apocalypse', color: '#ef4444' }
                  : null;
                const cdUntil = inventory.orb.godTierCooldownUntil || 0;
                const remSec = Math.max(0, Math.ceil((cdUntil - godCooldownTick) / 1000));
                const isReady = isGod && !!godMeta && remSec === 0;

                return (
                  <div className="hud-orb-event">
                    <div
                      className="hud-orb-trigger"
                      onMouseEnter={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setActiveTooltip({ item: inventory.orb, slot: 'orb', rect });
                      }}
                      onMouseLeave={() => setActiveTooltip(null)}
                    >
                      <div className="hud-orb-title" style={{ color: isGod ? '#e879f9' : (inventory.orb.color || '#c084fc') }}>
                        <span>{inventory.orb.name}</span>
                        <span>Nv. {orbLvl}/7</span>
                      </div>
                      <div className="rpg-bar-track exp-track" style={{ height: '6px' }}>
                        <div
                          className="rpg-bar-fill"
                          style={{
                            background: isGod
                              ? 'linear-gradient(90deg, #a855f7, #fbbf24, #38bdf8)'
                              : isAsc
                              ? 'linear-gradient(90deg, #fbbf24, #f59e0b)'
                              : (inventory.orb.color || '#a855f7'),
                            width: isGod ? '100%' : Math.min(100, ((inventory.orb.orbXP || 0) / (inventory.orb.orbXPToNext || 100)) * 100) + '%'
                          }}
                        />
                      </div>
                      <div className="hud-orb-sub" style={{ color: isGod ? '#e879f9' : (isAsc ? '#fbbf24' : '#94a3b8') }}>
                        {isGod
                          ? '👑 GOD TIER — MAX'
                          : isAsc
                          ? `✨ ASCENDED (${Math.floor(inventory.orb.orbXP || 0)}/${inventory.orb.orbXPToNext || 3200})`
                          : `${Math.floor(inventory.orb.orbXP || 0)}/${inventory.orb.orbXPToNext || 100} EXP`}
                      </div>
                    </div>

                    <button
                      className={`hud-god-btn ${isReady ? 'ready' : ''}`}
                      onClick={() => {
                        if (isReady && socketRef.current) socketRef.current.emit('activateGodTier');
                      }}
                      disabled={!isReady}
                      title={isGod && godMeta ? `${godMeta.name} — Auto-activación cada 5s (o tecla Q)` : 'Desbloqueable en Nivel 7 (GOD TIER)'}
                      style={isReady ? { borderColor: godMeta.color, boxShadow: `0 0 10px ${godMeta.color}55` } : undefined}
                    >
                      <span>{isGod && godMeta ? `${godMeta.icon} ${godMeta.name}` : '🔒 GOD TIER'}</span>
                      <span className="hud-god-badge">{!isGod ? 'Nv. 7' : (remSec > 0 ? `${remSec}s` : 'LISTO [Q]')}</span>
                    </button>
                  </div>
                );
              })() : (
                <div className="hud-events-empty">Sin eventos ni orbes activas</div>
              )}

              {nearMerchant && (
                <div className="hud-merchant-alert">🛒 Mercado Fronterizo cerca [F]</div>
              )}
            </div>
          )}
        </div>

        {/* ── TOAST NOTIFICATIONS ── */}
        <div className="toast-container">
          {notifications.map(n => (
            <div key={n.id} className={'toast toast-' + n.type}>{n.message}</div>
          ))}
        </div>
      </div>

      {/* ── 3. ABAJO IZQUIERDA: Oro discreto ── */}
      <div className="hud-corner hud-bottom-left">
        <div className="rpg-panel hud-gold-pill" title="Oro disponible">
          <span className="gold-coin">🪙</span>
          <span className="gold-amount">{playerStats.gold}</span>
        </div>
      </div>

      {/* ── 4. ABAJO DERECHA (al lado del minimapa): Barra compacta de acciones ── */}
      <div className="hud-corner hud-bottom-right">
        <div className="rpg-panel hud-actions-bar">
          <button
            className="hud-action-btn"
            onClick={() => {
              setShowPlayersMenu(true);
              const me = playersList.find(p => p.id === socketRef.current?.id);
              if (me && !playerNameInput) setPlayerNameInput(me.name);
            }}
            title="Jugadores conectados"
          >
            <span>👥</span>
            <span className="hud-btn-label">Jugadores ({playersList.length})</span>
          </button>

          {nearMerchant && (
            <button className="hud-action-btn accent-gold" onClick={openShop} title="Abrir Tienda [F]">
              <span>🛒</span>
              <span className="hud-btn-label">Tienda</span>
            </button>
          )}

          <button
            className="hud-action-btn accent-blue"
            onClick={() => { setShowInventory(true); setShowShop(false); }}
            title="Equipo e Inventario [E]"
          >
            <span>🎒</span>
            <span className="hud-btn-label">Equipo</span>
          </button>

          <button
            className="hud-action-btn"
            onClick={() => setShowHelp(h => !h)}
            title="Ayuda y Controles"
          >
            <span>❓</span>
            <span className="hud-btn-label hide-mobile">Ayuda</span>
          </button>

          <button
            className="hud-action-btn accent-danger"
            onClick={() => {
              if (socketRef.current) socketRef.current.disconnect();
              setGamePhase('characters');
              setSelectedChar(null);
            }}
            title="Salir al menú de personajes"
          >
            <span>🚪</span>
            <span className="hud-btn-label hide-mobile">Salir</span>
          </button>
        </div>
      </div>

      {/* ── HELP PANEL ── */}
      {showHelp && (
        <>
          {/* overlay transparente cierra el panel */}
          <div onClick={() => setShowHelp(false)} style={{ position:'fixed', inset:0, zIndex:200 }} />
          <div className="help-panel" onClick={e => e.stopPropagation()}>
            <h4>
              ❓ Controles
              <button className="help-close-btn" onClick={() => setShowHelp(false)}>✕</button>
            </h4>
            <p>🖥️ <b>PC:</b> WASD o flechas para moverse</p>
            <p>📱 <b>Móvil:</b> Toca y arrastra en el mapa</p>
            <p>⚔️ <b>Atacar:</b> Choca contra un enemigo</p>
            <p>💬 <b>Chat:</b> Presioná <b>T</b> para escribir</p>
            <p>❌ <b>Cerrar:</b> ESC o click fuera</p>
            <hr style={{ borderColor: 'rgba(255,255,255,0.1)', margin: '8px 0' }} />
            <p style={{ color: '#fbbf24', fontWeight: 'bold', margin: '4px 0' }}>🍎 Frutas (HP que curan):</p>
            <p style={{ fontSize: '11px', color: '#94a3b8', margin: '2px 0' }}>🍒 Cereza: 6 HP · 🍊 Naranja: 7 HP · 🍎 Manzana: 8 HP</p>
            <p style={{ fontSize: '11px', color: '#94a3b8', margin: '2px 0' }}>🍑 Durazno: 9 HP · 🍌 Banana: 10 HP · 🍓 Frutilla: 12 HP</p>
            <p style={{ fontSize: '11px', color: '#94a3b8', margin: '2px 0' }}>🍇 Uvas: 15 HP · 🍉 Sandía: 20 HP</p>
            <p style={{ color: '#fbbf24', fontWeight: 'bold', margin: '6px 0 2px' }}>🌟 Fruta Dorada:</p>
            <p style={{ fontSize: '11px', color: '#fde68a', margin: '2px 0' }}>Drop raro de árboles · Cura x2 HP y estamina</p>
            <p style={{ color: '#a855f7', fontWeight: 'bold', margin: '6px 0 2px' }}>✨ Crafteo con Esencias:</p>
            <p style={{ fontSize: '11px', color: '#cbd5e1', margin: '2px 0' }}>• Esencia Común ✨: mejora stats (+1.000g 🪙)</p>
            <p style={{ fontSize: '11px', color: '#cbd5e1', margin: '2px 0' }}>• Esencia Superior 💎: sube rareza hasta Legendario (+3.000g 🪙)</p>
            <p style={{ fontSize: '11px', color: '#cbd5e1', margin: '2px 0' }}>• 4 Esencias Comunes ✨ = 1 Esencia Superior 💎 (en Crafting)</p>
          </div>
        </>
      )}

      {/* ── CANVAS ── */}
      <canvas ref={canvasRef} width="800" height="600" style={{ touchAction: 'none' }} />

        {/* Modal Mapa Completo */}
        {showFullMap && (
          <div className="modal-overlay" style={{ alignItems: 'center', padding: 0 }} onPointerDown={() => setShowFullMap(false)}>
            <div className="modal-box" style={{ width: '95vmin', height: '95vmin', maxWidth: '1000px', maxHeight: '1000px', display: 'flex', flexDirection: 'column' }} onPointerDown={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2>🗺️ Atlas de la Isla</h2>
                <button className="modal-close" onClick={() => setShowFullMap(false)}>✖</button>
              </div>
              <div className="modal-body" style={{ flex: 1, padding: 0, position: 'relative', background: '#0d2c4c' }}>
                <canvas id="fullmap-canvas" style={{ width: '100%', height: '100%' }}></canvas>
              </div>
            </div>
          </div>
        )}

        {/* Modal Tienda */}
        {showShop && (
        <div className="modal-overlay" onClick={() => setShowShop(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🛒 Mercado Fronterizo</h2>
              <div style={{ display: 'flex', gap: 6, marginLeft: 12 }}>
                <button
                  className="buy-btn"
                  style={{ background: shopTab === 'buy' ? '#16a34a' : '#334155' }}
                  onClick={() => setShopTab('buy')}
                >Comprar</button>
                <button
                  className="buy-btn"
                  style={{ background: shopTab === 'sell' ? '#d97706' : '#334155' }}
                  onClick={() => setShopTab('sell')}
                >Vender</button>
              </div>
              <span className="gold-display">🪙 {playerStats.gold}</span>
              <button className="modal-close" onClick={() => setShowShop(false)}>✕</button>
            </div>
            <div className="modal-body">
              {shopTab === 'buy' ? (
                <>
                  {shopSections.map(([label, items, slot]) => {
                    const hasFreeBagSlot = Array.from({ length: 20 }, (_, idx) => inventory[`inv${idx}`]).some(v => !v);
                    return (
                    <div key={slot} className="shop-section">
                      <h3>{label}</h3>
                      <div className="shop-grid">
                        {items.map(item => {
                          const equipped = inventory[slot] && inventory[slot].id === item.id;
                          const slotOccupied = inventory[slot] !== null;
                          const full = slotOccupied && !hasFreeBagSlot;
                          const canAfford = playerStats.gold >= item.price;
                          const cls = 'shop-item' + (equipped ? ' equipped' : '') + (!canAfford ? ' cant-afford' : '');
                          return (
                            <div key={item.id + slot} className={cls}>
                              <div className={`shop-item-name rarity-${item.rarityName || 'normal'}`}>{item.name}</div>
                              <div className="shop-item-stats">
                                {Object.entries(item.stats).map(([k, v]) => (
                                  <span key={k} className="stat-badge">
                                    +{typeof v === 'number' && v < 1 ? (v * 100).toFixed(0) + '%' : v} {k}
                                  </span>
                                ))}
                              </div>
                              <div className="shop-item-footer">
                                <span className="item-price">🪙 {item.price}</span>
                                <button
                                  className="buy-btn"
                                  disabled={!canAfford || full}
                                  onClick={() => buyItem(item.id, slot)}
                                >
                                  {!canAfford ? 'Sin oro' : full ? 'Mochila llena' : slotOccupied ? 'Comprar (Mochila)' : 'Comprar'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })}
                </>
              ) : (
                <div className="shop-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <h3>Objetos en tu Mochila</h3>
                    <button
                      className="buy-btn"
                      style={{ background: '#b45309' }}
                      onClick={() => socketRef.current?.emit('sellAll')}
                    >💰 Vender Todo</button>
                  </div>
                  <div className="shop-grid">
                    {Array.from({ length: 20 }, (_, i) => {
                      const slotKey = `inv${i}`;
                      const item = inventory[slotKey];
                      if (!item) return null;
                      const basePrice = item.price ?? RESOURCE_SELL_PRICES[item.id] ?? 0;
                      const sellVal = Math.floor(basePrice * 0.5) * (item.amount || 1);
                      return (
                        <div key={slotKey} className="shop-item">
                          <div className={`shop-item-name rarity-${item.rarityName || 'normal'}`}>
                            {item.name || item.id} {(item.amount || 1) > 1 ? `×${item.amount}` : ''}
                          </div>
                          <div className="shop-item-footer">
                            <span className="item-price">🪙 {sellVal}g</span>
                            <button
                              className="buy-btn"
                              style={{ background: '#d97706' }}
                              disabled={sellVal <= 0}
                              onClick={() => sellItem(slotKey)}
                            >
                              {sellVal > 0 ? 'Vender' : 'No vendible'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── PLAYERS MODAL ── */}
      {showPlayersMenu && (
        <div className="modal-overlay" onClick={() => setShowPlayersMenu(false)}>
          <div className="modal-box" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>👥 Jugadores Conectados</h2>
              <button className="modal-close" onClick={() => setShowPlayersMenu(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
              
              {/* Cambiar Nombre */}
              <div style={{ background: 'rgba(0,0,0,0.2)', padding: 10, borderRadius: 8 }}>
                <h3 style={{ margin: '0 0 8px 0', fontSize: 14 }}>Tu Nombre</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input 
                    type="text" 
                    value={playerNameInput}
                    onChange={e => setPlayerNameInput(e.target.value)}
                    maxLength={16}
                    placeholder="Escribe tu nombre..."
                    style={{ flex: 1, padding: '6px 10px', borderRadius: 4, border: '1px solid #444', background: '#222', color: '#fff' }}
                  />
                  <button 
                    onClick={() => {
                      if (playerNameInput.trim()) {
                        socketRef.current?.emit('setName', playerNameInput.trim());
                        addNotification('Nombre actualizado', 'success');
                      }
                    }}
                    style={{ padding: '6px 12px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold' }}
                  >Guardar</button>
                </div>
              </div>

              {/* Lista de Jugadores */}
              <div>
                <h3 style={{ margin: '0 0 8px 0', fontSize: 14 }}>Lista ({playersList.length})</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                  {playersList.map(p => (
                    <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: 'rgba(255,255,255,0.05)', padding: '6px 10px', borderRadius: 4 }}>
                      <span style={{ fontWeight: 'bold', color: p.id === socketRef.current?.id ? '#a5b4fc' : '#fff' }}>
                        {p.name} {p.id === socketRef.current?.id && '(Tú)'}
                      </span>
                      <span style={{ color: '#aaa', fontSize: 12 }}>Nivel {p.level} | {p.kills} Kills</span>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ── INVENTORY MODAL ── */}
      {showInventory && (
        <div className="modal-overlay" onClick={() => { setShowInventory(false); setSelectedSlot(null); setActiveTooltip(null); }}>
          <div className="inventory-outer-layout" onClick={(e) => e.stopPropagation()}>
            {/* VENTANA 1: INVENTARIO PRINCIPAL (Ancho fijo, nunca se deforma) */}
            <div
              className="modal-box inventory-main-modal"
              onClick={() => { setSelectedSlot(null); setActiveTooltip(null); }}
            >
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2>🎒 Equipo Actual</h2>
                  <button
                    className={`recipe-toggle-btn ${showRecipeBook ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowRecipeBook(prev => !prev);
                    }}
                    title={showRecipeBook ? 'Ocultar ventana de recetas' : 'Ver todas las recetas del juego'}
                  >
                    📖 Recetas {showRecipeBook ? '◀' : '▶'}
                  </button>
                </div>
                <span className="gold-display">
                  🪙 {playerStats.gold}
                  {selectedSlot && inventory[selectedSlot] && (() => {
                    const item = inventory[selectedSlot];
                    const basePrice = item.price ?? RESOURCE_SELL_PRICES[item.id] ?? 0;
                    const sellVal = Math.floor(basePrice * 0.5) * (item.amount || 1);
                    if (sellVal <= 0) return null;
                    return (
                      <span style={{ color: '#4ade80', fontSize: '14px', marginLeft: '8px' }}>
                        +{sellVal}g
                      </span>
                    );
                  })()}
                </span>
                <button className="modal-close" onClick={() => { setShowInventory(false); setActiveTooltip(null); setSelectedSlot(null); }}>✕</button>
              </div>
              <div className="modal-body">
                {/* ── STATS PANEL ── */}
                <div className="stats-panel">
                  <h3>📊 Stats Totales (Base + Equipo)</h3>
                  <div className="stats-grid">
                      <div className="stat-row"><span className="stat-label">⭐ Nivel</span><span className="stat-value">{playerStats.level}</span></div>
                      <div className="stat-row"><span className="stat-label">❤️ HP</span><span className="stat-value">
                        {Math.ceil(playerStats.hp)} / {playerStats.maxHp}
                        {playerStats.maxHp > playerStats.baseMaxHp && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseMaxHp}+{playerStats.maxHp - playerStats.baseMaxHp})</span>}
                      </span></div>
                      <div className="stat-row"><span className="stat-label">⚔️ Ataque</span><span className="stat-value">
                        {playerStats.attack}
                        {playerStats.attack > playerStats.baseAttack && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseAttack}+{playerStats.attack - playerStats.baseAttack})</span>}
                      </span></div>
                      <div className="stat-row"><span className="stat-label">🛡️ Defensa</span><span className="stat-value">
                        {playerStats.defense}
                        {playerStats.defense > playerStats.baseDefense && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseDefense}+{playerStats.defense - playerStats.baseDefense})</span>}
                      </span></div>
                      <div className="stat-row"><span className="stat-label">💨 Velocidad</span><span className="stat-value">
                        {playerStats.speed}
                        {playerStats.speed > playerStats.baseSpeed && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseSpeed}+{parseFloat((playerStats.speed - playerStats.baseSpeed).toFixed(2))})</span>}
                      </span></div>
                      <div className="stat-row"><span className="stat-label">🎯 Crit Chance</span><span className="stat-value">
                        {playerStats.critChance}%
                        {playerStats.critChance > playerStats.baseCritChance && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseCritChance}%+{parseFloat((playerStats.critChance - playerStats.baseCritChance).toFixed(1))}%)</span>}
                      </span></div>
                      <div className="stat-row"><span className="stat-label">💥 Crit Daño</span><span className="stat-value">
                        x{playerStats.critDamage}
                        {playerStats.critDamage > playerStats.baseCritDamage && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>(x{playerStats.baseCritDamage}+{parseFloat((playerStats.critDamage - playerStats.baseCritDamage).toFixed(2))})</span>}
                      </span></div>
                    </div>
                  {/* XP Bar */}
                  <div className="stats-exp-section">
                    <div className="stats-exp-label">
                      <span>✨ Experiencia</span>
                      <span>{playerStats.exp} / {playerStats.expToNext} EXP</span>
                    </div>
                    <div className="stats-exp-bar-bg">
                      <div className="stats-exp-bar-fill" style={{ width: Math.min(100, (playerStats.exp / playerStats.expToNext) * 100) + '%' }}></div>
                    </div>
                  </div>
                </div>
                <div className="inventory-panels-container">
                  <div className="inventory-left-panel">
                    <h3 style={{ color: '#a78bfa', fontSize: '14px', marginTop: '14px', borderBottom: '1px solid rgba(167,139,250,0.3)', paddingBottom: '5px' }}>🎒 Equipo</h3>
                    <div className="equipment-grid">
                      {renderSlot('helmet', '⛑️ Casco', 'eq-helmet')}
                      {renderSlot('amulet', '🧿 Amuleto', 'eq-amulet')}
                      {renderSlot('weapon', '⚔️ Arma', 'eq-weapon')}
                      {renderSlot('chestplate', '🛡️ Pecho', 'eq-chestplate')}
                      {renderSlot('ring1', '💍 Anillo 1', 'eq-ring1')}
                      {renderSlot('ring2', '💍 Anillo 2', 'eq-ring2')}
                      {renderSlot('orb', '🔮 Orbe', 'eq-orb')}
                    </div>
                  </div>

                  <div className="inventory-right-panel">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '14px', borderBottom: '1px solid rgba(52,211,153,0.3)', paddingBottom: '5px' }}>
                      <h3 style={{ color: '#34d399', fontSize: '14px', margin: 0 }}>🎒 Mochila</h3>
                      <button
                        onClick={() => socketRef.current?.emit('sellAll')}
                        style={{
                          fontSize: '10px', fontWeight: 'bold', padding: '3px 8px',
                          background: 'linear-gradient(135deg, rgba(52,211,153,0.15), rgba(52,211,153,0.05))',
                          border: '1px solid rgba(52,211,153,0.5)', borderRadius: '6px',
                          color: '#34d399', cursor: 'pointer', transition: 'all 0.2s',
                          letterSpacing: '0.3px',
                        }}
                        onMouseEnter={e => { e.target.style.background = 'rgba(52,211,153,0.25)'; e.target.style.boxShadow = '0 0 8px rgba(52,211,153,0.3)'; }}
                        onMouseLeave={e => { e.target.style.background = 'linear-gradient(135deg, rgba(52,211,153,0.15), rgba(52,211,153,0.05))'; e.target.style.boxShadow = 'none'; }}
                      >
                        💰 Vender todo
                      </button>
                    </div>
                    <div className="backpack-grid">
                      {Array.from({length: 20}).map((_, i) => renderSlot(`inv${i}`, `${i+1}`))}
                    </div>
                  </div>

                  <div className="inventory-crafting-panel">
                    <h3 style={{ color: '#fbbf24', fontSize: '14px', marginTop: '14px', borderBottom: '1px solid rgba(251,191,36,0.3)', paddingBottom: '5px', textAlign: 'center' }}>🛠️ Crafting</h3>

                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                      <div className="crafting-grid">
                        {Array.from({length: 4}).map((_, i) => renderSlot(`craft${i}`, `C${i+1}`))}
                      </div>

                      {(() => {
                        const cSlots = ['craft0', 'craft1', 'craft2', 'craft3'];
                        const cItems = cSlots.map(s => inventory[s]).filter(Boolean);
                        const hasEss = cItems.some(it => it.id === 'essence');
                        const hasSup = cItems.some(it => it.id === 'superior_essence');
                        let reqGold = 0;
                        if (hasSup) reqGold = 3000;
                        else if (hasEss) reqGold = 1000;
                        const currentGold = playerStats?.gold || 0;
                        const hasGold = currentGold >= reqGold;

                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                            <button
                              className={`craft-btn ${isCrafting ? 'crafting' : ''}`}
                              disabled={isCrafting || (reqGold > 0 && !hasGold)}
                              style={reqGold > 0 && !hasGold ? { opacity: 0.65, cursor: 'not-allowed', filter: 'grayscale(0.5)' } : {}}
                              onClick={() => {
                                if (reqGold > 0 && !hasGold) {
                                  addNotification(`❌ Necesitas ${reqGold.toLocaleString()}g 🪙 para craftear con esencias (tienes ${currentGold.toLocaleString()}g).`, 'error');
                                  return;
                                }
                                setIsCrafting(true);
                                setCraftResultItem(null);
                                socketRef.current?.emit('craftRequest');
                                setTimeout(() => setIsCrafting(false), 2000);
                              }}
                            >
                              ⚒️ CRAFT
                            </button>
                            {reqGold > 0 && (
                              <div style={{
                                fontSize: '10px',
                                fontWeight: 'bold',
                                color: hasGold ? '#fbbf24' : '#ef4444',
                                textAlign: 'center',
                                background: 'rgba(0,0,0,0.5)',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                border: `1px solid ${hasGold ? 'rgba(251,191,36,0.4)' : 'rgba(239,68,68,0.5)'}`,
                                whiteSpace: 'nowrap'
                              }}>
                                🪙 {reqGold.toLocaleString()}g
                                {!hasGold && <span style={{ display: 'block', fontSize: '9px', color: '#f87171' }}>Falta oro</span>}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Sell drop-zone */}
                    <div
                      className={`sell-drop-zone${(selectedSlot && inventory[selectedSlot]) ? ' sell-ready' : ''}`}
                      onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('sell-drag-over'); }}
                      onDragLeave={(e) => { e.currentTarget.classList.remove('sell-drag-over'); }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.currentTarget.classList.remove('sell-drag-over');
                        const source = e.dataTransfer.getData('text/plain');
                        if (source && inventory[source]) {
                          sellItem(source);
                          setSelectedSlot(null);
                        }
                      }}
                      onClick={() => {
                        if (selectedSlot && inventory[selectedSlot]) {
                          sellItem(selectedSlot);
                          setSelectedSlot(null);
                        }
                      }}
                    >
                      <span style={{ fontSize: '20px' }}>🪙</span>
                      <span style={{ fontSize: '10px', color: (selectedSlot && inventory[selectedSlot]) ? '#fbbf24' : '#888', marginTop: '2px' }}>Vender</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Pestaña / Flecha justo en el borde derecho del inventario */}
              <button
                className={`recipe-edge-toggle-tab ${showRecipeBook ? 'open' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowRecipeBook(prev => !prev);
                }}
                title={showRecipeBook ? 'Cerrar recetario' : 'Abrir recetario al costado'}
              >
                <span style={{ fontSize: '13px' }}>📖</span>
                <span style={{ fontSize: '11px', fontWeight: 'bold' }}>{showRecipeBook ? '◀' : '▶'}</span>
              </button>
            </div>

            {/* VENTANA 2: RECETARIO AL COSTADO (Hoja aparte) */}
            {showRecipeBook && (
              <div className="recipe-side-sheet" onClick={(e) => e.stopPropagation()}>
                <div className="recipe-side-sheet-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '17px' }}>📖</span>
                    <h3 style={{ margin: 0, fontSize: '14px', color: '#fbbf24', fontWeight: 'bold' }}>Recetas del Juego</h3>
                  </div>
                  <button
                    className="modal-close"
                    style={{ padding: '2px 8px', fontSize: '13px', borderRadius: '4px' }}
                    onClick={() => setShowRecipeBook(false)}
                    title="Cerrar ventana de recetas"
                  >
                    ✕
                  </button>
                </div>

                <div className="recipe-side-sheet-body">
                  <div className="recipes-list">
                    {CRAFT_RECIPES_CATALOG.map((rec) => {
                      const canCraft = Object.entries(rec.requirements).every(
                        ([matId, qty]) => (resourceCounts[matId] || 0) >= qty
                      ) && (!rec.goldCost || (playerStats?.gold || 0) >= rec.goldCost);

                      return (
                        <div
                          key={rec.key}
                          className={`recipe-card ${canCraft ? 'craftable' : 'not-craftable'}`}
                          onClick={() => {
                            if (canCraft) {
                              socketRef.current?.emit('fillCraftRecipe', { recipeKey: rec.key });
                            } else {
                              const missing = [];
                              for (const [mId, q] of Object.entries(rec.requirements)) {
                                const cur = resourceCounts[mId] || 0;
                                if (cur < q) missing.push(`${q - cur}x ${renderResourceName(mId)}`);
                              }
                              if (rec.goldCost && (playerStats?.gold || 0) < rec.goldCost) {
                                missing.push(`${rec.goldCost - (playerStats?.gold || 0)}g 🪙`);
                              }
                              addNotification(`Faltan materiales para ${rec.name}: ${missing.join(', ')}`, 'error');
                            }
                          }}
                        >
                          <div className="recipe-card-top">
                            <span style={{ fontSize: '18px' }}>{rec.icon}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {rec.name}
                              </div>
                              <div style={{ fontSize: '9px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {rec.category} • {rec.description}
                              </div>
                            </div>
                            <span className={`recipe-status-pill ${canCraft ? 'ready' : 'missing'}`}>
                              {canCraft ? 'Listo' : 'Falta'}
                            </span>
                          </div>

                          <div className="recipe-ingredients">
                            {Object.entries(rec.requirements).map(([matId, reqQty]) => {
                              const current = resourceCounts[matId] || 0;
                              const hasEnough = current >= reqQty;
                              return (
                                <span
                                  key={matId}
                                  className={`ingredient-badge ${hasEnough ? 'has-enough' : 'lacking'}`}
                                >
                                  {renderResourceIcon(matId)} {renderResourceName(matId)} {current}/{reqQty}
                                </span>
                              );
                            })}
                            {rec.goldCost && (
                              <span className={`ingredient-badge ${(playerStats?.gold || 0) >= rec.goldCost ? 'has-enough' : 'lacking'}`}>
                                🪙 {rec.goldCost}g
                              </span>
                            )}
                          </div>

                          {canCraft && (
                            <div className="recipe-action-hint">
                              📥 Clic para colocar en mesa
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Guía informativa de reforja */}
                    <div className="recipe-info-card">
                      <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#c084fc', marginBottom: '2px' }}>
                        🔮 Reforja y Esencias
                      </div>
                      <div style={{ fontSize: '9px', color: '#cbd5e1', lineHeight: '1.3' }}>
                        Coloca cualquier objeto de equipo en la mesa junto a ✨ Esencias Comunes (extra tiradas de stats) o 💎 Esencias Superiores (aumenta probabilidad de rareza hasta legendario).
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── CHAT GLOBAL ── */}
      <div
        id="chat-panel"
        style={{
          position: 'fixed', bottom: 8, left: 8,
          width: 280, zIndex: 50,
          fontFamily: 'Inter, sans-serif',
          userSelect: chatFocused ? 'text' : 'none',
        }}
      >
        {/* Messages */}
        <div style={{
          maxHeight: 130, overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: 2,
          marginBottom: 4,
          padding: '4px 6px',
          background: (showChatMsgs || chatFocused) ? 'rgba(0,0,0,0.45)' : 'transparent',
          borderRadius: 6,
          opacity: (showChatMsgs || chatFocused) ? 1 : 0,
          transition: 'opacity 0.3s ease',
          pointerEvents: (showChatMsgs || chatFocused) ? 'auto' : 'none'
        }} ref={chatEndRef}>
          {chatMessages.map((m, i) => (
            <div key={i} style={{ fontSize: 12, color: '#e2e8f0', lineHeight: '1.4' }}>
              <span style={{ color: '#a5b4fc', fontWeight: 700 }}>{m.name}: </span>
              <span>{m.text}</span>
            </div>
          ))}
        </div>
        {/* Input */}
        <div style={{ display: 'flex', gap: 4, opacity: chatFocused ? 1 : 0.6, transition: 'opacity 0.2s ease' }}>
          <input
            id="chat-input"
            type="text"
            placeholder="Presioná T para chatear..."
            value={chatInput}
            onFocus={() => {
              setChatFocused(true);
              setShowChatMsgs(true);
              clearTimeout(chatHideTimer.current);
            }}
            onBlur={() => {
              setChatFocused(false);
              chatHideTimer.current = setTimeout(() => setShowChatMsgs(false), 7000);
            }}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && chatInput.trim()) {
                socketRef.current?.emit('chat', { text: chatInput.trim() });
                setChatInput('');
                e.target.blur();
              }
              if (e.key === 'Escape') { e.target.blur(); }
            }}
            style={{
              flex: 1, padding: '4px 8px', borderRadius: 5,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(15,15,30,0.85)', color: '#fff',
              fontSize: 12, outline: 'none',
            }}
          />
          <button
            onClick={() => {
              if (chatInput.trim()) {
                socketRef.current?.emit('chat', { text: chatInput.trim() });
                setChatInput('');
                document.getElementById('chat-input')?.blur();
              }
            }}
            style={{
              padding: '4px 10px', borderRadius: 5, border: 'none',
              background: '#4f46e5', color: '#fff', fontSize: 12,
              cursor: 'pointer', fontWeight: 700,
            }}
          >↩</button>
        </div>
      </div>

      {/* ── CHAT GLOBAL / TOOLTIP ── */}
      <FloatingItemTooltip activeTooltip={activeTooltip} inventory={inventory} />

      {/* ── ORB LEVEL UP MODAL ── */}
      {orbLevelUpData && (() => {
        const isAscended = !!(orbLevelUpData.isAscended || orbLevelUpData.level === 6);
        const accentColor = isAscended ? '#fbbf24' : (orbLevelUpData.orbColor || '#a855f7');
        return (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: isAscended ? 'rgba(8, 6, 18, 0.90)' : 'rgba(0,0,0,0.85)',
          backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 100000,
          animation: 'fadeIn 0.3s ease-out'
        }}>
          <div style={{
            background: isAscended
              ? 'linear-gradient(145deg, #1f1638 0%, #0f172a 55%, #23180c 100%)'
              : 'linear-gradient(135deg, #1e293b, #0f172a)',
            padding: '30px', borderRadius: '16px',
            border: `2px solid ${accentColor}`,
            width: '90%', maxWidth: isAscended ? '680px' : '600px',
            boxShadow: isAscended
              ? '0 0 42px rgba(251, 191, 36, 0.45), 0 0 80px rgba(168, 85, 247, 0.25)'
              : `0 0 40px ${accentColor}40`,
            textAlign: 'center', color: '#fff',
            animation: isAscended
              ? 'ascended-modal-in 0.45s cubic-bezier(0.22, 1, 0.36, 1), ascended-border-glow 2.4s ease-in-out infinite'
              : undefined
          }}>
            {isAscended && (
              <div style={{
                display: 'inline-block',
                padding: '4px 16px',
                marginBottom: '12px',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, rgba(251,191,36,0.22), rgba(245,158,11,0.32), rgba(251,191,36,0.22))',
                border: '1px solid rgba(251,191,36,0.75)',
                color: '#fde68a',
                fontSize: '12px',
                fontWeight: 'bold',
                letterSpacing: '2.5px',
                textTransform: 'uppercase',
                boxShadow: '0 0 16px rgba(251,191,36,0.35)'
              }}>
                ✨ ASCENDED ✨
              </div>
            )}
            <h2 style={{
              fontSize: isAscended ? '30px' : '28px',
              marginBottom: '10px',
              color: isAscended ? '#fef3c7' : '#fff',
              textShadow: isAscended
                ? '0 0 16px rgba(251, 191, 36, 0.75)'
                : `0 0 10px ${accentColor}`
            }}>
              ¡{orbLevelUpData.orbName || 'Tu Orbe'} subió {orbLevelUpData.level ? `a Nivel ${orbLevelUpData.level}` : 'de nivel'}!
            </h2>
            <p style={{ color: isAscended ? '#fde68a' : '#cbd5e1', marginBottom: '24px', fontSize: '15px' }}>
              {isAscended
                ? 'Tu orbe alcanzó el rango ASCENDED. Elige una Mega Stat permanente.'
                : 'Elige una mejora para tu orbe. Esta decisión es permanente.'}
              {orbLevelUpData.pendingCount > 1 && (
                <span style={{ display: 'block', marginTop: '6px', color: accentColor, fontWeight: 'bold', fontSize: '14px' }}>
                  Tienes {orbLevelUpData.pendingCount} mejoras pendientes por elegir
                </span>
              )}
            </p>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '15px' }}>
              {orbLevelUpData.choices && orbLevelUpData.choices.map((choice, idx) => {
                const isMegaCard = isAscended || choice.isAscended || choice.id?.endsWith('_mega');
                return (
                <div 
                  key={choice.id || idx}
                  onClick={() => {
                    const chosenId = choice.id;
                    setOrbLevelUpData(null);
                    socketRef.current?.emit('orbUpgradeChoice', { choiceId: chosenId });
                  }}
                  style={{
                    background: isMegaCard
                      ? 'linear-gradient(160deg, rgba(251, 191, 36, 0.14), rgba(168, 85, 247, 0.10))'
                      : 'rgba(255,255,255,0.05)',
                    border: isMegaCard
                      ? '1.5px solid rgba(251, 191, 36, 0.55)'
                      : '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '12px',
                    padding: '20px 15px',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = isMegaCard
                      ? 'linear-gradient(160deg, rgba(251, 191, 36, 0.24), rgba(168, 85, 247, 0.18))'
                      : 'rgba(255,255,255,0.1)';
                    e.currentTarget.style.transform = 'translateY(-4px) scale(1.02)';
                    e.currentTarget.style.borderColor = accentColor;
                    e.currentTarget.style.boxShadow = isMegaCard
                      ? '0 8px 24px rgba(251, 191, 36, 0.45)'
                      : `0 5px 15px ${accentColor}40`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = isMegaCard
                      ? 'linear-gradient(160deg, rgba(251, 191, 36, 0.14), rgba(168, 85, 247, 0.10))'
                      : 'rgba(255,255,255,0.05)';
                    e.currentTarget.style.transform = 'translateY(0) scale(1)';
                    e.currentTarget.style.borderColor = isMegaCard
                      ? 'rgba(251, 191, 36, 0.55)'
                      : 'rgba(255,255,255,0.1)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  <div style={{ 
                    fontSize: isMegaCard ? '36px' : '32px', marginBottom: '10px',
                    textShadow: isMegaCard
                      ? '0 0 18px rgba(251, 191, 36, 0.85)'
                      : (choice.id.startsWith('skill_') ? `0 0 15px ${accentColor}` : 'none')
                  }}>
                    {choice.icon || (choice.id.startsWith('skill_') ? '🌟' : '📈')}
                  </div>
                  <h3 style={{
                    fontSize: '17px', marginBottom: '6px',
                    color: isMegaCard ? '#fef3c7' : (choice.id.startsWith('skill_') ? accentColor : '#fff')
                  }}>
                    {choice.label}
                  </h3>
                  {choice.bonusText && (
                    <span style={{
                      display: 'inline-block',
                      padding: '2px 10px',
                      marginBottom: '8px',
                      borderRadius: '999px',
                      background: 'rgba(251, 191, 36, 0.22)',
                      border: '1px solid rgba(251, 191, 36, 0.65)',
                      color: '#fbbf24',
                      fontSize: '13px',
                      fontWeight: 'bold'
                    }}>
                      {choice.bonusText}
                    </span>
                  )}
                  <p style={{ fontSize: '13px', color: isMegaCard ? '#e2e8f0' : '#94a3b8', margin: 0, lineHeight: 1.4 }}>
                    {choice.description}
                  </p>
                </div>
                );
              })}
            </div>

            <button
              onClick={() => setOrbLevelUpData(null)}
              style={{
                marginTop: '22px',
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.18)',
                borderRadius: '8px',
                padding: '10px 20px',
                color: '#cbd5e1',
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.12)';
                e.currentTarget.style.color = '#fff';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
                e.currentTarget.style.color = '#cbd5e1';
              }}
            >
              ⏳ Elegir en el próximo nivel (Saltar)
            </button>
          </div>
        </div>
        );
      })()}

      {/* MODAL EXCLUSIVO DE DESBLOQUEO GOD TIER (NIVEL 7) */}
      {orbGodUnlockData && orbGodUnlockData.skill && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(5, 3, 16, 0.92)',
          display: 'flex', justifyContent: 'center', alignItems: 'center',
          zIndex: 99999, backdropFilter: 'blur(8px)'
        }}>
          <div style={{
            background: 'linear-gradient(155deg, #1b0a2e 0%, #0f172a 55%, #231405 100%)',
            border: `2.5px solid ${orbGodUnlockData.skill.color || '#a855f7'}`,
            borderRadius: '20px',
            padding: '32px',
            width: '90%', maxWidth: '520px',
            textAlign: 'center',
            animation: 'god-tier-modal-in 0.55s cubic-bezier(0.22, 1, 0.36, 1), god-tier-border-glow 2.2s ease-in-out infinite'
          }}>
            <div style={{
              display: 'inline-block',
              padding: '5px 16px',
              borderRadius: '999px',
              background: 'linear-gradient(90deg, #a855f7, #fbbf24, #38bdf8)',
              color: '#090d16',
              fontSize: '12px',
              fontWeight: '900',
              letterSpacing: '2px',
              textTransform: 'uppercase',
              marginBottom: '14px'
            }}>
              👑 GOD TIER — NIVEL MÁXIMO (7/7) 👑
            </div>
            <div style={{ fontSize: '54px', marginBottom: '10px' }}>
              {orbGodUnlockData.skill.icon}
            </div>
            <h2 style={{
              margin: '0 0 6px 0',
              fontSize: '28px',
              fontWeight: '900',
              color: '#fef08a',
              textShadow: `0 0 18px ${orbGodUnlockData.skill.color || '#a855f7'}`
            }}>
              {orbGodUnlockData.skill.name}
            </h2>
            <div style={{
              fontSize: '12px',
              fontWeight: 'bold',
              color: orbGodUnlockData.skill.color || '#e879f9',
              letterSpacing: '1px',
              textTransform: 'uppercase',
              marginBottom: '14px'
            }}>
              {orbGodUnlockData.orbName} • Elemento {orbGodUnlockData.skill.element}
            </div>
            <p style={{
              color: '#e2e8f0',
              fontSize: '14px',
              lineHeight: 1.55,
              margin: '0 0 18px 0'
            }}>
              {orbGodUnlockData.skill.description}
            </p>
            <div style={{
              fontSize: '12px',
              color: '#cbd5e1',
              background: 'rgba(255,255,255,0.06)',
              borderRadius: '10px',
              padding: '10px 14px',
              marginBottom: '22px'
            }}>
              Se activa <strong style={{ color: '#fde047' }}>automáticamente</strong> cada <strong style={{ color: '#fde047' }}>5 segundos</strong> (o con <strong style={{ color: '#fde047' }}>[Q]</strong>).
            </div>
            <button
              onClick={() => setOrbGodUnlockData(null)}
              style={{
                background: 'linear-gradient(90deg, #a855f7, #ec4899)',
                border: 'none',
                borderRadius: '10px',
                padding: '12px 28px',
                color: '#fff',
                fontSize: '15px',
                fontWeight: 'bold',
                cursor: 'pointer',
                boxShadow: '0 4px 18px rgba(168, 85, 247, 0.5)'
              }}
            >
              ⚡ ¡Entendido!
            </button>
          </div>
        </div>
      )}
    </div> // end game-wrapper playing
      )}
    </div>
  );
}
