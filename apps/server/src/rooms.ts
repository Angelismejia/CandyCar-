/**
 * Salas de multijugador online.
 *
 * El servidor es el árbitro: aquí corre la única simulación que cuenta. Los
 * clientes mandan lo que están pulsando y reciben instantáneas del mundo; si
 * un cliente dice que está en la meta y el servidor no lo tiene ahí, gana el
 * servidor. Esa es toda la defensa contra las trampas, y por eso la
 * simulación vive en `packages/physics`, que corre igual en Node que en el
 * navegador.
 *
 * El bucle va a paso fijo de 1/60 s con acumulador: si el proceso se retrasa
 * (recolector de basura, el sistema operativo), recupera dando varios pasos
 * seguidos en vez de dar uno más largo. Un paso largo haría que los karts
 * atravesaran paredes.
 */

import { randomBytes, randomInt } from 'node:crypto';
import {
  BANDERA,
  DEFAULT_ROOM_SETTINGS,
  MAX_PLAYERS_PER_ROOM,
  NEUTRAL_INPUT,
  PHYSICS_STEP,
  getCharacter,
  getTrack,
  type InputState,
  type RaceResultRow,
  type RoomSettings,
  type RoomSlot,
  type RoomState,
  type RoomSummary,
  type Snapshot,
} from '@candy-car/shared';
import { RaceSimulation, type RacerSetup } from '@candy-car/physics';

/** Un jugador humano dentro de una sala. */
export interface Jugador {
  racerId: string;
  socketId: string;
  name: string;
  characterId: string;
  kartColor: number;
  listo: boolean;
  /** Token para recuperar el sitio tras una caída. */
  token: string;
  pingMs: number | null;
  /** Momento en que se desconectó, o null si está conectado. */
  desconectadoEn: number | null;
  /** Última entrada recibida y su número de secuencia. */
  input: InputState;
  seq: number;
}

const NOMBRES_BOT = ['Lola', 'Rafa', 'Nina', 'Teo', 'Bebo', 'Yari', 'Kiko'];
const PERSONAJES_BOT = ['mandy', 'andy', 'caily', 'luna', 'sol', 'candy', 'mandy'];

export class Room {
  readonly code: string;
  readonly creada = Date.now();
  settings: RoomSettings = { ...DEFAULT_ROOM_SETTINGS };
  fase: RoomState['fase'] = 'lobby';
  anfitrionId: string;

  /** racerId -> jugador. El orden de inserción es el de los huecos. */
  readonly jugadores = new Map<string, Jugador>();
  /** Simulación autoritativa. Solo existe mientras hay carrera. */
  sim: RaceSimulation | null = null;
  /** Orden de corredores en la simulación: fija al empezar. */
  ordenCorredores: string[] = [];

  snapshotN = 0;
  resultados: RaceResultRow[] | null = null;
  /** Segundos que faltan para que arranque, o null. */
  cuentaAtrasInicio: number | null = null;

  private acumulador = 0;
  private ultimoTick = Date.now();

  constructor(code: string, anfitrion: Jugador) {
    this.code = code;
    this.anfitrionId = anfitrion.racerId;
    this.jugadores.set(anfitrion.racerId, anfitrion);
  }

  get humanosConectados(): number {
    let n = 0;
    for (const j of this.jugadores.values()) if (j.desconectadoEn === null) n++;
    return n;
  }

  get vacia(): boolean {
    return this.humanosConectados === 0;
  }

  /** Huecos tal y como los ve el cliente. */
  slots(): RoomSlot[] {
    const lista: RoomSlot[] = [];
    let i = 0;
    for (const j of this.jugadores.values()) {
      lista.push({
        index: i++,
        racerId: j.racerId,
        kind: 'humano',
        name: j.name,
        characterId: j.characterId,
        kartColor: j.kartColor,
        listo: j.listo,
        anfitrion: j.racerId === this.anfitrionId,
        pingMs: j.pingMs,
        desconectado: j.desconectadoEn !== null,
      });
    }

    // Los bots que se añadirían al empezar se enseñan ya, para que el lobby
    // muestre la parrilla real y no una promesa.
    if (this.settings.rellenarConBots) {
      const libres = this.settings.maxCorredores - lista.length;
      for (let b = 0; b < libres; b++) {
        lista.push({
          index: i++,
          racerId: `bot-${b + 1}`,
          kind: 'bot',
          name: NOMBRES_BOT[b % NOMBRES_BOT.length]!,
          characterId: PERSONAJES_BOT[b % PERSONAJES_BOT.length]!,
          kartColor: (b + 1) % 4,
          listo: true,
          anfitrion: false,
          pingMs: null,
          desconectado: false,
        });
      }
    }

    return lista;
  }

