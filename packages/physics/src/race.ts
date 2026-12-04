/**
 * La carrera completa, independiente del render y de la red.
 *
 * Esta clase es la pieza que hace que el multijugador sea honesto: el cliente
 * la usa para predecir y el servidor la usa para decidir. Al ser el mismo
 * codigo con el mismo paso fijo, ambos llegan al mismo resultado con las mismas
 * entradas, y por eso el servidor puede corregir al cliente sin pelearse con el.
 *
 * No sabe nada de Three.js ni de Socket.IO a proposito.
 */

import {
  COUNTDOWN_SECONDS,
  MAX_PHYSICS_STEPS_PER_FRAME,
  PHYSICS_STEP,
  createRaceProgress,
  getCharacter,
  getTrack,
  getTrackGeometry,
  hashString,
  type Difficulty,
  type InputState,
  type RacePhase,
  type RaceProgress,
  type RaceResultRow,
  type RacerKind,
  type TrackGeometry,
  type TrackId,
  NEUTRAL_INPUT,
  championshipPointsFor,
  getItem,
  rollItem,
  seededRandom,
  type ItemId,
} from '@candy-car/shared';

import {
  applyBoost,
  applyLowGrip,
  applyShield,
  applySpinOut,
  lanzarPlaneador,
  createVehicleSim,
  resolveKartCollisions,
  stepVehicle,
  type VehicleSim,
} from './vehicle.js';
import {
  RECARGA_CAJA,
  RECARGA_MONEDA,
  crearCajas,
  crearMonedas,
  soltarPeligro,
  tocando,
  type CajaObjeto,
  type Moneda,
  type Peligro,
} from './pickups.js';
import { tuningFromStats, type VehicleTuning } from './tuning.js';
import {
  createRescueState,
  resolvePads,
  updatePositions,
  updateProgress,
  updateRescue,
  type ResolvedPad,
  type RescueState,
} from './progress.js';
import { createBotBrain, driveBot, type BotBrain, type BotNeighbour } from './ai.js';
import { createTrackObstacles, obstacleIsActive, type TrackObstacle } from './obstacles.js';

export interface RacerSetup {
  id: string;
  name: string;
  kind: RacerKind;
  characterId: string;
  kartColor: number;
  difficulty: Difficulty;
}

export interface SimRacer {
  setup: RacerSetup;
  sim: VehicleSim;
  progress: RaceProgress;
  tuning: VehicleTuning;
  rescue: RescueState;
  brain: BotBrain | null;
  input: InputState;
  /** Numero de secuencia de la ultima entrada aplicada (para reconciliar). */
  lastInputSeq: number;
  /** Objeto que lleva encima, o null si no tiene ninguno. */
  item: ItemId | null;
  /** Evita usar el objeto varias veces por mantener el botón pulsado. */
  itemCooldown: number;
}

export type RaceEventType =
  | 'checkpoint'
  | 'vuelta'
  | 'meta'
  | 'turbo'
  | 'mini-turbo'
  | 'aterrizaje'
  | 'rescate'
  | 'cuenta-atras'
  | 'salida'
  | 'objeto-recogido'
  | 'objeto-usado'
  | 'menta-recogida'
  | 'golpe'
  | 'escudo-roto'
  | 'planeador'
  | 'obstaculo-golpe';

export interface RaceEvent {
  type: RaceEventType;
  racerId?: string;
  /** Valor auxiliar: numero de cuenta atras, vuelta completada, etc. */
  value?: number;
  /** Objeto implicado, cuando el evento va de objetos. */
  item?: ItemId;
}

export interface RaceOptions {
  trackId: TrackId;
  laps: number;
  racers: RacerSetup[];
  /** Semilla para que bots y objetos sean iguales en todos los clientes. */
  seed?: number;
  /** Saltarse la cuenta atras (modo libre, entrenamiento). */
  skipCountdown?: boolean;
}

