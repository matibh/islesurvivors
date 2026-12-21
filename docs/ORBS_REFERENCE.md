# 🔮 Documento de Referencia Oficial: Sistema de Orbes y Habilidades
## *Isle Survivors — Clases, Progresión, Niveles y Mejoras*

---

## 1. 🌟 Introducción y Clases Elementales

Las **Orbes** son artefactos mágicos equipables en la ranura de equipamiento `orb`.  
Al equipar un orbe, el personaje transforma dinámicamente su clase base (*Guerrero*) en una **clase elemental especializada**, cambiando su estilo de ataque, alcance, efectos de estado y proyectiles:

| Orbe | Ícono / Color | Clase Otorgada | Elemento | Efecto Primario de Combate |
| :--- | :---: | :---: | :---: | :--- |
| **Orbe Verde** | 🟢 `#22c55e` | **Arquero** | Naturaleza | Flechas rápidas de largo alcance y control de masas. |
| **Orbe Violeta** | 🟣 `#a855f7` | **Mago** | Arcano | Proyectiles arcanos devastadores con chance de ejecución. |
| **Orbe Amarilla** | 🟡 `#eab308` | **Lightning** | Trueno | Proyectiles relámpago con salto en cadena multiobjetivo. |
| **Orbe Azul** | 🔵 `#3b82f6` | **Ice** | Hielo | Proyectiles gélidos que reducen la velocidad del objetivo. |
| **Orbe Roja** | 🔴 `#ef4444` | **Fire** | Fuego | Proyectiles ígneos que infligen quemadura con daño continuo (DoT). |

> [!NOTE]
> * Si el jugador **no** tiene ningún orbe equipado pero equipa un **Arco** o una **Resortera** en la ranura de arma, el sistema le asigna la clase **Arquero** con rango y daño base ajustados.
> * Las orbes tienen un precio base de venta de **250g 🪙** y pueden obtenerse como botín raro al derrotar enemigos o gólems comunes y de élite.

---

## 2. 📈 Sistema de Niveles y Curva de Experiencia

Cada orbe sube de nivel de forma independiente acumulando experiencia al derrotar enemigos mientras está equipada:

* **Nivel Inicial**: Nivel 1.
* **Nivel Máximo (Cap)**: Nivel 6 (ASCENDED).
* **XP Base**: `100 XP`.
* **Escalado**: La experiencia requerida se **duplica** con cada nivel.

```mermaid
graph LR
    L1["Nivel 1<br>(100 XP)"] -->|Duplica| L2["Nivel 2<br>(200 XP)"]
    L2 -->|Duplica| L3["Nivel 3<br>(400 XP)"]
    L3 -->|Duplica| L4["Nivel 4<br>(800 XP)"]
    L4 -->|Duplica| L5["Nivel 5<br>(1600 XP)"]
    L5 -->|ASCENDED| L6["Nivel 6<br>(MAX — ASCENDED ✨)"]
```

| Nivel Alcanzado | XP Requerida al Próximo Nivel | Opciones Disponibles al Subir |
| :---: | :---: | :--- |
| **Nivel 1 ➔ 2** | `200 XP` | **2 Atributos (Stats)** aleatorios + **Habilidad Especial Base (Tier 1)** |
| **Nivel 2 ➔ 3** | `400 XP` | **2 Atributos (Stats)** aleatorios + **Habilidad Especial Avanzada (Tier 2)** *(o Tier 1 si no se eligió antes)* |
| **Nivel 3 ➔ 4** | `800 XP` | **3 Atributos (Stats)** aleatorios (sin habilidades) |
| **Nivel 4 ➔ 5** | `1600 XP` | **3 Atributos (Stats)** aleatorios (sin habilidades) |
| **Nivel 5 ➔ 6** | *(Nivel Máximo)* | **3 Mega Stats ASCENDED** aleatorias (1 seleccionable, ver sección 6) |

---

## 3. 🎯 Opciones de Atributos (Stats)

En cada subida de nivel, el motor selecciona aleatoriamente entre las 4 estadísticas básicas del orbe. Cada selección acumula un beneficio permanente en la orbe:

