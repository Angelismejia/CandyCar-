/**
 * Carrera online vista desde el cliente.
 *
 * El problema de fondo: el servidor es quien decide, pero está a 30-150 ms de
 * distancia. Si el cliente esperara su respuesta para mover el kart, el juego
 * se sentiría pegajoso; si no la esperara nunca, cada jugador vería una
 * carrera distinta. La solución es repartir el trabajo en tres mecanismos:
 *
 * 1. **Predicción.** Tu kart se mueve en cuanto pulsas, aplicando tu entrada a
 *    la misma física que corre el servidor. No esperas a nadie.
 *
 * 2. **Reconciliación.** Cada instantánea trae la posición oficial de tu kart
 *    y el número de la última entrada tuya que el servidor procesó. El cliente
 *    coloca el kart donde dice el servidor y vuelve a aplicar las entradas
 *    posteriores, las que el servidor aún no había visto. Si la predicción era
 *    correcta, acaba en el mismo sitio y no se nota nada.
 *
 * 3. **Interpolación.** Los rivales se dibujan 100 ms «en el pasado», entre
 *    las dos últimas instantáneas recibidas. Sin eso darían saltos cada vez
 *    que llega un paquete.
 *
 * La corrección nunca es un salto: el error se guarda como un desvío visual
 * que se desvanece en unas décimas. Un tirón se ve; un desvanecimiento no.
 */

import {
  BANDERA,
  PHYSICS_STEP,
  RETRASO_INTERPOLACION_MS,
  getCharacter,
  getTrack,
  getTrackGeometry,
  normalizeAngle,
  type Difficulty,
  type InputState,
  type RacePhase,
  type Snapshot,
  type TrackId,
} from '@candy-car/shared';
import {
  createVehicleSim,
  stepVehicle,
  tuningFromStats,
  type VehicleSim,
  type VehicleTuning,
} from '@candy-car/physics';

import { salaCliente, type ArranqueCarrera } from './salaCliente.js';

/** Un corredor tal y como lo ve el cliente online. */
export interface CorredorOnline {
  id: string;
  name: string;
  kind: 'humano' | 'bot';
  characterId: string;
  kartColor: number;
  esLocal: boolean;
  sim: VehicleSim;
  tuning: VehicleTuning;
  /** Progreso, siempre según el servidor. */
  lap: number;
  position: number;
  coins: number;
  terminado: boolean;
}

interface EntradaPendiente {
  seq: number;
  input: InputState;
}

/** Cuántas instantáneas se guardan para interpolar. */
const BUFFER_MAX = 12;
/** A partir de este error en metros, se corrige de golpe en vez de suavizar. */
const ERROR_MAXIMO_SUAVE = 6;

export class CarreraOnline {
  readonly trackId: TrackId;
  readonly laps: number;
  readonly corredores: CorredorOnline[];
  readonly localId: string;

  fase: RacePhase = 'cuenta-atras';
  cuenta = 0;
  raceTimeMs = 0;
  elapsed = 0;

  /** Obstáculos vivos según el servidor. */
  peligros: { id: number; tipo: 'mancha'; x: number; y: number; z: number }[] = [];
  obstacleHits: { racerIndex: number; obstacleId: number; timeMs: number }[] = [];
  cajasOcultas = new Set<number>();
  monedasOcultas = new Set<number>();

  private track = getTrackGeometry(getTrack('candy-kingdom'));
  private def = getTrack('candy-kingdom');
  private buffer: Snapshot[] = [];
  private pendientes: EntradaPendiente[] = [];
  private acumulador = 0;
  /** Diferencia entre el reloj del servidor y el nuestro, suavizada. */
  private desfaseReloj: number | null = null;
  /** Desvío visual que queda tras una corrección, y que se desvanece. */
  private errorVisual = { x: 0, y: 0, z: 0 };