  estado(): RoomState {
    return {
      code: this.code,
      fase: this.fase,
      settings: this.settings,
      slots: this.slots(),
      anfitrionId: this.anfitrionId,
      cuentaAtras: this.cuentaAtrasInicio,
    };
  }

  resumen(): RoomSummary {
    const anfitrion = this.jugadores.get(this.anfitrionId);
    return {
      code: this.code,
      anfitrion: anfitrion?.name ?? 'Alguien',
      jugadores: this.humanosConectados,
      maxCorredores: this.settings.maxCorredores,
      trackId: this.settings.trackId,
      laps: this.settings.laps,
      fase: this.fase,
    };
  }

  /** ¿Pueden empezar? Todos los humanos conectados deben estar listos. */
  puedeEmpezar(): { ok: boolean; motivo?: string } {
    if (this.fase === 'carrera') return { ok: false, motivo: 'La carrera ya ha empezado.' };
    if (this.humanosConectados === 0) return { ok: false, motivo: 'No hay nadie en la sala.' };
    for (const j of this.jugadores.values()) {
      if (j.desconectadoEn === null && !j.listo) {
        return { ok: false, motivo: `${j.name} todavía no está listo.` };
      }
    }
    return { ok: true };
  }

  /** Monta la simulación y arranca la carrera. */
  empezar(): void {
    const corredores: RacerSetup[] = [];
    this.ordenCorredores = [];

    for (const j of this.jugadores.values()) {
      if (j.desconectadoEn !== null) continue;
      corredores.push({
        id: j.racerId,
        name: j.name,
        kind: 'humano',
        characterId: j.characterId,
        kartColor: j.kartColor,
        difficulty: this.settings.difficulty,
      });
      this.ordenCorredores.push(j.racerId);
      j.input = { ...NEUTRAL_INPUT };
      j.seq = 0;
    }

    if (this.settings.rellenarConBots) {
      const libres = this.settings.maxCorredores - corredores.length;
      for (let b = 0; b < libres; b++) {
        const id = `bot-${b + 1}`;
        corredores.push({
          id,
          name: NOMBRES_BOT[b % NOMBRES_BOT.length]!,
          kind: 'bot',
          characterId: PERSONAJES_BOT[b % PERSONAJES_BOT.length]!,
          kartColor: (b + 1) % 4,
          difficulty: this.settings.difficulty,
        });
        this.ordenCorredores.push(id);
      }
    }

    // Semilla derivada del código de sala: todos los clientes pueden generar
    // exactamente los mismos objetos y el mismo comportamiento de los bots.
    const semilla = [...this.code].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;

    this.sim = new RaceSimulation({
      trackId: this.settings.trackId,
      laps: this.settings.laps,
      racers: corredores,
      seed: semilla,
    });
    this.fase = 'carrera';
    this.resultados = null;
    this.snapshotN = 0;
    this.acumulador = 0;
    this.ultimoTick = Date.now();
    this.cuentaAtrasInicio = null;
  }

  /** Guarda la intención de un jugador. Se aplicará en el siguiente paso. */
  recibirEntrada(racerId: string, seq: number, input: InputState): void {
    const j = this.jugadores.get(racerId);
    if (!j) return;
    // Descartamos lo que llegue atrasado: con WebSocket es raro, pero tras
    // una reconexión pasa, y aplicar una entrada vieja da un tirón.
    if (seq <= j.seq) return;
    j.seq = seq;
    j.input = input;
  }

