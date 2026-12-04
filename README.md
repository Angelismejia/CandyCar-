<div align="center">

<a href="https://candy-car-39eec.web.app">
  <img src="apps/game/public/img/logo-candy-car.png" alt="CANDY CAR" width="420">
</a>

**Juego de karts arcade en 3D para navegador.**
Seis pilotos, seis mundos de dulces, derrapes con mini-turbo, planeador
y tu teléfono como volante inalámbrico.

[![CI](https://github.com/Angelismejia/CandyCar-/actions/workflows/ci.yml/badge.svg)](https://github.com/Angelismejia/CandyCar-/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-93%20✓-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-estricto-3178c6)
![Licencia](https://img.shields.io/badge/licencia-MIT-blue)

### [▶ JUGAR AHORA](https://candy-car-39eec.web.app)

**https://candy-car-39eec.web.app**

Funciona en el navegador, sin instalar nada. En el móvil, además,
se puede añadir a la pantalla de inicio y abrirse como una app.

</div>

---

## Jugar

Lo más rápido es abrir **[candy-car-39eec.web.app](https://candy-car-39eec.web.app)**.

Para desarrollar en tu equipo:

```bash
npm install
npm run dev
```

Y abres **http://localhost:5273**.

### Jugar con el móvil de volante

```bash
npm run movil
```

Sale un código QR en pantalla. Lo escaneas con el teléfono y el móvil se
convierte en volante: lo giras como si fuera el timón de verdad.

> **Por qué este comando y no `npm run dev`:** ni iPhone ni Android dejan que
> una web lea los sensores de movimiento si no está en `https`. `npm run movil`
> levanta el servidor con certificado para que funcione. La primera vez el móvil
> avisa de que el certificado no es de una autoridad conocida — es normal, lo
> firma tu propio PC. Le dices «continuar» y listo.

### Jugar directamente en el celular

Abre el juego en el navegador del teléfono y empieza una carrera: los controles
táctiles aparecen solos. No hace falta emparejar nada ni escanear un QR.

Están repartidos por pulgares. **Izquierdo:** la franja **Volante**, y nada
más, para poder girar sin soltar. **Derecho:** **Gas**, **Derrape**, **Freno**
y **Objeto**. Arriba a la derecha, lejos de los dos, el botón de **pausa** y el
de **volver a la pista** (↺): ese teletransporta, así que está donde hay que ir
a buscarlo y no donde se roza en una curva.

Esto es distinto de usar el teléfono como volante inalámbrico de una carrera
que se juega en la computadora; para ese modo, sigue los pasos de arriba.

### Instalarlo como app

En el móvil, el menú tiene un botón **Instalar app**. En Android y en el
escritorio abre el diálogo del sistema; en iPhone hay que hacerlo desde
*Compartir → Añadir a inicio*, porque Safari no ofrece otra forma. Una vez
instalado se abre a pantalla completa, sin la barra del navegador.

Las reglas y los objetos se explican dentro del juego, en **Configuración →
Cómo se juega**.

---

## Qué tiene

| | |
|---|---|
| 🏁 **6 mundos** | Reino de Caramelo · Paraíso Caribeño · Ciudad Neón · Montañas de Helado · Volcán de Chocolate · Ruta Galaxia |
| 🎮 **5 modos** | Carrera rápida · Campeonato por puntos · Contrarreloj con fantasma · Conducción libre · Entrenamiento guiado |
| 🏎️ **6 pilotos** | Cada uno con su kart y su manejo |
| 💨 **Derrape con carga** | Aguanta el derrape y suelta para el mini-turbo |
| ✈️ **Planeador** | Rampas que te lanzan y planeas hasta caer |
| 🎁 **7 objetos** | Repartidos según tu posición: quien va último recibe ataque, quien va primero defensa |
| 🤖 **Rivales con IA** | Siguen la trazada, derrapan y usan objetos |
| 🌐 **Multijugador** | Salas con código de 5 letras, hasta 8 corredores, servidor con autoridad |
| 🛋️ **Modo fiesta** | Hasta 4 móviles en una misma pantalla, a pantalla partida. Cada uno escanea el QR, pone su nombre y elige su piloto |
| 📱 **Jugar en el móvil** | Controles táctiles en pantalla o teléfono como volante inalámbrico |
| 👥 **Perfil y amigos** | Cuenta opcional, amigos, seguidores, solicitudes y **chat**, todo en tiempo real |
| 📥 **Instalable** | Se añade a la pantalla de inicio y se abre como una app, sin barra del navegador |

---

## Cómo está hecho

```
apps/
  game/          el juego          React · Three.js · Vite
  controller/    el volante        la web que abre el móvil
  server/        el servidor       Express · Socket.IO
packages/
  shared/        circuitos, objetos, tipos comunes
  physics/       el motor del kart y de la carrera
```

### Tres decisiones que explican el resto

**1 · La física es propia, no una librería.**
Se usa un paso fijo de 1/60 s y matemática determinista. El motivo es el
multijugador: el servidor y cada cliente simulan lo mismo y obtienen
*exactamente* el mismo resultado. Con un motor de física general eso no se
puede garantizar, y sin esa garantía la predicción del cliente se desincroniza
y los karts dan saltos.

**2 · Un circuito son 16 puntos.**
De esos 16 puntos sale todo por interpolación: la carretera, los bordes, las
metas, los puntos de control, el progreso de cada kart, dónde reaparece quien
se cae, la trazada que siguen los bots y el minimapa. Añadir un mundo nuevo es
escribir 16 coordenadas, no modelar una pista.

**3 · El cliente nunca dice dónde está.**
Manda lo que pulsa el jugador; el servidor decide dónde acaba cada kart. Si el
cliente mandara posiciones, cualquiera podría teletransportarse al final de la
carrera. Para que no se note el retardo, el cliente predice su propio kart y
corrige cuando llega la respuesta del servidor.

---

## Dónde vive

| Pieza | Dónde | Por qué ahí |
|---|---|---|
| El juego y el volante | **[Firebase Hosting](https://candy-car-39eec.web.app)** | Abre al instante y con certificado de verdad, que es lo que hace que los sensores del móvil funcionen sin avisos |
| El servidor de carreras | **Render** (`candycar.onrender.com`) | Socket.IO necesita un proceso vivo |
| Cuentas, amigos, progreso | **Firebase** (Auth + Firestore) | Render gratis no guarda archivos entre despliegues |

> El plan gratuito de Render duerme el servicio tras 15 minutos sin uso y tarda
> cerca de un minuto en despertar. Por eso el juego **no** está ahí: si lo
> estuviera, quien abriera el enlace vería un minuto de pantalla en blanco.
> Separados, el juego abre siempre al instante y solo el multijugador espera.

### Publicar

No hay que hacer nada a mano: **al subir a `main`, se publica solo.** El robot
de GitHub comprueba tipos, pasa los 93 tests y compila; si algo falla, **no
publica nada** y se queda la versión anterior funcionando.

Hace falta un único secreto en GitHub (*Settings → Secrets and variables →
Actions*):

| Secreto | De dónde sale |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Firebase Console → ⚙️ → Cuentas de servicio → *Generar clave privada* |

Esa cuenta de servicio necesita además el rol **Firebase Rules Admin**
(`roles/firebaserules.admin`) en *Google Cloud Console → IAM*. Sin él, el juego
se publica igual pero el último paso —subir `firestore.rules`— falla con un
`403 The caller does not have permission` y el despliegue entero sale en rojo.

---

## Contraseñas y seguridad

**Aquí no hay contraseñas guardadas.** Las gestiona Firebase Authentication en
su propia infraestructura; este código nunca las ve y la base de datos solo
guarda perfiles, amistades, chats y progreso.

Las reglas de [`firestore.rules`](firestore.rules) se aplican en los servidores
de Google, no en el navegador. Da igual que alguien abra la consola y llame a
la base de datos a mano: si la regla dice que no, no pasa. Lo que protegen:

- Por defecto, **denegar todo**. Lo que no esté permitido, no pasa.
- **Solo los amigos pueden escribirse.** Esa condición vive en la regla, no en
  la pantalla, así que no se puede saltar llamando a la base de datos por fuera
  del juego.
- Para entrar en la lista de amigos de alguien **hace falta que esa persona te
  haya mandado solicitud antes**. Sin esa condición, cualquiera podría meterse
  en la lista de quien quisiera y ganarse el derecho a escribirle.
- Las estadísticas **solo crecen, y de una en una**: impide abrir la consola y
  ponerse 9999 victorias.
- Un nombre de usuario, una vez cogido, **no se libera ni se reasigna**.
- Un mensaje enviado **no se edita ni se borra**.

> **Lo que estas reglas no resuelven:** alguien decidido podría escribir un
> script que sume victorias de una en una. Frenan lo fácil, no lo empeñado. La
> solución completa es que las estadísticas las escriba el servidor, y está
> apuntada como pendiente.

La clave de API que aparece en `.env.production` **es pública a propósito**: va
dentro del JavaScript que descarga cualquier jugador, así que esconderla no
tendría sentido. Lo que de verdad protege son las reglas de arriba.

---

## Configuración

Copia `apps/game/.env.example` a `apps/game/.env` y rellena lo que necesites.
**Todo es opcional:** sin configurar nada, el juego arranca, se corre contra la
IA, funciona el volante del móvil y se juega online. Solo se desactiva la parte
social, para que nadie necesite crear un proyecto propio de Firebase antes de
poder clonar el repositorio y programar.

---

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Juego + servidor en modo desarrollo |
| `npm run movil` | Igual, pero con `https` para los sensores del teléfono |
| `npm test` | Los 93 tests |
| `npm run typecheck` | Comprobar tipos de los cinco proyectos (las 3 apps y los 2 paquetes) |
| `npm run build:clientes` | Compilar juego y volante |
| `npm run build:hosting` | Dejar todo listo en `dist-hosting/` |
| `npm start` | Arrancar solo el servidor (es lo que ejecuta Render) |
| `npm run deploy:hosting` | Publicar el juego a mano en Firebase Hosting |
| `npm run deploy:reglas` | Publicar solo las reglas e índices de Firestore |

---

## Estado

Hitos 1, 2 y 3 terminados: se corre en los seis mundos contra la IA, el móvil
funciona como volante y el multijugador online está en pie.

Del hito 4 ya está jugable casi todo — **campeonato** por puntos,
**contrarreloj** con fantasma, **entrenamiento** guiado, **conducción libre** y
los objetos—, además de las cuentas, los amigos y los seguidores, que no
estaban en el plan. Falta lo que queda de ese hito: las **habilidades
especiales de cada piloto** (hoy son solo texto en su ficha, no hacen nada) y
el **garaje y la tienda**, que es lo único para lo que servirían las monedas
que ya se acumulan. Del hito 5 ya está la **pantalla partida y el modo fiesta** —hasta cuatro
móviles en un mismo monitor, cada uno con su vista— y el audio está empezado
(música de fondo y golpes sintetizados). Quedan más efectos de sonido y los
presets de calidad gráfica.

El detalle, en [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

Ningún botón del menú miente: lo que todavía no existe aparece atenuado con la
etiqueta del hito en el que llega.

El chat entre amigos ya tiene pantalla: se abre desde la ficha de cualquier
amigo o desde el botón **Escribir** de la lista, y los mensajes llegan solos,
sin recargar. Solo se puede escribir entre amigos, y eso lo imponen las reglas
de Firestore, no la interfaz.

---

<div align="center">

**MIT** · Hecho con 🍭

</div>