export class RaceSimulation {
  readonly trackId: TrackId;
  readonly track: TrackGeometry;
  readonly laps: number;
  readonly racers: SimRacer[];
  readonly pads: ResolvedPad[];
  /** Cajas de objeto repartidas por el circuito. */
  readonly cajas: CajaObjeto[];
  /** Monedas sueltas por la pista. */
  readonly monedas: Moneda[];
  /** Obstáculos soltados por los corredores. */
  peligros: Peligro[] = [];
  /** Rampas de despegue del planeador. */
  readonly rampas: ResolvedPad[];
  readonly trackObstacles: TrackObstacle[];
  private obstacleHitUntil = new Map<string, number>();
  readonly obstacleImpactLog: { racerId: string; obstacleId: number; time: number }[] = [];

  phase: RacePhase = 'cuenta-atras';
  /** Segundos que faltan para la salida. */
  countdown: number;
  /** Tiempo de carrera en ms. Solo avanza en fase 'corriendo'. */
  raceTimeMs = 0;
  /** Tiempo total simulado en segundos, para ruidos y animaciones. */
  elapsed = 0;

  private accumulator = 0;
  /** Azar reproducible: misma semilla, mismos objetos en todas las máquinas. */
  private readonly random: () => number;
  private events: RaceEvent[] = [];
  private lastCountdownAnnounced = -1;

  constructor(opts: RaceOptions) {
    this.trackId = opts.trackId;
    const def = getTrack(opts.trackId);
    this.track = getTrackGeometry(def);
    this.laps = opts.laps;
    this.pads = resolvePads(this.track, def.boostPads);
    this.rampas = resolvePads(this.track, def.glidePads ?? []);
    this.trackObstacles = createTrackObstacles(this.track);
    this.countdown = opts.skipCountdown ? 0 : COUNTDOWN_SECONDS + 0.9;
    if (opts.skipCountdown) this.phase = 'corriendo';

    const seed = opts.seed ?? hashString(opts.trackId);
    this.random = seededRandom(seed);
    this.cajas = crearCajas(this.track, def);
    this.monedas = crearMonedas(this.track, seededRandom(seed + 991));
    const grid = this.track.startGrid(opts.racers.length);

    this.racers = opts.racers.map((setup, i) => {
      const slot = grid[i]!;
      const character = getCharacter(setup.characterId);
      const sim = createVehicleSim(
        this.track,
        slot.position.x,
        slot.position.y,
        slot.position.z,
        slot.yaw,
      );
      return {
        setup,
        sim,
        progress: createRaceProgress(),
        tuning: tuningFromStats(character.stats),
        rescue: createRescueState(),
        brain: setup.kind === 'bot' ? createBotBrain(seed + i * 7919, setup.difficulty) : null,
        input: { ...NEUTRAL_INPUT },
        lastInputSeq: 0,
        item: null,
        itemCooldown: 0,
      };
    });

    updatePositions(this.racers);
  }

  getRacer(id: string): SimRacer | undefined {
    return this.racers.find((r) => r.setup.id === id);
  }

  /** Guarda la intencion de un jugador. Se aplicara en el siguiente paso fijo. */
  setInput(racerId: string, input: InputState, seq = 0): void {
    const racer = this.getRacer(racerId);
    if (!racer) return;
    racer.input = input;
    if (seq > racer.lastInputSeq) racer.lastInputSeq = seq;
  }

  /** Vacia la cola de eventos ocurridos desde la ultima llamada. */
  drainEvents(): RaceEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * Avanza la simulacion con el tiempo real transcurrido.
   * Internamente trocea en pasos fijos de 1/60 s: la fisica NUNCA depende del
   * framerate, que es lo que hace que el juego se sienta igual en un portatil
   * lento y en un sobremesa a 144 Hz.
   */
  advance(realDt: number): void {
    this.accumulator += Math.min(realDt, 0.25);
    let steps = 0;
    while (this.accumulator >= PHYSICS_STEP && steps < MAX_PHYSICS_STEPS_PER_FRAME) {
      this.fixedStep(PHYSICS_STEP);
      this.accumulator -= PHYSICS_STEP;
      steps++;
    }
    // Si venimos de un paron largo, tiramos el resto en vez de acelerar el juego.
    if (steps === MAX_PHYSICS_STEPS_PER_FRAME) this.accumulator = 0;
  }

