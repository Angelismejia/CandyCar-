/**
 * Protocolo del multijugador online.
 *
 * Dos ideas gobiernan todo lo que hay aquí:
 *
 * 1. **El cliente manda intenciones, no posiciones.** Nunca se envía «estoy
 *    en estas coordenadas», solo «estoy pisando el acelerador y girando a la
 *    derecha». Si el cliente mandara posiciones, cualquiera podría escribir
 *    las que quisiera y teletransportarse hasta la meta.
 *
 * 2. **Las instantáneas son arrays, no objetos.** Un `{position:{x,y,z}}` por
 *    kart ocupa unas 10 veces más que `[x,y,z]` una vez serializado a JSON, y
 *    esto se envía 20 veces por segundo a 8 jugadores. La diferencia entre un
 *    formato cómodo y uno compacto son kilobytes por segundo y por jugador.
 */

import type { Difficulty, RacePhase } from './types.js';
import type { TrackId } from './track.js';

/** Un hueco de la sala: jugador humano, bot o vacío. */
export interface RoomSlot {
  index: number;
  /** Id del corredor. Estable durante toda la sala. */
  racerId: string;
  kind: 'humano' | 'bot' | 'vacio';
  name: string;
  characterId: string;
  kartColor: number;
  listo: boolean;
  /** true si es quien manda en la sala. */
  anfitrion: boolean;
  /** Latencia medida, en ms. Null si aún no se sabe. */
  pingMs: number | null;
  /** true si se desconectó y está en periodo de gracia. */
  desconectado: boolean;
}

export interface RoomSettings {
  trackId: TrackId;
  laps: number;
  difficulty: Difficulty;
  /** Rellenar los huecos libres con bots al empezar. */
  rellenarConBots: boolean;
  /** Máximo de corredores, humanos y bots incluidos. */
  maxCorredores: number;
  /** Las salas privadas no salen en el listado. */
  privada: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  trackId: 'candy-kingdom',
  laps: 3,
  difficulty: 'normal',
  rellenarConBots: true,
  maxCorredores: 8,
  privada: false,
};

/** Lo que ve un cliente de la sala en la que está. */
export interface RoomState {
  code: string;
  fase: 'lobby' | 'carrera' | 'resultados';
  settings: RoomSettings;
  slots: RoomSlot[];
  /** Id del corredor que es anfitrión. */
  anfitrionId: string;
  /** Segundos que faltan para arrancar, o null si no se ha dado la salida. */
  cuentaAtras: number | null;
}

/** Fila del listado de salas públicas. */
export interface RoomSummary {
  code: string;
  anfitrion: string;
  jugadores: number;
  maxCorredores: number;
  trackId: TrackId;
  laps: number;
  fase: RoomState['fase'];
}

// ---------------------------------------------------------------------------
// Instantáneas de estado
// ---------------------------------------------------------------------------

/**
 * Estado de un kart dentro de una instantánea, en formato compacto.
 *
 * Orden de los campos (no cambiarlo sin cambiar las dos puntas):
 *   0 x, 1 y, 2 z, 3 yaw, 4 roll, 5 pitch,
 *   6 velocidad hacia adelante, 7 ángulo de ruedas, 8 giro de ruedas,
 *   9 banderas, 10 vuelta, 11 posición en carrera, 12 monedas
 *
 * `banderas` empaqueta los booleanos en un solo número con operaciones de
 * bits: siete campos que ocuparían siete valores viajan en uno.
 */
export type SnapshotRacer = number[];

export const BANDERA = {
  derrapando: 1 << 0,
  enElAire: 1 << 1,
  fueraDePista: 1 << 2,
  conImpulso: 1 << 3,
  conEscudo: 1 << 4,
  sinControl: 1 << 5,
  terminado: 1 << 6,
  vistaSalpicada: 1 << 7,
  pocoAgarre: 1 << 8,
} as const;

export interface Snapshot {
  /** Número de instantánea, creciente. Sirve para descartar las atrasadas. */
  n: number;
  /** Reloj del servidor en ms. */
  t: number;
  /** Tiempo de carrera en ms. */
  carrera: number;
  fase: RacePhase;
  /** Segundos de cuenta atrás, redondeados a dos decimales. */
  cuenta: number;
  /** Un array por corredor, en el mismo orden que los slots de la sala. */
  karts: SnapshotRacer[];
  /**
   * Última entrada procesada de CADA jugador humano, por id.
   * Es la pieza que permite reconciliar: el cliente sabe qué entradas suyas
   * ya están incluidas en esta foto y cuáles le quedan por volver a aplicar.
   */
  ack: Record<string, number>;
  /**
   * Obstáculos vivos: [id, tipo, x, z].
   *
   * `tipo` siempre vale 1 (el charco). Habia tambien una burbuja, que se
   * quito del juego; el hueco se mantiene en la trama para no cambiar el
   * formato que ya hablan clientes y servidor.
   */
  peligros: number[][];
  /** Golpes recientes: [índice de corredor, id de obstáculo, tiempo de carrera ms]. */
  obstacleHits: number[][];
  /** Índices de cajas recogidas (recargando). */
  cajasOcultas: number[];
  /** Índices de monedas recogidas. */
  monedasOcultas: number[];
}

// ---------------------------------------------------------------------------
// Nombres de evento
// ---------------------------------------------------------------------------

/** Lo que envía un cliente de juego al servidor. */
export const SALA = {
  crear: 'sala:crear',
  unirse: 'sala:unirse',
  salir: 'sala:salir',
  listar: 'sala:listar',
  /** Cambiar personaje, color o nombre. */
  elegir: 'sala:elegir',
  listo: 'sala:listo',
  /** Solo el anfitrión: cambia las reglas. */
  ajustes: 'sala:ajustes',
  /** Solo el anfitrión: empieza la carrera. */
  empezar: 'sala:empezar',
  /** Entrada del jugador durante la carrera. */
  entrada: 'sala:entrada',
  /** Medida de latencia. */
  ping: 'sala:ping',
  /** Volver al lobby tras la carrera. */
  revancha: 'sala:revancha',
} as const;

/** Lo que envía el servidor a los clientes de una sala. */
export const SALA_SRV = {
  estado: 'salactrl:estado',
  listado: 'salactrl:listado',
  instantanea: 'salactrl:instantanea',
  empezando: 'salactrl:empezando',
  resultados: 'salactrl:resultados',
  pong: 'salactrl:pong',
  error: 'salactrl:error',
  expulsado: 'salactrl:expulsado',
} as const;

/** Respuesta a crear o unirse. */
export interface JoinRoomResult {
  ok: boolean;
  error?: string;
  code?: string;
  /** Id que tendrá este jugador como corredor. */
  racerId?: string;
  /** Token para recuperar el sitio si se cae la conexión. */
  token?: string;
}

/** Hz a los que el servidor manda instantáneas. Repetido aquí por comodidad. */
export const SNAPSHOT_INTERVAL_MS = 50;

/** Cuánto se retrasa el cliente al dibujar a los demás, en ms.
 *
 * Dibujar al rival en su última posición conocida produce saltos cada vez que
 * llega un paquete. Si en cambio se dibuja 100 ms «en el pasado», siempre hay
 * dos instantáneas entre las que interpolar y el movimiento sale continuo.
 * El precio es ver a los rivales 100 ms atrasados, que nadie nota.
 */
export const RETRASO_INTERPOLACION_MS = 100;

/** Segundos que se guarda el sitio de alguien que se desconecta. */
export const GRACIA_DESCONEXION_S = 45;
