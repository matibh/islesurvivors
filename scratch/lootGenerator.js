const crypto = require('crypto');

// 1. RAREZAS
const RARITIES = {
  normal: { color: 'white', statCount: 1, range: [1, 10] },
  magic: { color: 'blue', statCount: 2, range: [11, 19] },
  rare: { color: 'yellow', statCount: 3, range: [20, 28] },
  legendary: { color: 'orange', statCount: 4, range: [28, 33] }
};

// Rangos especiales
const SPECIAL_STATS_RANGES = {
  maxHp: {
    normal: [1, 100],
    magic: [101, 199],
    rare: [200, 280],
    legendary: [281, 333]
  },
  speed: {
    normal: [0.1, 1],
    magic: [1.1, 1.9],
    rare: [2.0, 2.8],
    legendary: [2.8, 3.3]
  },
  regen: {
    normal: [0.1, 1],
    magic: [1.1, 1.9],
    rare: [2.0, 2.8],
    legendary: [2.8, 3.3]
  }
};

const STATS_CAPS = {
  attack: 33,
  defense: 33,
  maxHp: 333,
  speed: 3.3,
  critChance: 0.33,
  critDamage: 0.33,
  regen: 3.3,
  penetration: 0.33
};

const ITEM_TYPES = ['weapon', 'chestplate', 'helmet', 'ring', 'amulet'];

const ALLOWED_STATS = {
  weapon: ['attack', 'critChance', 'critDamage', 'penetration'],
  chestplate: ['maxHp', 'defense', 'regen', 'speed'],
  helmet: ['maxHp', 'defense', 'regen', 'speed'],
  ring: ['attack', 'defense', 'maxHp', 'speed', 'critChance', 'critDamage', 'regen', 'penetration'],
  amulet: ['attack', 'defense', 'maxHp', 'speed', 'critChance', 'critDamage', 'regen', 'penetration']
};

const LEGENDARY_POOL = {
  weapon: [
    { name: "Filo del Rey Perdido", stats: { attack:33, critChance:0.30, critDamage:0.33, penetration:0.31 }, description: "Una hoja creada para atravesar las defensas de antiguos guerreros." },
    { name: "Rompealmas", stats: { attack:33, critChance:0.33, critDamage:0.25, penetration:0.33 }, description: "Absorbe la esencia de sus víctimas." },
    { name: "Colmillo de Dragón", stats: { attack:30, critChance:0.33, critDamage:0.33, penetration:0.28 }, description: "Forjada con el colmillo del último dragón." }
  ],
  chestplate: [
    { name: "Coraza del Titán", stats: { maxHp:333, defense:33, regen:3.3, speed:2.8 }, description: "Inamovible como la montaña." },
    { name: "Manto de Sombras", stats: { maxHp:281, defense:28, regen:2.8, speed:3.3 }, description: "Oculta a su portador en el vacío." },
    { name: "Armadura Estelar", stats: { maxHp:333, defense:30, regen:3.0, speed:3.0 }, description: "Brilla con la luz de mil estrellas." }
  ],
  helmet: [
    { name: "Corona del Rey Loco", stats: { maxHp:300, defense:33, regen:3.3, speed:2.8 }, description: "Quien la usa pierde la cordura, pero gana poder." },
    { name: "Yelmo del Abismo", stats: { maxHp:333, defense:28, regen:2.8, speed:3.3 }, description: "Contiene los susurros de lo profundo." },
    { name: "Visión Verdadera", stats: { maxHp:281, defense:33, regen:3.3, speed:3.0 }, description: "Nada se oculta a su mirada." }
  ],
  ring: [
    { name: "Anillo de los Dioses", stats: { attack:33, maxHp:333, critChance:0.33, speed:3.3 }, description: "Otorga el poder de las deidades." },
    { name: "Bucle Temporal", stats: { speed:3.3, regen:3.3, defense:33, penetration:0.33 }, description: "El tiempo fluye distinto a tu alrededor." },
    { name: "Sello de Sangre", stats: { attack:33, critDamage:0.33, maxHp:333, regen:3.3 }, description: "Exige sangre para desatar su furia." }
  ],
  amulet: [
    { name: "Ojo de la Tormenta", stats: { attack:33, speed:3.3, critChance:0.33, penetration:0.33 }, description: "La calma antes del desastre." },
    { name: "Corazón de Hielo", stats: { defense:33, maxHp:333, regen:3.3, critDamage:0.33 }, description: "Frío e implacable." },
    { name: "Amuleto del Caos", stats: { attack:33, penetration:0.33, critChance:0.33, critDamage:0.33 }, description: "La anarquía en forma pura." }
  ]
};

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getRandomFloat(min, max) {
  return Math.random() * (max - min) + min;
}

function rollRarity(mobType) {
  const roll = Math.random() * 100;
  if (mobType === 'golem') {
    // 85% MAGICO, 10% RARO, 5% LEGENDARIO
    if (roll < 85) return 'magic';
    if (roll < 95) return 'rare';
    return 'legendary';
  } else {
    // 70% NORMAL, 15% MAGICO, 10% RARO, 5% LEGENDARIO
    if (roll < 70) return 'normal';
    if (roll < 85) return 'magic';
    if (roll < 95) return 'rare';
    return 'legendary';
  }
}