  /** Un paso fijo. Publico porque el servidor lo llama directamente a 30 Hz. */
  fixedStep(dt: number): void {
    this.elapsed += dt;

    // --- Cuenta atras ----------------------------------------------------
    if (this.phase === 'cuenta-atras') {
      this.countdown -= dt;
      const whole = Math.ceil(this.countdown);
      if (whole !== this.lastCountdownAnnounced && whole >= 1 && whole <= COUNTDOWN_SECONDS) {
        this.lastCountdownAnnounced = whole;
        this.events.push({ type: 'cuenta-atras', value: whole });
      }
      if (this.countdown <= 0) {
        this.phase = 'corriendo';
        this.countdown = 0;
        this.events.push({ type: 'salida' });
      }
    }

    const racing = this.phase === 'corriendo';
    if (racing) this.raceTimeMs += dt * 1000;

    // --- Entradas de los bots --------------------------------------------
    for (const racer of this.racers) {
      if (!racer.brain || racer.progress.finished) continue;
      const neighbours: BotNeighbour[] = [];
      for (const other of this.racers) {
        if (other === racer) continue;
        neighbours.push({
          state: other.sim.state,
          distanceAlong: other.sim.projection.distance,
          lateral: other.sim.projection.lateral,
        });
      }
      racer.input = driveBot(racer.sim, racer.brain, {
        track: this.track,
        maxSpeed: racer.tuning.maxSpeed,
        neighbours,
        hazards: this.trackObstacles
          .filter((hazard) => obstacleIsActive(hazard, this.raceTimeMs / 1000))
          .map(({ distance, lateral, radius }) => ({ distance, lateral, radius })),
        time: this.elapsed,
        dt,
      });

      // El bot no sabe por sí mismo si lleva objeto (la IA solo conduce), así
      // que la decisión de usarlo se toma aquí. Tarda entre medio segundo y
      // dos en soltarlo: si lo usara al instante, parecería un robot.
      racer.input.item = racer.item !== null && racer.brain.random() < 0.025;
    }

    // --- Fisica de cada kart ----------------------------------------------
    const def = this.track.def;
    for (const racer of this.racers) {
      // Antes de la salida nadie se mueve, pero el motor ya responde al gas
      // (acelerar antes del semaforo no te adelanta, solo hace ruido).
      const effectiveInput: InputState = racing
        ? racer.input
        : { ...NEUTRAL_INPUT, steer: 0, throttle: 0 };

      // Quien ya cruzo la meta sigue rodando solo, controlado por la IA.
      const input = racer.progress.finished ? { ...NEUTRAL_INPUT, throttle: 0.5 } : effectiveInput;

      stepVehicle(racer.sim, input, {
        track: this.track,
        def,
        tuning: racer.tuning,
        dt,
      });

      if (racer.sim.justBoosted) {
        this.events.push({ type: 'mini-turbo', racerId: racer.setup.id });
      }
      if (racer.sim.justLanded) {
        this.events.push({ type: 'aterrizaje', racerId: racer.setup.id });
      }
    }

    // --- Choques entre karts ----------------------------------------------
    resolveKartCollisions(
      this.racers.map((r) => ({ sim: r.sim, mass: r.tuning.mass })),
    );

    // --- Progreso, rescates y posiciones -----------------------------------
    if (racing) {
      for (const racer of this.racers) {
        const ev = updateProgress(racer.sim, racer.progress, {
          track: this.track,
          totalLaps: this.laps,
          raceTimeMs: this.raceTimeMs,
          pads: this.pads,
        });
        if (ev.hitPad) this.events.push({ type: 'turbo', racerId: racer.setup.id });
        if (ev.crossedCheckpoint) {
          this.events.push({ type: 'checkpoint', racerId: racer.setup.id });
        }
        if (ev.completedLap) {
          this.events.push({ type: 'vuelta', racerId: racer.setup.id, value: racer.progress.lap });
        }
        if (ev.finished) {
          this.events.push({
            type: 'meta',
            racerId: racer.setup.id,
            value: racer.progress.position,
          });
        }

        const rescued = updateRescue(
          racer.sim,
          racer.progress,
          racer.rescue,
          this.track,
          dt,
          racer.input.respawn,
        );
        if (rescued) this.events.push({ type: 'rescate', racerId: racer.setup.id });
      }

      // --- Objetos, monedas y obstáculos -------------------------------
      this.actualizarObjetos(dt);

      updatePositions(this.racers);

      // La carrera termina cuando todos han cruzado la meta.
      if (this.racers.every((r) => r.progress.finished)) {
        this.phase = 'terminada';
      }
    }
  }

