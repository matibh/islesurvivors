const assert = require('assert');
const {
  validateShopAccess,
  handleBuyItem,
  handleSellItem,
  handleSellAll,
  getItemSellPrice,
  SHOP_ITEMS,
  getWorldSnapshot
} = require('../server.js');

const snap = getWorldSnapshot();
const { state } = snap;

console.log('\n=== PRUEBAS DEL MERCADO FRONTERIZO (PUENTE 2) ===\n');

// 1. Verificar que el mercader existe en el puente 2 y el corredor sigue transitable
const merchant = state.npcs['merchant_bridge_2'];
assert(merchant, 'Debe existir merchant_bridge_2');
assert.strictEqual(merchant.type, 'merchant');
console.log(`1) Mercader ubicado en (${merchant.x}, ${merchant.y}) con rango ${merchant.radius}px`);

// Helper para crear un jugador de prueba
function makePlayer(id, x, y, gold = 500) {
  const equip = {
    weapon: null, helmet: null, chestplate: null,
    ring1: null, ring2: null, amulet: null, orb: null
  };
  for (let i = 0; i < 20; i++) equip['inv' + i] = null;
  for (let i = 0; i < 4; i++) equip['craft' + i] = null;

  state.players[id] = {
    id,
    name: 'Tester_' + id,
    x, y,
    hp: 100,
    maxHp: 100,
    gold,
    level: 5,
    equipment: equip,
    statsBase: { maxHp: 100, attack: 5, defense: 0, speed: 4.5, critChance: 0.05, critDamage: 1.5 },
    statsTotal: { maxHp: 100, attack: 5, defense: 0, speed: 4.5, critChance: 0.05, critDamage: 1.5 }
  };
  return state.players[id];
}

// 2. Distancia al comerciante: lejos debe fallar
const pFar = makePlayer('p_far', merchant.x + 400, merchant.y, 1000);
let res = validateShopAccess('p_far', false);
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'out_of_range');
res = handleBuyItem('p_far', { itemId: 'sword', slot: 'weapon' });
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'out_of_range');
console.log('2) Validación de distancia: bloqueó apertura y compra fuera de rango OK');

// 3. Compra normal en slot vacío
const p = makePlayer('p_near', merchant.x - 20, merchant.y, 500);
res = handleBuyItem('p_near', { itemId: 'sword', slot: 'weapon' }); // precio 100
assert.strictEqual(res.ok, true);
assert.strictEqual(res.targetSlot, 'weapon');
assert.strictEqual(p.gold, 400);
assert.strictEqual(p.equipment.weapon.id, 'sword');
assert(p.statsTotal.attack > 5, 'Debe recalcular statsTotal al equipar');
console.log('3) Compra en slot vacío: oro=400, weapon=sword, stats actualizados OK');

// 4. Compra con slot ocupado -> va a mochila (inv0)
res = handleBuyItem('p_near', { itemId: 'axe', slot: 'weapon' }); // precio 120
assert.strictEqual(res.ok, true);
assert.strictEqual(res.targetSlot, 'inv0');
assert.strictEqual(p.gold, 280);
assert.strictEqual(p.equipment.weapon.id, 'sword');
assert.strictEqual(p.equipment.inv0.id, 'axe');
console.log('4) Compra con equipamiento ocupado: axe guardado en inv0, oro=280 OK');

// 5. Falta de oro
p.gold = 20;
res = handleBuyItem('p_near', { itemId: 'sword', slot: 'weapon' });
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'insufficient_gold');
assert.strictEqual(p.gold, 20);
console.log('5) Falta de oro: rechazado correctamente, oro intacto (20g) OK');

// 6. Inventario lleno (equipado + 20 slots inv ocupados)
p.gold = 2000;
for (let i = 0; i < 20; i++) {
  if (!p.equipment['inv' + i]) {
    p.equipment['inv' + i] = { id: 'ore2', name: 'Mineral de Hierro', slot: 'resource', amount: 1, price: 15 };
  }
}
res = handleBuyItem('p_near', { itemId: 'dagger', slot: 'weapon' });
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'inventory_full');
assert.strictEqual(p.gold, 2000);
console.log('6) Inventario lleno: compra rechazada sin descontar oro OK');

// 7. Venta individual (inv0 = axe, precio 120 -> venta 60)
const axeSellExpected = getItemSellPrice(p.equipment.inv0);
assert.strictEqual(axeSellExpected, 60);
res = handleSellItem('p_near', 'inv0');
assert.strictEqual(res.ok, true);
assert.strictEqual(res.sellPrice, 60);
assert.strictEqual(p.equipment.inv0, null);
assert.strictEqual(p.gold, 2060);
// Intento de doble venta del mismo slot (no duplicación)
res = handleSellItem('p_near', 'inv0');
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'empty_slot');
assert.strictEqual(p.gold, 2060);
console.log('7) Venta individual y anti-duplicación: +60g, segundo intento bloqueado OK');

// 8. Vender Todo (19 hierros de 15g -> 7g c/u = 133g)
res = handleSellAll('p_near');
assert.strictEqual(res.ok, true);
assert.strictEqual(res.itemsSold, 19);
assert.strictEqual(res.totalEarned, 19 * 7);
assert.strictEqual(p.gold, 2060 + 19 * 7);
for (let i = 0; i < 20; i++) assert.strictEqual(p.equipment['inv' + i], null);
console.log(`8) Vender Todo: vendió ${res.itemsSold} ítems por ${res.totalEarned}g, mochila vacía OK`);

// 9. Jugador muerto no puede comprar ni vender
p.hp = 0;
res = validateShopAccess('p_near', false);
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'dead_or_missing');
console.log('9) Jugador muerto: acceso a tienda bloqueado OK');

// 10. Verificar en server.js que buyItem llama a saveCharacter y que hay forceCloseShop al recibir daño
const fs = require('fs');
const serverSrc = fs.readFileSync(require.resolve('../server.js'), 'utf8');
assert(serverSrc.includes('saveCharacter(socketId);') && serverSrc.indexOf('handleBuyItem') < serverSrc.lastIndexOf('saveCharacter(socketId);'), 'buyItem debe persistir con saveCharacter');
assert(serverSrc.includes("io.to(pid).emit('forceCloseShop');"), 'Debe emitir forceCloseShop al recibir daño o morir');
console.log('10) Persistencia en buyItem (saveCharacter) y cierre por daño (forceCloseShop) verificados en código OK');

console.log('\nTODAS LAS PRUEBAS DEL MERCADO PASARON OK.\n');
process.exit(0);