  /**
   * Avanza la simulación con el tiempo real transcurrido.
   * Devuelve true si la carrera acaba de terminar.
   */
  tick(): boolean {
    if (!this.sim || this.fase !== 'carrera') return false;

    const ahora = Date.now();
    const dt = Math.min((ahora - this.ultimoTick) / 1000, 0.25);
    this.ultimoTick = ahora;
    this.acumulador += dt;

    let pasos = 0;
    while (this.acumulador >= PHYSICS_STEP && pasos < 8) {
      for (const j of this.jugadores.values()) {
        // Un jugador caído no sigue acelerando solo: su kart frena y lo
        // adelantan, pero no se queda clavado en mitad de la pista.
        const input = j.desconectadoEn === null ? j.input : { ...NEUTRAL_INPUT };
        this.sim.setInput(j.racerId, input, j.seq);
      }
      this.sim.fixedStep(PHYSICS_STEP);
      this.acumulador -= PHYSICS_STEP;
      pasos++;
    }
    if (pasos === 8) this.acumulador = 0;

    if (this.sim.phase === 'terminada') {
      this.resultados = this.sim.results();
      this.fase = 'resultados';
      return true;
    }
    return false;
  }

  /** Construye la instantánea que se manda a los clientes. */
  instantanea(): Snapshot | null {
    const sim = this.sim;
    if (!sim) return null;

    const karts = this.ordenCorredores.map((id) => {
      const r = sim.getRacer(id);
      if (!r) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0];
      const s = r.sim.state;

      let banderas = 0;
      if (s.drifting) banderas |= BANDERA.derrapando;
      if (s.airborne) banderas |= BANDERA.enElAire;
      if (s.offRoad) banderas |= BANDERA.fueraDePista;
      if (s.boostTime > 0) banderas |= BANDERA.conImpulso;
      if (s.shieldTime > 0) banderas |= BANDERA.conEscudo;
      if (s.spinOutTime > 0) banderas |= BANDERA.sinControl;
      if (s.screenSplatterTime > 0) banderas |= BANDERA.vistaSalpicada;
      if (s.lowGripTime > 0) banderas |= BANDERA.pocoAgarre;
      if (r.progress.finished) banderas |= BANDERA.terminado;

      // Dos decimales bastan: un centímetro de precisión en un kart de 2 m.
      const r2 = (n: number): number => Math.round(n * 100) / 100;
      return [
        r2(s.position.x),
        r2(s.position.y),
        r2(s.position.z),
        r2(s.yaw),
        r2(s.roll),
        r2(s.pitch),
        r2(s.speed),
        r2(s.steerAngle),
        r2(s.wheelSpin),
        banderas,
        r.progress.lap,
        r.progress.position,
        r.progress.coins,
      ];
    });

    const ack: Record<string, number> = {};
    for (const j of this.jugadores.values()) ack[j.racerId] = j.seq;

    return {
      n: ++this.snapshotN,
      t: Date.now(),
      carrera: Math.round(sim.raceTimeMs),
      fase: sim.phase,
      cuenta: Math.round(sim.countdown * 100) / 100,
      karts,
      ack,
      peligros: sim.peligros.map((p) => [
        p.id,
        1,
        Math.round(p.x * 10) / 10,
        Math.round(p.z * 10) / 10,
      ]),
      obstacleHits: sim.obstacleImpactLog
        .filter((hit) => sim.raceTimeMs / 1000 - hit.time < 0.35)
        .map((hit) => [
          sim.racers.findIndex((r) => r.setup.id === hit.racerId),
          hit.obstacleId,
          Math.round(hit.time * 1000),
        ]),
      cajasOcultas: sim.cajas
        .map((c, i) => (c.disponibleEn > sim.elapsed ? i : -1))
        .filter((i) => i >= 0),
      monedasOcultas: sim.monedas
        .map((m, i) => (m.disponibleEn > sim.elapsed ? i : -1))
        .filter((i) => i >= 0),
    };
  }

  /** Vuelve al lobby para otra carrera. */
  revancha(): void {
    this.sim = null;
    this.fase = 'lobby';
    this.resultados = null;
    for (const j of this.jugadores.values()) j.listo = false;
  }
}

