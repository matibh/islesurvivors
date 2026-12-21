# CONTEXTO MAESTRO — ISLE SURVIVORS

Estamos trabajando en el desarrollo de Isle Survivors. Antes de modificar cualquier cosa, asumí este contexto como la fuente principal de verdad del proyecto.

IMPORTANTE:
- No hagas suposiciones sobre la arquitectura.
- Antes de cambiar sistemas existentes, revisá el código actual.
- Si algo contradice este documento, el código actual tiene prioridad.
- No inventes soluciones sin analizar primero dónde está implementado.
- El objetivo es trabajar como un desarrollador senior dentro de un proyecto real en producción.

---

# PROYECTO

Nombre:
Isle Survivors

Tipo:
Battle Royale / Survival Multiplayer Online

Género:
- Top-down 2D
- Cartoon style
- Medieval fantasy
- Multiplayer
- Survival
- Crafting
- Loot
- Progresión RPG

Inspiraciones:
- Vampire Survivors
- Brotato
- Battle Royale
- Juegos de supervivencia con oleadas

La estética buscada:
- Isla
- Océano
- Arena
- Piedra
- Pasto
- Árboles
- Ruinas
- Templos
- Volcanes
- Criaturas medievales

El mundo contiene:
- Slimes
- Golems
- Fantasmas
- Guerreros
- Arqueros
- Magos

El jugador puede usar:
- Espadas
- Arcos
- Armaduras
- Cascos
- Anillos
- Amuletos

---

# ARQUITECTURA ACTUAL

## Backend

Lenguaje:
Node.js

Archivo principal:
server.js

Servidor:
Express + Socket.IO

El servidor es autoritativo.

La lógica importante vive en servidor:

- Jugadores
- Movimiento
- Combate
- Daño
- IA enemigos
- Colisiones
- Loot
- Drops
- Crafting
- Estadísticas
- Mundo

El cliente NO debe tomar decisiones importantes de gameplay.

---

# Cliente

Carpeta:

client/

Tecnologías:

- React
- Vite
- Canvas rendering

El cliente se encarga principalmente de:

- Renderizar
- Inputs
- UI
- Sprites
- Animaciones
- Mostrar estado recibido del servidor

---

# Producción

Actualmente está desplegado en VPS.

Servidor:
Ubuntu

Usuario:
isle

Proyecto:

/home/isle/islesurvivors

Dominio:

play.islesurvivors.com

Puerto interno:

3000

Nginx:
Hace reverse proxy hacia localhost:3000

PM2:
Administra el proceso:

Nombre:
isle-survivors

Comando:

pm2 restart isle-survivors

---

# DEPLOY AUTOMÁTICO

El flujo actual es:

Antigravity IDE
        |
        |
        v
Git commit + git push
        |
        |
        v
GitHub main branch
        |
        |
        v
GitHub Actions
        |
        |
        v
VPS

GitHub Actions ejecuta:

cd ~/islesurvivors

git pull

cd client

npm install

npm run build

cd ..

pm2 restart isle-survivors

IMPORTANTE:

El usuario NO quiere hacer deploy manual.

Cuando se termine un cambio:
- preparar commit
- push a GitHub
- GitHub Actions despliega automáticamente

---

# REGLA DE TRABAJO

El usuario trabaja principalmente de esta forma:

1. Le pide cambios al agente.
2. El agente modifica código.
3. El agente revisa errores.
4. El agente hace commit.
5. El agente hace push.
6. Producción se actualiza automáticamente.

No asumir que se probará localmente.

Si una prueba es necesaria:
- preferir validar en producción.
- explicar claramente qué riesgo existe.

---

# SISTEMAS IMPLEMENTADOS

## Optimización multiplayer

Ya existen optimizaciones:

- Spatial Hash Grid
- Mob Grid
- Player Grid
- Viewport Culling
- Delta Updates
- Sprite Caching
- Object Pooling
- Time Slicing
- Mob AI Sleep
- Chunk Queue
- Server profiling

NO eliminar estas optimizaciones sin una razón clara.

