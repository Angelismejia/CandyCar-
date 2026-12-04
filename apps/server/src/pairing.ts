/**
 * Registro de sesiones de emparejamiento PC <-> telefono.
 *
 * Reglas de seguridad que aplica esta pieza, y por que cada una:
 *
 *  - Los codigos son de 6 digitos y caducan. Un codigo corto es comodo de
 *    teclear pero facil de adivinar por fuerza bruta, asi que caduca pronto y
 *    cada socket solo tiene unos pocos intentos.
 *  - Cada mando se engancha a UN hueco concreto y recibe un token largo. A
 *    partir de ahi solo manda entradas a su hueco: el telefono de un jugador
 *    nunca puede conducir el kart de otro.
 *  - Las entradas vienen limitadas en frecuencia. Un cliente modificado no
 *    puede inundar al servidor ni acelerar su kart mandando mas paquetes.
 *  - Todo lo que llega se valida y se recorta. Nunca se confia en que el
 *    numero que manda el movil este entre -1 y 1.
 */

import { randomBytes, randomInt } from 'node:crypto';
import type {
  ControllerSlot,
  ControllerSource,
  InputState,
  PairingSessionInfo,
} from '@candy-car/shared';
import { NEUTRAL_INPUT, PAIRING_CODE_LENGTH } from '@candy-car/shared';

export interface ControllerConnection {
  socketId: string;
  slotId: string;
  name: string;
  source: ControllerSource;
  /** Piloto elegido en el movil, o cadena vacia si no eligio. */
  personaje: string;
  token: string;
  /** Ultimo numero de secuencia aceptado: descarta paquetes desordenados. */
  lastSeq: number;
  /** Marca de tiempo del servidor de la ultima entrada aceptada. */
  lastInputAt: number;
  /** Contador de la ventana de limitacion de frecuencia. */
  ventanaInicio: number;
  ventanaCuenta: number;
}

export interface Session {
  sessionId: string;
  code: string;
  hostSocketId: string;
  createdAt: number;
  expiresAt: number;
  slots: ControllerSlot[];
  /** socketId del mando -> conexion. */
  controllers: Map<string, ControllerConnection>;
  /** token -> slotId, para reconectar sin volver a escanear. */
  tokens: Map<string, string>;
}

export interface JoinOutcome {
  ok: boolean;
  error?: string;
  connection?: ControllerConnection;
  session?: Session;
}

/** Entradas por segundo que se aceptan de un mando antes de descartar. */
const MAX_INPUTS_POR_SEGUNDO = 60;
/** Intentos de codigo fallidos antes de bloquear a ese socket. */
const MAX_INTENTOS = 6;

export class PairingRegistry {
  private sessions = new Map<string, Session>();
  /** code -> sessionId. */
  private porCodigo = new Map<string, string>();
  /** socketId del mando -> sessionId. */
  private porMando = new Map<string, string>();
  /** socketId -> intentos fallidos de emparejamiento. */
  private intentos = new Map<string, number>();

  constructor(private ttlMs: number) {}

  /** Crea una sesion para un PC. Un PC solo puede tener una activa. */
  create(
    hostSocketId: string,
    slots: ControllerSlot[],
    info: Omit<PairingSessionInfo, 'sessionId' | 'code' | 'expiresAt'>,
  ): { session: Session; info: PairingSessionInfo } {
    this.closeByHost(hostSocketId);
    this.purge();

    const sessionId = randomBytes(16).toString('hex');
    const code = this.generarCodigoUnico();
    const now = Date.now();

    const session: Session = {
      sessionId,
      code,
      hostSocketId,
      createdAt: now,
      expiresAt: now + this.ttlMs,
      slots: slots.map((s) => ({ ...s, takenBy: null })),
      controllers: new Map(),
      tokens: new Map(),
    };

    this.sessions.set(sessionId, session);
    this.porCodigo.set(code, sessionId);

    return {
      session,
      info: {
        ...info,
        sessionId,
        code,
        expiresAt: session.expiresAt,
      },
    };
  }

  /** Engancha un mando a un hueco libre. */
  join(
    socketId: string,
    codeOrToken: string,
    name: string,
    source: ControllerSource,
    /** Piloto que ha elegido en el movil. Vacio = lo decide el juego. */
    personaje = '',
  ): JoinOutcome {
    this.purge();

    const fallidos = this.intentos.get(socketId) ?? 0;
    if (fallidos >= MAX_INTENTOS) {
      return { ok: false, error: 'Demasiados intentos. Vuelve a escanear el código QR.' };
    }

    const limpio = codeOrToken.trim();

    // Primero probamos como token de reconexion, luego como codigo.
    let session: Session | undefined;
    let slotReservado: string | undefined;

    for (const s of this.sessions.values()) {
      const slot = s.tokens.get(limpio);
      if (slot) {
        session = s;
        slotReservado = slot;
        break;
      }
    }

    if (!session) {
      const sessionId = this.porCodigo.get(limpio.toUpperCase());
      if (sessionId) session = this.sessions.get(sessionId);
    }

    if (!session) {
      this.intentos.set(socketId, fallidos + 1);
      return { ok: false, error: 'Código no válido o caducado.' };
    }

    if (Date.now() > session.expiresAt) {
      this.close(session.sessionId);
      return { ok: false, error: 'El código ha caducado. Genera uno nuevo en el PC.' };
    }

    // Hueco: el reservado por el token, o el primero libre.
    const slot = slotReservado
      ? session.slots.find((s) => s.slotId === slotReservado)
      : session.slots.find((s) => s.takenBy === null);

    if (!slot) {
      return { ok: false, error: 'No quedan huecos libres en esta partida.' };
    }

    // Si el hueco lo ocupaba otro socket (reconexion), lo soltamos.
    if (slot.takenBy && slot.takenBy !== socketId) {
      this.detach(slot.takenBy);
    }

    const token = slotReservado
      ? limpio
      : randomBytes(24).toString('hex');

    const connection: ControllerConnection = {
      socketId,
      slotId: slot.slotId,
      name: sanearNombre(name),
      source,
      personaje,
      token,
      lastSeq: 0,
      lastInputAt: Date.now(),
      ventanaInicio: Date.now(),
      ventanaCuenta: 0,
    };

    slot.takenBy = socketId;
    session.controllers.set(socketId, connection);
    session.tokens.set(token, slot.slotId);
    this.porMando.set(socketId, session.sessionId);
    this.intentos.delete(socketId);

    return { ok: true, connection, session };
  }