  /**
   * Recogidas, uso de objetos y obstáculos en la pista.
   *
   * Se hace en coordenadas de pista (distancia + desvío lateral), que ya
   * tenemos calculadas de la física: comprobar si alguien toca algo cuesta
   * dos restas en vez de una distancia en 3D contra cientos de objetos.
   */
  private actualizarObjetos(dt: number): void {
    const ahora = this.elapsed;
    const tiempoPista = this.raceTimeMs / 1000;

    // Los obstáculos caducan solos.
    if (this.peligros.length > 0) {
      this.peligros = this.peligros.filter((p) => p.muereEn > ahora);
    }

    for (const racer of this.racers) {
      if (racer.progress.finished) continue;

      const id = racer.setup.id;
      const d = racer.sim.projection.distance;
      const lat = racer.sim.projection.lateral;
      if (racer.itemCooldown > 0) racer.itemCooldown -= dt;

      // --- Rampas de planeador -----------------------------------------
      // Solo despegas si llegas con velocidad: una rampa a 20 km/h no
      // levanta nada, igual que en la vida real.
      if (!racer.sim.state.gliding && racer.sim.state.speed > 22) {
        for (const rampa of this.rampas) {
          const alargo = this.track.signedDistanceDelta(d, rampa.distance);
          if (Math.abs(alargo) < 4 && Math.abs(lat - rampa.lateralMeters) < 7) {
            lanzarPlaneador(racer.sim, 11 + racer.sim.state.speed * 0.12);
            this.events.push({ type: 'planeador', racerId: id });
            break;
          }
        }
      }

      // --- Monedas ---------------------------------------------------
      for (const moneda of this.monedas) {
        if (moneda.disponibleEn > ahora) continue;
        if (!tocando(this.track, d, lat, moneda.distance, moneda.lateral, 3)) continue;
        moneda.disponibleEn = ahora + RECARGA_MONEDA;
        // La menta es energía de carrera, no moneda: mantiene el impulso breve
        // que ya tenía la recogida, pero no modifica el saldo del perfil.
        applyBoost(racer.sim, 0.12);
        this.events.push({ type: 'menta-recogida', racerId: id });
      }

      // --- Cajas de objeto --------------------------------------------
      if (racer.item === null) {
        for (const caja of this.cajas) {
          if (caja.disponibleEn > ahora) continue;
          if (!tocando(this.track, d, lat, caja.distance, caja.lateral, 3.4)) continue;
          caja.disponibleEn = ahora + RECARGA_CAJA;
          racer.item = rollItem(racer.progress.position, this.racers.length, this.random);
          this.events.push({ type: 'objeto-recogido', racerId: id, item: racer.item });
          break;
        }
      }

      // --- Obstáculos en la pista --------------------------------------
      for (const peligro of this.peligros) {
        if (peligro.dueno === id && peligro.inmuneHasta > ahora) continue;
        if (!tocando(this.track, d, lat, peligro.distance, peligro.lateral, peligro.radio)) {
          continue;
        }
        // El charco no se gasta: se queda en la pista hasta que caduca.
        applyLowGrip(racer.sim, 2.2);
      }

      // Fixed world hazards are simulated here on both server and offline client.
      for (const hazard of this.trackObstacles) {
        if (!obstacleIsActive(hazard, tiempoPista)) continue;
        if (!tocando(this.track, d, lat, hazard.distance, hazard.lateral, hazard.radius)) continue;
        const hitKey = `${id}:${hazard.id}`;
        if ((this.obstacleHitUntil.get(hitKey) ?? 0) > ahora) continue;
        this.obstacleHitUntil.set(hitKey, ahora + 1.1);
        this.obstacleImpactLog.push({ racerId: id, obstacleId: hazard.id, time: tiempoPista });
        while (this.obstacleImpactLog.length > 96) this.obstacleImpactLog.shift();
        if (hazard.kind === 'caramel') {
          applyLowGrip(racer.sim, 1.15);
        } else if (hazard.kind === 'marshmallow') {
          racer.sim.state.speed *= 0.58;
          racer.sim.state.velocity.x *= 0.58;
          racer.sim.state.velocity.z *= 0.58;
        } else if (hazard.kind === 'cupcake') {
          applySpinOut(racer.sim, 0.55, racer.tuning);
        } else {
          racer.sim.state.speed *= 0.82;
          applyLowGrip(racer.sim, 0.65);
        }
        this.events.push({ type: 'obstaculo-golpe', racerId: id, value: hazard.id });
      }

      // --- Usar el objeto ----------------------------------------------
      if (racer.item && racer.input.item && racer.itemCooldown <= 0) {
        this.usarObjeto(racer, ahora);
      }
    }

    this.peligros = this.peligros.filter((p) => p.muereEn > ahora);
  }