| Atributo (`choiceId`) | Etiqueta | Bonificación | Descripción Técnica |
| :--- | :--- | :---: | :--- |
| `stat_range` | **+ Rango** | `+25 px` | Aumenta el radio máximo de alcance para fijar y golpear objetivos. |
| `stat_cooldown` | **+ Velocidad de Ataque** | `-75 ms` | Reduce el tiempo de enfriamiento entre disparos (mínimo cap: 100ms). |
| `stat_speed` | **+ Vel. de Proyectil** | `+2 px/tick` | Aumenta la velocidad de vuelo de las flechas, rayos y proyectiles. |
| `stat_damage` | **+ Daño de Impacto** | `+15%` | Suma un multiplicador del `+15%` del ataque total del jugador al impacto. |

---

## 4. ⚡ Habilidades Especiales Únicas (Tier 1 y Tier 2)

Cada orbe cuenta con una rama de habilidad pasiva elemental exclusiva con dos niveles de poder:

### 🟢 Orbe Verde (Arquero)
* **Tier 1 — `Red Enraizadora` (`skill_net`)**:
  * *Efecto*: Cada **6 impactos consecutivos** sobre un enemigo, dispara una red que **enraíza (*root*) al objetivo durante 800ms**, impidiéndole moverse.
* **Tier 2 — `Red Avanzada` (`skill_net_2`)**:
  * *Efecto*: Aumenta la duración del enraizamiento a **1.300ms** (+500ms adicionales de control).

---

### 🟣 Orbe Violeta (Mago)
* **Tier 1 — `Rayo Mortal` (`skill_deathray`)**:
  * *Efecto*: Concede un **3% de probabilidad** por cada impacto de desencadenar un rayo que **ejecuta instantáneamente** a cualquier monstruo no-jefe.
* **Tier 2 — `Rayo Mortal Avanzado` (`skill_deathray_2`)**:
  * *Efecto*: Eleva la probabilidad de ejecución mortal instantánea al **5%**.

---

### 🟡 Orbe Amarilla (Lightning)
* **Tier 1 — `Rayo en Cadena` (`skill_chain`)**:
  * *Efecto*: Al impactar a un enemigo, el rayo se bifurca y salta automáticamente a **hasta 2 enemigos cercanos** en un radio de `120px`.
* **Tier 2 — `Rayo en Cadena Avanzado` (`skill_chain_2`)**:
  * *Efecto*: El arco eléctrico salta hasta a **3 enemigos adicionales**.

---

### 🔵 Orbe Azul (Ice)
* **Tier 1 — `Escarcha` (`skill_slow`)**:
  * *Efecto*: Cada impacto aplica un enfriamiento severo que **ralentiza en un 50% la velocidad de movimiento** del objetivo durante **2 segundos**.
* **Tier 2 — `Escarcha Avanzada` (`skill_slow_2`)**:
  * *Efecto*: Extiende la duración de la ralentización a **3 segundos completos**.

---

### 🔴 Orbe Roja (Fire)
* **Tier 1 — `Quemadura` (`skill_burn`)**:
  * *Efecto*: Cada proyectil prende fuego al objetivo durante **3.5 segundos** (`FIRE_BURN_DURATION = 3500ms`), infligiendo daño periódico continuo equivalente al `80%` del ataque por segundo.
* **Tier 2 — `Quemadura Avanzada` (`skill_burn_2`)**:
  * *Efecto*: Multiplica el daño por quemadura continua por **x1.5** (120% del ataque por segundo).

---

## 5. 🔄 Mecánica de Selección y Persistencia

1. **Trigger de Subida**: Al alcanzar la XP requerida, el servidor ejecuta `orbLevelUp(socketId, orb)`.
2. **Generación de Cartas**: El servidor genera las 3 cartas de elección y emite el evento `orbLevelUpChoices` al cliente:
   - Niveles 2 y 3: `[Stat Aleatorio 1, Stat Aleatorio 2, Habilidad Disponible]`
   - Niveles 4 y 5: `[Stat Aleatorio 1, Stat Aleatorio 2, Stat Aleatorio 3]`
3. **Selección del Jugador**: El cliente muestra un modal interactivo donde el jugador hace clic en su carta elegida y emite `orbUpgradeChoice({ choiceId })`.
4. **Guardado Permanente**: Las mejoras elegidas quedan registradas dentro de `orb.orbStats` (atributos acumulados) y `orb.orbUpgrades` (IDs de habilidades aprendidas). Al desconectarse o cambiar de mapa, estos datos se almacenan en la base de datos Supabase en `character.equipment.orb`.

---

## 6. ✨ Nivel 6 — ASCENDED (Mega Stats)

Al alcanzar el **nivel 6**, la orbe entra en la categoría **ASCENDED**, un rango de poder extraordinario que otorga una **Mega Stat permanente**.

