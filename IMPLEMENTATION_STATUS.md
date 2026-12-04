# CANDY CAR — Estado de implementación

Última actualización: 2026-12-03 (tarde)

Este archivo dice exactamente qué funciona, qué no, y qué se verificó de
verdad. Sin adornos.

---

## Resumen

| Hito | Contenido | Estado |
| --- | --- | --- |
| 1 | Fundación jugable: física, 6 mundos, 6 pilotos, IA, HUD | ✅ Completado |
| 2 | El móvil como volante inalámbrico | ✅ Completado |
| 3 | Multijugador online con servidor autoritativo | ✅ Completado |
| 4 | Objetos, campeonato, contrarreloj, entrenamiento ✅ · habilidades y garage ❌ | 🟡 Parcial |
| 5 | Pantalla partida y modo fiesta ✅ · audio empezado · calidad gráfica ❌ | 🟡 Parcial |

Arranque rápido: `npm install && npm run dev:game` → http://localhost:5273/
Con el móvil: `npm run movil` → https://localhost:8787/

---

## ✅ Implementado y comprobado

### Simulación (`packages/physics`)
- Modelo arcade con paso fijo a 60 Hz: acelerador, freno, marcha atrás,
  dirección dependiente de la velocidad, deslizamiento lateral y agarre por
  superficie.
- Derrape con mini-turbo, nitro recargable, rampas y saltos.
- Muro blando que hace **deslizar** en vez de rebotar.
- Choques entre karts con intercambio de impulso según masa.
- Rescate automático y manual (`R`).
- Validación **secuencial** de checkpoints: no se pueden falsificar vueltas.
- Plataformas de turbo y posiciones en vivo.

### Objetos y obstáculos (parte del Hito 4)
- **12 cajas de objeto** y **78 monedas** por circuito, con reaparición.
- **7 objetos** con efecto real: Candy Rush y Rainbow Boost (impulso), Sugar
  Shield (absorbe un golpe), Bubble Trap (trampa que se suelta detrás),
  Chocolate Splash (mancha que quita agarre), Lightning Pulse (descontrola a
  los de alrededor) y Frost Burst (les congela el agarre).
- **Reparto según posición**: el último recibe cohetes y rayos, el primero
  sobre todo defensa. Sin eso, quien se escapa al principio gana siempre.
- Los bots los recogen y los usan.

### Multijugador online (Hito 3)
- Salas con código de 5 letras, públicas y privadas, hasta 8 corredores.
- Listado de salas públicas, invitación por enlace y reconexión con token.
- Lobby con parrilla de 8, selección de piloto y color, estado de «listo»,
  latencia por jugador y reglas que solo toca el anfitrión.
- Relevo de anfitrión si el que mandaba se cae.
- **Servidor autoritativo**: corre la única simulación que cuenta, a paso
  fijo. Los clientes mandan intenciones, nunca posiciones.
- **Predicción** del kart propio, **reconciliación** por número de secuencia
  (el servidor dice qué entradas ya procesó y el cliente repite el resto) e
  **interpolación** de los rivales con 100 ms de retraso.
- La corrección nunca da un tirón: el error se guarda como desvío visual que
  se desvanece en décimas.
- Instantáneas compactas: **~350 bytes** por foto con 4 karts, 20 veces por
  segundo, porque van como arrays de números y no como objetos.

### Planeador y rampas
- Rampas de despegue en los seis circuitos (2 o 3 por mundo), visibles con su
  cuña amarilla y flechas.
- Al pisarlas con velocidad, el kart despega y **despliega un ala delta**:
  cae cuatro veces más despacio, conserva casi toda la velocidad, gira poco
  (la trayectoria se elige antes de despegar) y al aterrizar da un empujón.

### IA
- Bots que miran hacia adelante, trazan la curva, frenan antes de entrar,
  esquivan, derrapan y gestionan el nitro. Cuatro dificultades reales.

### Contenido (`packages/shared`)
- Los **6 mundos**, todos jugables desde el principio:
  Reino de Caramelo, Paraíso Caribeño, Ciudad Neón, **Montañas de Helado**,
  **Volcán de Chocolate** y Ruta Galaxia. Cada uno con su asfalto, bordillos,
  decorado, cielo y agarre propios.
- Los **6 pilotos** con estadísticas equilibradas (33 puntos cada uno),
  habilidades, colores de kart y motivo decorativo.

### Cliente 3D (`apps/game`)
- Carretera, bordillos, quitamiedos, meta y arco generados del spline.
- Karts procedurales **personalizados por piloto**: color de su ilustración,
  glaseado con granillos sobre el capó y tapacubos con su motivo (corazones,
  estrellas, lunas o cuadros).
- Cajas, monedas y obstáculos dibujados con `InstancedMesh`.
- Decorado por mundo, partículas con reserva fija, líneas de velocidad.
- Cuatro cámaras y HUD completo: posición, vuelta, tiempos, velocímetro,
  nitro, derrape, minimapa, clasificación, **objeto en mano y monedas**.
