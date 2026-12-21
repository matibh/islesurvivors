import * as THREE from 'three';

// 10 Tonos de Piel (desde muy clara hasta muy oscura / ébano)
export const SKIN_PALETTES = [
  { id: 'pale', name: 'Porcelana', base: '#fce5d4', shadow: '#e5c2ab' },
  { id: 'light', name: 'Clara Cálida', base: '#f7d3b7', shadow: '#dbae8f' },
  { id: 'peach', name: 'Melocotón', base: '#f3c49d', shadow: '#d69e77' },
  { id: 'tan', name: 'Bronceada', base: '#e4a77b', shadow: '#c48559' },
  { id: 'olive', name: 'Oliva Cálida', base: '#cf9466', shadow: '#b07245' },
  { id: 'honey', name: 'Miel / Dorada', base: '#b97a48', shadow: '#965a29' },
  { id: 'caramel', name: 'Caramelo', base: '#9c5c2d', shadow: '#7a3e15' },
  { id: 'chestnut', name: 'Castaña', base: '#80451f', shadow: '#612f0e' },
  { id: 'espresso', name: 'Morena Profunda', base: '#5c2d13', shadow: '#421d09' },
  { id: 'ebony', name: 'Ébano Intenso', base: '#3b1c0b', shadow: '#240f04' },
];

// 10 Colores de Vestimenta (camisa, trim/detalles y pantalones)
export const CLOTHES_PALETTES = [
  { id: 'navy', name: 'Azul Policía', shirt: '#1e3a8a', trim: '#3b82f6', pants: '#0f172a' },
  { id: 'forest', name: 'Verde Táctico', shirt: '#15803d', trim: '#22c55e', pants: '#14532d' },
  { id: 'crimson', name: 'Rojo Guardia', shirt: '#b91c1c', trim: '#ef4444', pants: '#450a0a' },
  { id: 'stealth', name: 'Negro Operaciones', shirt: '#27272a', trim: '#52525b', pants: '#09090b' },
  { id: 'royal', name: 'Morado Arcano', shirt: '#7e22ce', trim: '#a855f7', pants: '#3b0764' },
  { id: 'sunset', name: 'Naranja Rescate', shirt: '#ea580c', trim: '#fb923c', pants: '#7c2d12' },
  { id: 'leather', name: 'Cuero Montañés', shirt: '#854d0e', trim: '#d97706', pants: '#451a03' },
  { id: 'arctic', name: 'Turquesa Glaciar', shirt: '#0e7490', trim: '#06b6d4', pants: '#164e63' },
  { id: 'gold', name: 'Dorado de Honor', shirt: '#ca8a04', trim: '#facc15', pants: '#713f12' },
  { id: 'urban', name: 'Gris Urbano', shirt: '#cbd5e1', trim: '#f8fafc', pants: '#334155' },
];

export function getSkinPalette(indexOrId = 0) {
  if (typeof indexOrId === 'number') {
    const idx = Math.abs(Math.floor(indexOrId)) % SKIN_PALETTES.length;
    return SKIN_PALETTES[idx];
  }
  return SKIN_PALETTES.find(p => p.id === indexOrId) || SKIN_PALETTES[0];
}

export function getClothesPalette(indexOrId = 0) {
  if (typeof indexOrId === 'number') {
    const idx = Math.abs(Math.floor(indexOrId)) % CLOTHES_PALETTES.length;
    return CLOTHES_PALETTES[idx];
  }
  return CLOTHES_PALETTES.find(p => p.id === indexOrId) || CLOTHES_PALETTES[0];
}