### Mecánica de Selección

1. Al acumular **1.600 XP** en nivel 5, la orbe sube al nivel 6.
2. El servidor genera **3 cartas ASCENDED** únicas elegidas aleatoriamente entre las 4 Mega Stats disponibles (Fisher-Yates shuffle).
3. El jugador puede seleccionar **solamente una** Mega Stat.
4. La mejora se aplica permanentemente y se guarda en `orb.orbStats` y `orb.orbUpgrades`.
5. **No es posible** elegir más de una Mega Stat por orbe.

### Mega Stats Disponibles

| `choiceId` | Nombre | Ícono | Bonificación | Descripción |
| :--- | :--- | :---: | :---: | :--- |
| `stat_range_mega` | **Rango Ascendido** | 🎯 | `+100 px` | Incrementa permanentemente el rango de la orbe en +100 px. |
| `stat_cooldown_mega` | **Velocidad de Ataque Ascendida** | ⚡ | `-200 ms` | Reduce el cooldown de ataque en 200 ms (mínimo absoluto: 100 ms). |
| `stat_speed_mega` | **Velocidad de Proyectil Ascendida** | ☄️ | `+8 px/tick` | Aumenta la velocidad de los proyectiles en +8 px/tick. |
| `stat_damage_mega` | **Daño Ascendido** | 💥 | `+50%` | Incrementa permanentemente el daño de impacto en un +50%. |

### Interfaz Visual

- Modal con tema dorado exclusivo (fondo degradado `#1a1500`→`#0d0d1a`, borde `#fbbf24`).
- Badge **✨ ASCENDED ✨** con animación de entrada y glow pulsante.
- Cartas de selección con borde dorado, brillo y efecto hover.
- Texto descriptivo con icono, nombre, bonificación exacta y descripción del efecto.

### Validaciones de Seguridad

- El servidor genera y valida las cartas ofrecidas (`orb.pendingUpgrades`).
- El cliente solo muestra las opciones y envía la selección.
- Si el jugador ya tiene una Mega Stat (`orbUpgrades.some(u => u.endsWith('_mega'))`), cualquier intento de elegir otra es rechazado.
- Elecciones no ofrecidas son ignoradas.
- La mejora no se duplica al reconectarse, cambiar de mapa o desequipar/reequipar.

> [!NOTE]
> El nivel 6 es el rango **ASCENDED**. Al acumular **3.200 XP** adicionales, la orbe avanza al nivel máximo **7 (GOD TIER)**.

---

## 7. 👑 Nivel 7 — GOD TIER (Habilidades Definitivas)

Al alcanzar el **nivel 7** (`3.200 XP` desde nivel 6), la orbe desbloquea automáticamente su habilidad definitiva exclusiva.

- **Cooldown**: `5 segundos` independientes por orbe (persistido en `orb.godTierCooldownUntil`).
- **Radio**: `1.5 × rango efectivo` de la orbe.
- **Activación**: **Automática** al terminar el cooldown cuando hay al menos 1 enemigo o jugador rival dentro del radio (también se puede activar manualmente con la tecla `[Q]` o desde el HUD).
- **Objetivos**: Todas las habilidades **GOD TIER** atacan a **todos los objetivos vivos** dentro del radio: **enemigos (mobs)** y **otros jugadores (PvP)** (excluyendo al propio lanzador).

### Comportamiento por Orbe