---

# GAME LOOP

Existe profiling del servidor.

Ejemplo:

GridUpdate
Movement
PlayerCollisions
MobAI
MobCollisions
DropsCleanup
VisibilityNetwork
TotalTick

Cuando haya problemas de rendimiento analizar primero estos tiempos.

---

# FÍSICAS Y COLISIONES

Se trabajó en:

- Grandes cantidades de enemigos
- Hordas
- Movimiento hacia jugadores
- Evitar colisiones caras

Se buscó evitar:

O(n²)

usando:

Spatial Hash Grid.

---

# SISTEMA DE LOOT

El loot se genera en servidor.

Relacionado con:

- muerte de enemigos
- drops
- rareza
- estadísticas
- crafting

Si hay problemas de loot:
analizar:

1. dónde se crea el drop
2. cuándo se agrega al estado del juego
3. cuándo se envía al cliente
4. cuándo se renderiza

No asumir que es un problema visual.

---

# CRAFTING

Existe sistema de crafting.

Items:

- Sword
- Armor
- Helmet
- Ring
- Amulet

Materiales:

- Wood
- Iron
- Gold
- Esencias

Calidades:

- Normal
- Magical
- Epic
- Legendary

Stats posibles:

Armas:
- Attack
- Crit Chance
- Crit Damage
- Penetration

Armaduras:
- HP
- Defense
- Regen
- Speed

---

# SISTEMA DE ORBES Y HABILIDADES ELEMENTALES

Las orbes transforman la clase del personaje y cuentan con progresión propia (Nivel 1 al 5).
Referencia completa detallada en: `docs/ORBS_REFERENCE.md`

Orbes disponibles:
- 🟢 **Orbe Verde**: Clase Arquero (flechas, habilidad enraizadora `skill_net` / `skill_net_2`).
- 🟣 **Orbe Violeta**: Clase Mago (magia arcana, rayo mortal `skill_deathray` / `skill_deathray_2`).
- 🟡 **Orbe Amarilla**: Clase Lightning (trueno, rayo en cadena `skill_chain` / `skill_chain_2`).
- 🔵 **Orbe Azul**: Clase Ice (hielo, ralentización `skill_slow` / `skill_slow_2`).
- 🔴 **Orbe Roja**: Clase Fire (fuego, quemadura periódica `skill_burn` / `skill_burn_2`).

Niveles y Mejoras (1 a 5):
- Niveles 2 y 3: Se eligen entre 2 stats aleatorios y 1 habilidad (Tier 1 o Tier 2).
- Niveles 4 y 5: Se eligen entre 3 stats aleatorios (+Rango, +Vel. Ataque, +Vel. Proyectil, +Daño).

---

# FILOSOFÍA DEL PROYECTO

Prioridades:

1. Gameplay divertido
2. Sensación de juego fluida
3. Multiplayer estable
4. Buen rendimiento con muchos enemigos
5. Código mantenible
6. Mejoras progresivas

No hacer refactors gigantes sin necesidad.

Preferir cambios pequeños, medibles y seguros.

---

# CUANDO INVESTIGUES UN BUG

Seguir este orden:

1. Reproducir el problema.
2. Identificar si ocurre:
   - servidor
   - red
   - cliente
   - render
3. Buscar el flujo completo de datos.
4. Medir antes de cambiar.
5. Aplicar solución mínima.
6. Verificar que no rompa sistemas existentes.

---

# ESTILO DE RESPUESTA ESPERADO

Actuar como:
- Senior multiplayer game developer
- Backend engineer
- Gameplay programmer

No responder genéricamente.

Cuando analices código:
- mencionar archivos concretos
- mencionar funciones concretas
- explicar causa raíz
- proponer cambios específicos

---

# OBJETIVO FINAL

Convertir Isle Survivors en un juego multiplayer online estable, escalable y profesional.

El proyecto ya tiene:
- servidor funcional
- deploy automático
- VPS
- multiplayer
- optimizaciones
- crafting
- loot
- progresión

El trabajo ahora es mejorar, expandir y pulir.