// ---------------------------------------------------------------------------

export class RoomRegistry {
  private salas = new Map<string, Room>();
  /** socketId -> código de sala. */
  private porSocket = new Map<string, string>();
  /** token -> {code, racerId}, para reconectar. */
  private tokens = new Map<string, { code: string; racerId: string }>();

  crear(socketId: string, nombre: string, characterId: string, kartColor: number): Room {
    const code = this.codigoLibre();
    const jugador = this.nuevoJugador(socketId, nombre, characterId, kartColor);
    const sala = new Room(code, jugador);
    this.salas.set(code, sala);
    this.porSocket.set(socketId, code);
    this.tokens.set(jugador.token, { code, racerId: jugador.racerId });
    return sala;
  }

  unirse(
    socketId: string,
    code: string,
    nombre: string,
    characterId: string,
    kartColor: number,
  ): { ok: boolean; error?: string; sala?: Room; jugador?: Jugador } {
    const sala = this.salas.get(code.toUpperCase().trim());
    if (!sala) return { ok: false, error: 'No existe ninguna sala con ese código.' };
    if (sala.fase === 'carrera') {
      return { ok: false, error: 'Esa carrera ya ha empezado. Espera a la siguiente.' };
    }
    if (sala.humanosConectados >= sala.settings.maxCorredores) {
      return { ok: false, error: 'La sala está llena.' };
    }

    const jugador = this.nuevoJugador(socketId, nombre, characterId, kartColor);
    sala.jugadores.set(jugador.racerId, jugador);
    this.porSocket.set(socketId, sala.code);
    this.tokens.set(jugador.token, { code: sala.code, racerId: jugador.racerId });
    return { ok: true, sala, jugador };
  }

  /** Recupera el sitio de alguien que se cayó. */
  reconectar(socketId: string, token: string): { sala: Room; jugador: Jugador } | null {
    const ref = this.tokens.get(token);
    if (!ref) return null;
    const sala = this.salas.get(ref.code);
    if (!sala) return null;
    const jugador = sala.jugadores.get(ref.racerId);
    if (!jugador) return null;

    jugador.socketId = socketId;
    jugador.desconectadoEn = null;
    this.porSocket.set(socketId, sala.code);
    return { sala, jugador };
  }

  salaDe(socketId: string): Room | null {
    const code = this.porSocket.get(socketId);
    return code ? (this.salas.get(code) ?? null) : null;
  }

  jugadorDe(socketId: string): { sala: Room; jugador: Jugador } | null {
    const sala = this.salaDe(socketId);
    if (!sala) return null;
    for (const j of sala.jugadores.values()) {
      if (j.socketId === socketId) return { sala, jugador: j };
    }
    return null;
  }

  /** Marca a alguien como desconectado, sin quitarle el sitio todavía. */
  desconectar(socketId: string): { sala: Room; jugador: Jugador } | null {
    const encontrado = this.jugadorDe(socketId);
    if (!encontrado) return null;
    const { sala, jugador } = encontrado;
    jugador.desconectadoEn = Date.now();
    jugador.listo = false;
    this.porSocket.delete(socketId);

    // Si se cae el anfitrión, manda el siguiente conectado. Sin esto, la sala
    // se quedaría sin nadie que pueda dar la salida.
    if (sala.anfitrionId === jugador.racerId) {
      for (const otro of sala.jugadores.values()) {
        if (otro.desconectadoEn === null) {
          sala.anfitrionId = otro.racerId;
          break;
        }
      }
    }
    return encontrado;
  }

  /** Saca a alguien de su sala a propósito. */
  salir(socketId: string): Room | null {
    const encontrado = this.jugadorDe(socketId);
    if (!encontrado) return null;
    const { sala, jugador } = encontrado;
    sala.jugadores.delete(jugador.racerId);
    this.tokens.delete(jugador.token);
    this.porSocket.delete(socketId);

    if (sala.anfitrionId === jugador.racerId) {
      const siguiente = [...sala.jugadores.values()].find((j) => j.desconectadoEn === null);
      if (siguiente) sala.anfitrionId = siguiente.racerId;
    }
    if (sala.jugadores.size === 0) this.salas.delete(sala.code);
    return sala;
  }