- Progresión y ajustes en `localStorage` con esquema versionado.
- Teclado y mando (API Gamepad).

### Interfaz
- Lobby a pantalla completa sobre la **ilustración 3D de la pista**, con
  paralaje suave, bordes de glaseado (fresa arriba, nata abajo) y partículas.
- Logotipo e ilustraciones reales de los personajes (WebP optimizado).
- Botón JUGAR de caramelo con glaseado y brillo animado; cuatro accesos
  ilustrados en forma de caramelo.
- Tipografía Fredoka, paleta heladería, `prefers-reduced-motion` respetado.
- Pantalla de personajes con las seis ilustraciones, estadísticas comparables,
  habilidad y selector de color; al cambiar de piloto cambia el del lobby y el
  kart de la carrera.
- Perfil con **foto propia** (recortada y reducida a 256 px antes de
  guardarla), récords por mundo y accesos futuros marcados.
- Submenús de Jugar y Multijugador, y configuración.

### Adaptación a pantallas
Cuatro composiciones distintas, no una encogida:

| Pantalla | Composición |
| --- | --- |
| Escritorio ancho | 45% marca y acciones · 55% piloto |
| Tableta / móvil vertical | Apilado: marca · piloto · acciones |
| Móvil horizontal | Dos columnas compactas |
| Muy estrecho (≤440 px) | Accesos en 2×2 |

Con `100dvh` (la barra del navegador móvil no corta nada) y `env(safe-area-inset-*)`
para la muesca del iPhone.

### El móvil como volante (`apps/server` + `apps/controller`)
- Emparejamiento por QR y código de 6 dígitos con caducidad.
- Volante por sensores con cuaterniones, calibración, zona muerta,
  sensibilidad, suavizado e inversión.
- Alternativa táctil cuando no hay sensores, con el motivo exacto en pantalla.
- Botones multitáctiles, telemetría en el móvil, reconexión con token.
- Al perder el mando, el PC suelta el acelerador.
- **Modo móvil con HTTPS** (`npm run movil`): certificado propio para la IP
  local y un único origen para página y WebSocket.

---

## ❌ Pendiente

| Hito | Qué falta |
| --- | --- |
| **4** | Habilidades especiales de los personajes, garage y tienda. Campeonato, contrarreloj y entrenamiento ya están hechos |
| **5** | Presets de calidad gráfica y más efectos de sonido. La pantalla partida y el modo fiesta ya están: hasta 4 móviles en un monitor |

Detalles menores:
- La calidad gráfica sí cambia el render: ajusta el suavizado de bordes, la
  resolución a la que se dibuja y si hay sombras. Lo que falta es afinar los
  presets, no conectarlos.
- El control de música suena y el de efectos también (los golpes contra los
  obstáculos se sintetizan con `AudioContext` en `RaceEngine`). Lo que falta es
  más variedad de efectos: motor, derrape y objetos siguen mudos.
- Los karts 3D copian colores y motivos de las ilustraciones, pero siguen
  siendo modelos sencillos: no reproducen los faros de corazón ni el nivel de
  detalle del dibujo.

---

## Resultados de las pruebas

### Tests automáticos — `npm test`

```
✓ packages/shared/test/orientation.test.ts  (21 tests)
✓ apps/server/test/pairing.test.ts          (22 tests)
✓ packages/physics/test/race.test.ts        (23 tests)
✓ packages/physics/test/items.test.ts       (18 tests)

Test Files  4 passed (4)
     Tests  84 passed (84)
```

Lo más relevante:

| Test | Comprueba |
| --- | --- |
| Carrera de bots | Completan las vueltas y la carrera termina |
| Dificultad | El bot experto termina antes que el fácil |
| Antitrampas | 25 s marcha atrás sobre la meta no suman ni una vuelta |
| Determinismo | Misma semilla, mismo tiempo final exacto |
| Sentido del giro | Pulsar derecha desplaza el kart a su derecha |
| Volante en apaisado | Respuesta lineal 1:1 con el giro del teléfono |
| Teléfono del revés | Apaisado izquierdo y derecho conducen igual |
| Emparejamiento | Códigos únicos, caducidad, huecos, token de reconexión |
| Seguridad del mando | Límite de frecuencia, paquetes desordenados, validación |
| Recogidas | Los bots cogen monedas y objetos y los usan |
| Escudo | Absorbe un golpe y se gasta; el siguiente ya entra |
| Trampa | Cae detrás de quien la suelta, no encima |
| Rayo | Alcanza al de al lado y no al que está a 600 m |
| Reparto de objetos | El último recibe ataque; el primero, defensa |
| Planeador | Planeando se cae a menos de la mitad de velocidad |
| Planeador | Se conserva más del 95% de la velocidad en el aire |
| Rampas | Los bots despegan de verdad en el Volcán de Chocolate |

### Comprobación de tipos y compilación

- `tsc --noEmit` en los tres apps: sin errores.
- `npm run build`: juego y mando compilan.

### Pruebas manuales en navegador (Chrome)