  constructor(arranque: ArranqueCarrera, localId: string) {
    this.trackId = arranque.trackId;
    this.laps = arranque.laps;
    this.localId = localId;
    this.def = getTrack(arranque.trackId);
    this.track = getTrackGeometry(this.def);

    const parrilla = this.track.startGrid(arranque.corredores.length);
    this.corredores = arranque.corredores.map((c, i) => {
      const hueco = parrilla[i]!;
      const personaje = getCharacter(c.characterId);
      return {
        id: c.id,
        name: c.name,
        kind: c.kind,
        characterId: c.characterId,
        kartColor: c.kartColor,
        esLocal: c.id === localId,
        sim: createVehicleSim(
          this.track,
          hueco.position.x,
          hueco.position.y,
          hueco.position.z,
          hueco.yaw,
        ),
        tuning: tuningFromStats(personaje.stats),
        lap: 1,
        position: i + 1,
        coins: 0,
        terminado: false,
      };
    });

    salaCliente.reiniciarSecuencia();
  }

  get local(): CorredorOnline | undefined {
    return this.corredores.find((c) => c.esLocal);
  }

  /** Dificultad nominal, solo informativa para el HUD. */
  static dificultadDe(a: ArranqueCarrera): Difficulty {
    return a.difficulty;
  }

  // -----------------------------------------------------------------------
  // Bucle
  // -----------------------------------------------------------------------

  /**
   * Avanza un frame: predice el kart local e interpola a los rivales.
   * `input` es lo que está pulsando el jugador ahora mismo.
   */
  avanzar(dt: number, input: InputState): void {
    this.elapsed += dt;
    this.acumulador += Math.min(dt, 0.25);

    // --- Predicción, a paso fijo para que coincida con el servidor ---
    let pasos = 0;
    while (this.acumulador >= PHYSICS_STEP && pasos < 5) {
      const correr = this.fase === 'corriendo';
      const entrada = correr ? input : vacia();

      // Una entrada por paso de física: así el servidor y nosotros aplicamos
      // la misma secuencia y la repetición tras reconciliar sale idéntica.
      const seq = salaCliente.enviarEntrada(entrada);
      this.pendientes.push({ seq, input: { ...entrada } });
      if (this.pendientes.length > 240) this.pendientes.shift();

      const local = this.local;
      if (local) this.paso(local, entrada);

      this.acumulador -= PHYSICS_STEP;
      pasos++;
    }
    if (pasos === 5) this.acumulador = 0;

    // --- Interpolación de los rivales ---
    this.interpolarRivales();

    // --- El desvío visual se desvanece ---
    const factor = Math.exp(-6 * dt);
    this.errorVisual.x *= factor;
    this.errorVisual.y *= factor;
    this.errorVisual.z *= factor;
  }

  private paso(c: CorredorOnline, input: InputState): void {
    stepVehicle(c.sim, input, {
      track: this.track,
      def: this.def,
      tuning: c.tuning,
      dt: PHYSICS_STEP,
    });
  }

  // -----------------------------------------------------------------------
  // Red
  // -----------------------------------------------------------------------