  publicas(): RoomSummary[] {
    return [...this.salas.values()]
      .filter((s) => !s.settings.privada && s.fase !== 'carrera' && s.humanosConectados > 0)
      .sort((a, b) => b.humanosConectados - a.humanosConectados)
      .slice(0, 24)
      .map((s) => s.resumen());
  }

  todas(): Room[] {
    return [...this.salas.values()];
  }

  /** Cierra salas vacías y expulsa a quien lleva demasiado desconectado. */
  limpiar(graciaMs: number): void {
    const ahora = Date.now();
    for (const sala of this.salas.values()) {
      for (const j of [...sala.jugadores.values()]) {
        if (j.desconectadoEn !== null && ahora - j.desconectadoEn > graciaMs) {
          sala.jugadores.delete(j.racerId);
          this.tokens.delete(j.token);
        }
      }
      if (sala.jugadores.size === 0) this.salas.delete(sala.code);
    }
  }

  get stats(): { salas: number; jugadores: number } {
    let jugadores = 0;
    for (const s of this.salas.values()) jugadores += s.humanosConectados;
    return { salas: this.salas.size, jugadores };
  }

  private nuevoJugador(
    socketId: string,
    nombre: string,
    characterId: string,
    kartColor: number,
  ): Jugador {
    return {
      racerId: `j-${randomBytes(5).toString('hex')}`,
      socketId,
      name: sanearNombre(nombre),
      characterId: getCharacter(characterId).id,
      kartColor: Number.isFinite(kartColor) ? Math.abs(Math.floor(kartColor)) % 4 : 0,
      listo: false,
      token: randomBytes(24).toString('hex'),
      pingMs: null,
      desconectadoEn: null,
      input: { ...NEUTRAL_INPUT },
      seq: 0,
    };
  }

  /** Códigos de 5 letras: más fáciles de dictar por voz que los números. */
  private codigoLibre(): string {
    const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O: se confunden con 1 y 0
    for (let intento = 0; intento < 60; intento++) {
      let code = '';
      for (let i = 0; i < 5; i++) code += letras[randomInt(0, letras.length)];
      if (!this.salas.has(code)) return code;
    }
    return randomBytes(3).toString('hex').toUpperCase();
  }
}

function sanearNombre(nombre: unknown): string {
  if (typeof nombre !== 'string') return 'Jugador';
  const limpio = nombre.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return limpio.length > 0 ? limpio : 'Jugador';
}

/** Valida y recorta los ajustes que manda el anfitrión. */
export function sanearAjustes(crudo: unknown, actuales: RoomSettings): RoomSettings {
  const o = (crudo ?? {}) as Record<string, unknown>;
  const pista = typeof o.trackId === 'string' ? o.trackId : actuales.trackId;
  let trackId = actuales.trackId;
  try {
    trackId = getTrack(pista as RoomSettings['trackId']).id;
  } catch {
    trackId = actuales.trackId;
  }

  const laps =
    typeof o.laps === 'number' && Number.isFinite(o.laps)
      ? Math.min(7, Math.max(1, Math.floor(o.laps)))
      : actuales.laps;

  const dificultades = ['facil', 'normal', 'dificil', 'experto'];
  const difficulty = dificultades.includes(o.difficulty as string)
    ? (o.difficulty as RoomSettings['difficulty'])
    : actuales.difficulty;

  const maxCorredores =
    typeof o.maxCorredores === 'number' && Number.isFinite(o.maxCorredores)
      ? Math.min(MAX_PLAYERS_PER_ROOM, Math.max(2, Math.floor(o.maxCorredores)))
      : actuales.maxCorredores;

  return {
    trackId,
    laps,
    difficulty,
    rellenarConBots:
      typeof o.rellenarConBots === 'boolean' ? o.rellenarConBots : actuales.rellenarConBots,
    maxCorredores,
    privada: typeof o.privada === 'boolean' ? o.privada : actuales.privada,
  };
}