- Lobby, submenús, personajes, perfil, configuración y carrera: navegables.
- Teclas reales verificadas con un espía de eventos; acelerando, 49 → 171 km/h.
- Cambiar de piloto actualiza lobby y kart en carrera (comprobado con Luna).
- **Emparejamiento con el móvil probado de extremo a extremo**: el GAS del
  teléfono acelera el kart (55 → 175 km/h) y el volante táctil llega como
  `steer = -1`.
- **Modo HTTPS verificado**: sesión con `https://10.0.0.13:8787/mando?c=XXXXXX`,
  `secure: true`, token y entradas llegando al PC.
- **Multijugador probado de extremo a extremo con dos clientes de Node**:
  sala creada, invitado dentro, 2 humanos + 2 bots en parrilla, carrera
  arrancada, 320 instantáneas recibidas, karts moviéndose a 113-176 km/h,
  posiciones y monedas sincronizadas, `ack` avanzando (141 de 142 entradas).
  Instantánea medida: 346 bytes.
- **Lobby comprobado en el navegador**: sala creada, 8 huecos en parrilla con
  retratos, reglas y estado de cada jugador.
- **Planeador verificado en carrera**: un bot despega en el Volcán de
  Chocolate y se le ve volar con el ala desplegada.
- **Layout móvil medido** en 320×568, 375×667, 390×844, 430×932 y en
  horizontal (568×320, 667×375, 844×390): sin solapes entre ilustración, logo
  y botones, y nada fuera de pantalla.

**No se ha probado en ningún iPhone ni Android físico.** Todo lo anterior se
verificó entre pestañas del mismo PC, con iframes del tamaño exacto de cada
teléfono y con un cliente de Node. El procedimiento para probarlo en un
teléfono real está en [docs/PHONE_CONTROLLER.md](docs/PHONE_CONTROLLER.md).

---

## Fallos encontrados y corregidos

1. **Línea de meta y plataformas de turbo giradas** (orden de Euler XYZ).
2. **El kart se quedaba clavado al rozar el muro** (de 150 km/h a 4).
3. **Dirección muerta a baja velocidad** (no respondía hasta los 9 m/s).
4. **Castigo excesivo fuera de pista** (hasta el 30% de la velocidad punta).
5. **El espacio podía reiniciar la carrera** al conservar el foco el botón.
6. **La dirección estaba invertida.** En un sistema a derechas con Y arriba,
   aumentar el ángulo sobre Y gira a la **izquierda**; el código sumaba en vez
   de restar. Afectaba a física, ruedas, volante, inclinación y derrape, y la
   IA compensaba el error sin saberlo. Hay un test que lo fija.
7. **Tests de física engañosos**: medían la aceleración en un circuito curvo.
8. **Tests de sensores con ángulos irreales**: se rehicieron con valores de
   apaisado, y quedó documentada la limitación del móvil plano.
9. **Colisión de nombres en CSS**: las capas del escenario usaban `.capa`, que
   ya era la del velo oscuro de pausa. El lobby salía cubierto de marrón.
10. **`setPointerCapture` podía dejar muertos los botones del móvil.**
11. **Los colores de kart de Luna no cuadraban con su ilustración.**
12. **Tests de objetos mal planteados**: forzaban la entrada de un bot, pero la
    IA la recalcula cada paso y la pisaba. Se rehicieron con pilotos humanos.
13. **La ilustración del piloto se salía de su caja y tapaba el logo en
    móvil.** `height: 100%` no tenía un padre con altura definida, así que caía
    a `auto` y la imagen se dibujaba a tamaño natural. Resuelto encerrándola en
    una caja absoluta con `object-fit: contain`.

---

### Lo que falta para parecerse del todo a un kart clásico

Ya están: derrape con mini-turbo, monedas, cajas de objeto, siete objetos con
reparto según posición, rampas y planeador, rescate automático, bots que
compiten de verdad y multijugador online.

Faltan, por orden de impacto:
- **Antigravedad** (rodar por paredes y techos).
- **Tramos bajo el agua**, con física más lenta y pesada.
- **Atajos** con rampas escondidas en cada circuito.
- **Objetos de persecución** (un caparazón que busque al de delante).
- **Modo campeonato** con copas de cuatro carreras y puntuación.
- **Contrarreloj con fantasma** del mejor intento.

## Decisiones de arquitectura

Explicadas en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Las tres que más
condicionan el resto:

1. **Física propia en vez de Rapier.js.** Rapier es WASM y no garantiza
   resultados idénticos entre Node y el navegador, que es justo lo que
   necesita el multijugador autoritativo del Hito 3. Hay un test de
   determinismo que lo respalda.
2. **Las pistas son splines, no mallas.** Un circuito son 16 puntos de control;
   de ahí salen carretera, checkpoints, progreso, fuera de pista, respawn,
   ruta de la IA y minimapa.
3. **WiFi con QR en lugar de Bluetooth.** Safari no implementa Web Bluetooth y
   en iOS todos los navegadores usan su motor, así que por Bluetooth un iPhone
   nunca podría conectarse.