  /** Procesa una instantánea del servidor. */
  recibir(s: Snapshot): void {
    // Descartamos las que lleguen desordenadas.
    const ultima = this.buffer[this.buffer.length - 1];
    if (ultima && s.n <= ultima.n) return;

    this.buffer.push(s);
    while (this.buffer.length > BUFFER_MAX) this.buffer.shift();

    // Desfase de reloj, suavizado para que no baile con cada paquete.
    const desfase = s.t - Date.now();
    this.desfaseReloj =
      this.desfaseReloj === null ? desfase : this.desfaseReloj * 0.9 + desfase * 0.1;

    this.fase = s.fase;
    this.cuenta = s.cuenta;
    this.raceTimeMs = s.carrera;
    this.elapsed = s.carrera / 1000;

    // Progreso: siempre manda el servidor, también para nosotros.
    for (let i = 0; i < this.corredores.length && i < s.karts.length; i++) {
      const c = this.corredores[i]!;
      const k = s.karts[i]!;
      c.lap = k[10] ?? 1;
      c.position = k[11] ?? i + 1;
      c.coins = k[12] ?? 0;
      c.terminado = ((k[9] ?? 0) & BANDERA.terminado) !== 0;
    }

    // Obstáculos y recogidas.
    this.peligros = s.peligros.map((p) => ({
      id: p[0]!,
      tipo: 'mancha',
      x: p[2]!,
      y: 0,
      z: p[3]!,
    }));
    this.obstacleHits = (s.obstacleHits ?? []).map((hit) => ({
      racerIndex: hit[0] ?? -1,
      obstacleId: hit[1] ?? -1,
      timeMs: hit[2] ?? -1,
    }));
    this.cajasOcultas = new Set(s.cajasOcultas);
    this.monedasOcultas = new Set(s.monedasOcultas);

    this.reconciliar(s);
  }

  /**
   * Coloca el kart local donde dice el servidor y vuelve a aplicar las
   * entradas que el servidor todavía no había procesado.
   */
  private reconciliar(s: Snapshot): void {
    const local = this.local;
    if (!local) return;

    const indice = this.corredores.indexOf(local);
    const k = s.karts[indice];
    if (!k) return;

    const ack = s.ack[this.localId];
    if (typeof ack !== 'number') return;

    // Dónde creíamos estar antes de corregir.
    const antes = { ...local.sim.state.position };

    // 1. Estado oficial.
    const st = local.sim.state;
    st.position.x = k[0]!;
    st.position.y = k[1]!;
    st.position.z = k[2]!;
    st.yaw = k[3]!;
    st.roll = k[4]!;
    st.pitch = k[5]!;
    st.speed = k[6]!;
    st.steerAngle = k[7]!;
    st.wheelSpin = k[8]!;
    const banderas = k[9]!;
    st.drifting = (banderas & BANDERA.derrapando) !== 0;
    st.airborne = (banderas & BANDERA.enElAire) !== 0;
    st.offRoad = (banderas & BANDERA.fueraDePista) !== 0;
    st.boostTime = (banderas & BANDERA.conImpulso) !== 0 ? Math.max(st.boostTime, 0.2) : 0;
    st.shieldTime = (banderas & BANDERA.conEscudo) !== 0 ? Math.max(st.shieldTime, 0.2) : 0;
    st.spinOutTime = (banderas & BANDERA.sinControl) !== 0 ? Math.max(st.spinOutTime, 0.2) : 0;
    st.screenSplatterTime = (banderas & BANDERA.vistaSalpicada) !== 0 ? Math.max(st.screenSplatterTime, 0.2) : 0;
    st.lowGripTime = (banderas & BANDERA.pocoAgarre) !== 0 ? Math.max(st.lowGripTime, 0.2) : 0;
    // La velocidad en el mundo se reconstruye del rumbo y la velocidad lineal:
    // la instantánea no la trae para ahorrar tres números por kart.
    st.velocity.x = Math.sin(st.yaw) * st.speed;
    st.velocity.z = Math.cos(st.yaw) * st.speed;

    const proj = this.track.project(st.position.x, st.position.z);
    local.sim.projection = proj;
    local.sim.hintIndex = proj.sampleIndex;
    local.sim.prevSurfaceY = proj.surfaceY;

    // 2. Tiramos las entradas ya procesadas y repetimos el resto.
    this.pendientes = this.pendientes.filter((p) => p.seq > ack);
    for (const p of this.pendientes) {
      this.paso(local, this.fase === 'corriendo' ? p.input : vacia());
    }

    // 3. El error se convierte en un desvío visual que se desvanece.
    const dx = antes.x - st.position.x;
    const dy = antes.y - st.position.y;
    const dz = antes.z - st.position.z;
    const error = Math.hypot(dx, dy, dz);
    if (error < ERROR_MAXIMO_SUAVE) {
      this.errorVisual.x = dx;
      this.errorVisual.y = dy;
      this.errorVisual.z = dz;
    } else {
      // Un error enorme significa que algo pasó de verdad (un rayo, un
      // rescate): ahí conviene saltar y no disimular.
      this.errorVisual.x = 0;
      this.errorVisual.y = 0;
      this.errorVisual.z = 0;
    }
  }