  /** Aplica el efecto del objeto que lleva este corredor. */
  private usarObjeto(racer: SimRacer, ahora: number): void {
    const item = racer.item;
    if (!item) return;
    const def = getItem(item);
    const id = racer.setup.id;

    racer.item = null;
    racer.itemCooldown = 0.5;
    this.events.push({ type: 'objeto-usado', racerId: id, item });

    switch (def.kind) {
      case 'impulso':
        applyBoost(racer.sim, def.duration);
        break;

      case 'escudo':
        applyShield(racer.sim, def.duration);
        break;

      case 'mancha':
        this.peligros.push(
          soltarPeligro(
            this.track,
            'mancha',
            id,
            racer.sim.projection.distance,
            racer.sim.projection.lateral,
            ahora,
            def.duration,
          ),
        );
        break;

      case 'salpicadura': {
        const alcance = def.radius ?? 76;
        for (const otro of this.racers) {
          if (otro === racer || otro.progress.finished) continue;
          const distanciaAdelante = this.track.signedDistanceDelta(
            racer.sim.projection.distance,
            otro.sim.projection.distance,
          );
          if (distanciaAdelante <= 0 || distanciaAdelante > alcance) continue;
          otro.sim.state.screenSplatterTime = Math.max(
            otro.sim.state.screenSplatterTime,
            def.duration,
          );
        }
        break;
      }

      case 'ataque': {
        const radio = def.radius ?? 30;
        for (const otro of this.racers) {
          if (otro === racer || otro.progress.finished) continue;
          const dx = otro.sim.state.position.x - racer.sim.state.position.x;
          const dz = otro.sim.state.position.z - racer.sim.state.position.z;
          if (Math.hypot(dx, dz) > radio) continue;

          if (item === 'lightning-pulse') {
            const afectado = applySpinOut(otro.sim, 1.1, otro.tuning);
            this.events.push({
              type: afectado ? 'golpe' : 'escudo-roto',
              racerId: otro.setup.id,
            });
          } else {
            applyLowGrip(otro.sim, def.duration);
            this.events.push({ type: 'golpe', racerId: otro.setup.id });
          }
        }
        break;
      }
    }
  }

  /** Tabla de resultados final, ya ordenada. */
  results(): RaceResultRow[] {
    return [...this.racers]
      .sort((a, b) => a.progress.position - b.progress.position)
      .map((r) => ({
        racerId: r.setup.id,
        name: r.setup.name,
        kind: r.setup.kind,
        characterId: r.setup.characterId,
        position: r.progress.position,
        totalTime: r.progress.finishTime,
        lapTimes: [...r.progress.lapTimes],
        bestLapTime: r.progress.bestLapTime,
        coins: r.progress.coins,
        championshipPoints: championshipPointsFor(r.progress.position),
      }));
  }
}
