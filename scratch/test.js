const fs = require('fs');
let code = fs.readFileSync('server.js', 'utf8');

// Mock external dependencies if any
const crypto = require('crypto');
const socketIo = require('socket.io');

// Quick and dirty eval
try {
  eval(code);
} catch (e) {
  // It will likely fail at server.listen but we just want to load the functions
}

try {
  console.log("Testing generateProceduralItem...");
  const item = generateProceduralItem('slime', null, null);
  console.log("Success:", item);
} catch (e) {
  console.error("Error in generateProceduralItem:", e);
}

// Test mob kill logic
try {
  console.log("Testing mob drop procedural...");
  const eliteRarity = 'magic';
  const proceduralItem = generateProceduralItem('slime', null, eliteRarity);
  console.log("Success:", proceduralItem);
} catch (e) {
  console.error("Error in elite mob drop:", e);
}