- 🟡 **Lightning — Divine Cataclysm (`skill_god_divine_cataclysm`)**: Golpea con un rayo inicial (`3.2D`) a **todos los mobs y jugadores rivales** dentro del radio, y cada impacto tiene un `33%` de probabilidad de saltar al **objetivo vivo más cercano** dentro del área (hasta `8` saltos de `0.8D`, más `20%` de stun de `700ms` en normales/jugadores, `350ms` en élites, inmune en jefes).
- 🟣 **Mago — Absolute Annihilation (`skill_god_absolute_annihilation`)**: Golpea a **todos los mobs y jugadores rivales** dentro del radio (`3D`). Ejecuta al instante a mobs normales débiles (`nivel <= jugador - 3` y `HP máx <= 4D`) y tiene hasta `8%` de chance de ejecutar élites (`min(0.08, 0.4D / hp)`). Los jefes y jugadores no sufren ejecución instantánea (reciben `3D`).
- 🔵 **Ice — Absolute Zero (`skill_god_absolute_zero`)**: Congela a **todos los mobs y jugadores rivales** del radio (`2000ms` normal/jugador / `1000ms` élite / `500ms` jefe), aplicando **×2 daño recibido de cualquier fuente**, y hace caer 4 oleadas de hielo (`0.35D` c/u) sobre toda esa área.
- 🔴 **Fire — Infernal Apocalypse (`skill_god_infernal_apocalypse`)**: Cae un meteorito sobre **cada mob y jugador rival** dentro del radio (`2.6D` de daño directo único) y deja zonas de fuego de `4s` que dañan a cualquier objetivo que pase por encima (`0.25D/s`, máx. `1D` por activación sin multiplicarse por zonas superpuestas).
- 🟢 **Arquero — Nature's Apocalypse (`skill_god_natures_apocalypse`)**: No apunta a un objetivo fijo; dispara `8` oleadas de `24` flechas en **360°** (`192` flechas totales, rotación alternada `0°`/`7.5°` cada `500ms`) alrededor del jugador, atravesando hasta `3` objetivos (mobs o jugadores) por flecha (máx. 1 impacto por objetivo por oleada).

### Escalado y Cálculo de Daño (`D`)

En todas las habilidades **GOD TIER**, **`D`** es el daño de un golpe normal de la orbe actual (tu `attack` total × multiplicador base de la clase + las mejoras de daño de la orbe, incluida la Mega Stat ASCENDED):

- **Cálculo de `D` base**:
  - 🟢 Arquero: `1.0 × attack` (+ bonus de orbe)
  - 🔵 Ice: `1.1 × attack` (+ bonus de orbe)
  - 🔴 Fire: `1.2 × attack` (+ bonus de orbe)
  - 🟡 Lightning: `1.3 × attack` (+ bonus de orbe)
  - 🟣 Mago: `1.5 × attack` (+ bonus de orbe)

| Orbe | Habilidad | Daño exacto | Máximo teórico por enemigo |
| :--- | :--- | :--- | :---: |
| 🟢 **Arquero** | Nature's Apocalypse | `0.40D` por flecha (8 oleadas, máx. 1 golpe/oleada) | **`3.2D`** |
| 🟣 **Mago** | Absolute Annihilation | **`3.0D`** inicial | **`3.0D`** *(o ejecución instantánea)* |
| 🟡 **Lightning** | Divine Cataclysm | **`3.2D`** inicial + **`0.8D`** por cada salto de cadena | **`3.2D`** + cadenas que converjan |
| 🔵 **Ice** | Absolute Zero | 4 oleadas × `0.35D` (`1.4D` base) + **×2 vulnerabilidad** | **`2.8D`** *(y ×2 a todo daño mientras esté congelado)* |
| 🔴 **Fire** | Infernal Apocalypse | **`2.6D`** meteorito + `0.25D/s` fuego por 4s (máx. `1D`) | **`3.6D`** |

> [!NOTE]
> Todos los impactos respetan la defensa del enemigo (`defensa × 0.5`) y, si el enemigo está congelado por **Absolute Zero**, reciben el multiplicador **×2** al final.

---

## 8. ⏱️ Cooldowns (Ataque Normal y Definitivas GOD TIER)

### Cooldown de las Definitivas GOD TIER (Nivel 7)

- **Duración**: **`5 segundos`** (`GOD_TIER_COOLDOWN_MS = 5000`) en las **5 orbes**.
- **Independiente por orbe**: cada orbe guarda su propio `godTierCooldownUntil` (timestamp del servidor), por lo que cambiar de orbe o reconectarse no los mezcla ni los reinicia.
- **Fijo**: no se reduce con mejoras de velocidad de ataque (`stat_cooldown` ni `stat_cooldown_mega`).
- Al terminar los **5s**, si hay al menos 1 enemigo dentro del radio (`1.5 × rango efectivo`), se dispara automáticamente.

### Cooldown base de ataque normal (auto-fire)

Se reducen con `stat_cooldown` (`-75 ms`) y `stat_cooldown_mega` (`-200 ms`), respetando siempre un **límite mínimo absoluto de `100 ms`**:

| Orbe | Clase | Cooldown base |
| :--- | :--- | :---: |
| 🟢 Verde | Arquero | `500 ms` |
| 🟡 Amarilla | Lightning | `600 ms` |
| 🔵 Azul | Ice | `600 ms` |
| 🟣 Violeta | Mago | `700 ms` |
| 🔴 Roja | Fire | `700 ms` |