  /** Dibuja a los rivales entre las dos instantáneas que rodean el instante. */
  private interpolarRivales(): void {
    if (this.buffer.length < 2 || this.desfaseReloj === null) return;

    const instante = Date.now() + this.desfaseReloj - RETRASO_INTERPOLACION_MS;

    let a: Snapshot | null = null;
    let b: Snapshot | null = null;
    for (let i = this.buffer.length - 1; i > 0; i--) {
      if (this.buffer[i - 1]!.t <= instante && this.buffer[i]!.t >= instante) {
        a = this.buffer[i - 1]!;
        b = this.buffer[i]!;
        break;
      }
    }
    // Sin dos que lo rodeen, usamos las dos últimas (vamos por detrás o por
    // delante del buffer: mejor seguir moviéndose que congelarse).
    if (!a || !b) {
      a = this.buffer[this.buffer.length - 2]!;
      b = this.buffer[this.buffer.length - 1]!;
    }

    const span = b.t - a.t;
    const t = span > 0 ? Math.min(1, Math.max(0, (instante - a.t) / span)) : 1;

    for (let i = 0; i < this.corredores.length; i++) {
      const c = this.corredores[i]!;
      if (c.esLocal) continue;
      const ka = a.karts[i];
      const kb = b.karts[i];
      if (!ka || !kb) continue;

      const st = c.sim.state;
      st.position.x = mezcla(ka[0]!, kb[0]!, t);
      st.position.y = mezcla(ka[1]!, kb[1]!, t);
      st.position.z = mezcla(ka[2]!, kb[2]!, t);
      // El rumbo por el camino corto: sin esto, pasar de 179° a -179° haría
      // girar el kart 358 grados sobre sí mismo.
      st.yaw = ka[3]! + normalizeAngle(kb[3]! - ka[3]!) * t;
      st.roll = mezcla(ka[4]!, kb[4]!, t);
      st.pitch = mezcla(ka[5]!, kb[5]!, t);
      st.speed = mezcla(ka[6]!, kb[6]!, t);
      st.steerAngle = mezcla(ka[7]!, kb[7]!, t);
      st.wheelSpin = kb[8]!;

      const banderas = kb[9]!;
      st.drifting = (banderas & BANDERA.derrapando) !== 0;
      st.airborne = (banderas & BANDERA.enElAire) !== 0;
      st.offRoad = (banderas & BANDERA.fueraDePista) !== 0;
      st.boostTime = (banderas & BANDERA.conImpulso) !== 0 ? 0.3 : 0;
      st.shieldTime = (banderas & BANDERA.conEscudo) !== 0 ? 0.3 : 0;
      st.spinOutTime = (banderas & BANDERA.sinControl) !== 0 ? 0.3 : 0;
      st.screenSplatterTime = (banderas & BANDERA.vistaSalpicada) !== 0 ? 0.3 : 0;
      st.lowGripTime = (banderas & BANDERA.pocoAgarre) !== 0 ? 0.3 : 0;
    }
  }

  /** Desvío que debe sumarse al dibujar el kart local. */
  get desvioVisual(): { x: number; y: number; z: number } {
    return this.errorVisual;
  }
}

function mezcla(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function vacia(): InputState {
  return {
    steer: 0,
    throttle: 0,
    brake: 0,
    drift: false,
    item: false,
    nitro: false,
    respawn: false,
  };
}