  /**
   * Valida y acepta una entrada de mando.
   * Devuelve la entrada saneada, o null si hay que descartarla.
   */
  acceptInput(
    socketId: string,
    seq: unknown,
    t: unknown,
    input: unknown,
  ): { session: Session; connection: ControllerConnection; input: InputState } | null {
    const sessionId = this.porMando.get(socketId);
    if (!sessionId) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const connection = session.controllers.get(socketId);
    if (!connection) return null;

    // Limitacion de frecuencia por ventana de un segundo.
    const ahora = Date.now();
    if (ahora - connection.ventanaInicio >= 1000) {
      connection.ventanaInicio = ahora;
      connection.ventanaCuenta = 0;
    }
    connection.ventanaCuenta++;
    if (connection.ventanaCuenta > MAX_INPUTS_POR_SEGUNDO) return null;

    // Numero de secuencia: descarta lo que llegue desordenado o repetido.
    const n = typeof seq === 'number' && Number.isFinite(seq) ? Math.floor(seq) : -1;
    if (n <= connection.lastSeq) return null;
    connection.lastSeq = n;
    connection.lastInputAt = ahora;
    void t;

    return { session, connection, input: sanearEntrada(input) };
  }

  getByController(socketId: string): { session: Session; connection: ControllerConnection } | null {
    const sessionId = this.porMando.get(socketId);
    if (!sessionId) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const connection = session.controllers.get(socketId);
    if (!connection) return null;
    return { session, connection };
  }

  getByHost(hostSocketId: string): Session | null {
    for (const s of this.sessions.values()) {
      if (s.hostSocketId === hostSocketId) return s;
    }
    return null;
  }

  /** Desengancha un mando, dejando su token valido para reconectar. */
  detach(socketId: string): { session: Session; connection: ControllerConnection } | null {
    const encontrado = this.getByController(socketId);
    if (!encontrado) return null;
    const { session, connection } = encontrado;

    const slot = session.slots.find((s) => s.slotId === connection.slotId);
    if (slot) slot.takenBy = null;
    session.controllers.delete(socketId);
    this.porMando.delete(socketId);
    return { session, connection };
  }

  closeByHost(hostSocketId: string): Session | null {
    const session = this.getByHost(hostSocketId);
    if (!session) return null;
    this.close(session.sessionId);
    return session;
  }

  close(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    for (const socketId of session.controllers.keys()) this.porMando.delete(socketId);
    this.porCodigo.delete(session.code);
    this.sessions.delete(sessionId);
  }

  /** Limpia sesiones caducadas. Se llama en cada operacion y por temporizador. */
  purge(): void {
    const ahora = Date.now();
    for (const [id, s] of this.sessions) {
      if (ahora > s.expiresAt && s.controllers.size === 0) {
        this.porCodigo.delete(s.code);
        this.sessions.delete(id);
      }
    }
  }

  get stats(): { sesiones: number; mandos: number } {
    let mandos = 0;
    for (const s of this.sessions.values()) mandos += s.controllers.size;
    return { sesiones: this.sessions.size, mandos };
  }

  private generarCodigoUnico(): string {
    for (let intento = 0; intento < 50; intento++) {
      let code = '';
      for (let i = 0; i < PAIRING_CODE_LENGTH; i++) code += String(randomInt(0, 10));
      if (!this.porCodigo.has(code)) return code;
    }
    // Practicamente imposible, pero no dejamos el servidor en un bucle.
    return randomBytes(4).toString('hex').toUpperCase().slice(0, PAIRING_CODE_LENGTH);
  }
}

/** Recorta y limpia el nombre que escribe el jugador en el movil. */
function sanearNombre(name: unknown): string {
  if (typeof name !== 'string') return 'Jugador';
  const limpio = name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return limpio.length > 0 ? limpio : 'Jugador';
}

/**
 * Convierte lo que sea que haya mandado el movil en un InputState valido.
 * Nunca se confia en el cliente: todo numero se recorta a su rango.
 */
function sanearEntrada(raw: unknown): InputState {
  if (typeof raw !== 'object' || raw === null) return { ...NEUTRAL_INPUT };
  const o = raw as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number): number => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
    return n < min ? min : n > max ? max : n;
  };
  return {
    steer: num(o.steer, -1, 1),
    throttle: num(o.throttle, 0, 1),
    brake: num(o.brake, 0, 1),
    drift: o.drift === true,
    item: o.item === true,
    nitro: o.nitro === true,
    respawn: o.respawn === true,
  };
}