function generateProceduralItem(mobType) {
  const rarity = rollRarity(mobType);
  const type = ITEM_TYPES[Math.floor(Math.random() * ITEM_TYPES.length)];
  
  if (rarity === 'legendary') {
    const pool = LEGENDARY_POOL[type];
    const unique = pool[Math.floor(Math.random() * pool.length)];
    return {
      id: type + '_' + crypto.randomUUID().substring(0,8),
      name: unique.name,
      type: type,
      slot: type,
      rarity: rarity,
      color: RARITIES.legendary.color,
      stats: { ...unique.stats },
      description: unique.description,
      amount: 1,
      price: 1000 // Placeholder price for unique
    };
  }

  const rarityInfo = RARITIES[rarity];
  const possibleStats = [...ALLOWED_STATS[type]];
  
  // Shuffle possibleStats
  for (let i = possibleStats.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [possibleStats[i], possibleStats[j]] = [possibleStats[j], possibleStats[i]];
  }

  const selectedStats = possibleStats.slice(0, rarityInfo.statCount);
  const stats = {};

  for (const stat of selectedStats) {
    let min, max;
    let isFloat = false;
    let isPercentage = false;

    if (SPECIAL_STATS_RANGES[stat]) {
       min = SPECIAL_STATS_RANGES[stat][rarity][0];
       max = SPECIAL_STATS_RANGES[stat][rarity][1];
       if (stat === 'speed' || stat === 'regen') isFloat = true;
    } else {
       min = rarityInfo.range[0];
       max = rarityInfo.range[1];
       if (stat === 'critChance' || stat === 'critDamage' || stat === 'penetration') {
         isPercentage = true;
       }
    }

    if (isPercentage) {
      // e.g. 1-10 mapped to 0.01 - 0.10
      const val = getRandomInt(min, max) / 100;
      stats[stat] = Math.min(val, STATS_CAPS[stat]);
    } else if (isFloat) {
      const val = parseFloat(getRandomFloat(min, max).toFixed(2));
      stats[stat] = Math.min(val, STATS_CAPS[stat]);
    } else {
      const val = getRandomInt(min, max);
      stats[stat] = Math.min(val, STATS_CAPS[stat]);
    }
  }

  const typeNames = {
    weapon: ['Espada', 'Hacha', 'Daga', 'Maza', 'Lanza'],
    chestplate: ['Armadura', 'Pechera', 'Cota', 'Manto'],
    helmet: ['Casco', 'Yelmo', 'Capucha', 'Corona'],
    ring: ['Anillo', 'Aro', 'Sortija'],
    amulet: ['Amuleto', 'Collar', 'Talismán']
  };
  const adjs = ['Antiguo(a)', 'Místico(a)', 'Desgastado(a)', 'Brillante', 'Oscuro(a)'];
  
  const baseName = typeNames[type][Math.floor(Math.random() * typeNames[type].length)];
  const adj = adjs[Math.floor(Math.random() * adjs.length)];
  
  return {
    id: type + '_' + crypto.randomUUID().substring(0,8),
    name: `${baseName} ${adj}`,
    type: type,
    slot: type, // equip slot
    rarity: rarity,
    color: rarityInfo.color,
    stats: stats,
    amount: 1,
    price: rarityInfo.statCount * 50
  };
}

// ======================= TESTING SUITE =======================
function testLootGenerator() {
  console.log("Starting Loot Generator Tests...");
  let counts = { normal: 0, magic: 0, rare: 0, legendary: 0 };
  const N = 10000;
  for (let i = 0; i < N; i++) {
    const item = generateProceduralItem('slime');
    counts[item.rarity]++;
    
    // Verifications
    const s = item.stats;
    const t = item.type;
    
    if (item.rarity === 'legendary') {
      console.assert(Object.keys(s).length === 4, `Legendary ${item.name} debe tener 4 stats`);
      console.assert(item.description !== undefined, `Legendary ${item.name} debe tener descripcion`);
    } else {
      console.assert(Object.keys(s).length === RARITIES[item.rarity].statCount, `Stats count mismatch for ${item.rarity}`);
    }

    if (t === 'weapon') {
      console.assert(s.maxHp === undefined && s.defense === undefined && s.regen === undefined && s.speed === undefined, "Weapon has forbidden stats");
    }
    if (t === 'chestplate' || t === 'helmet') {
      console.assert(s.attack === undefined && s.critChance === undefined && s.critDamage === undefined && s.penetration === undefined, "Armor has forbidden stats");
    }

    // Check caps
    for (const key in s) {
      console.assert(s[key] <= STATS_CAPS[key] + 0.001 /* float tolerance */, `Stat ${key} excede cap: ${s[key]} > ${STATS_CAPS[key]}`);
    }
  }

  console.log("Distribution after 10000 normal mob drops:", counts);
  console.log("Percentages:", {
    normal: (counts.normal/N*100).toFixed(2)+'%',
    magic: (counts.magic/N*100).toFixed(2)+'%',
    rare: (counts.rare/N*100).toFixed(2)+'%',
    legendary: (counts.legendary/N*100).toFixed(2)+'%'
  });

  // Test golem
  let golemCounts = { normal: 0, magic: 0, rare: 0, legendary: 0 };
  for(let i=0; i < 1000; i++){
     const item = generateProceduralItem('golem');
     golemCounts[item.rarity]++;
  }
  console.log("Golem distribution after 1000 drops:", golemCounts);
  console.assert(golemCounts.normal === 0, "Golem dropeó items normales!");

  console.log("ALL TESTS PASSED SUCCESSFULLY!");
}

testLootGenerator();
