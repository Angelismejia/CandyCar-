/**
 * Tests de objetos, monedas y obstáculos.
 *
 * Se simulan carreras completas sin navegador: en unos milisegundos se
 * comprueba que los bots recogen de verdad lo que hay en la pista, que los
 * objetos hacen lo que prometen y que el reparto favorece a quien va último,
 * que es lo que mantiene viva una carrera.
 */

import { describe, expect, it } from 'vitest';
import {
  CANDY_KINGDOM,
  ITEMS,
  NEUTRAL_INPUT,
  PHYSICS_STEP,
  getTrackGeometry,
  rollItem,
  seededRandom,
  type ItemId,
} from '@candy-car/shared';
import { RaceSimulation, applySpinOut, crearCajas, crearMonedas, tocando } from '../src/index.js';

function carreraDeBots(laps = 1, bots = 3): RaceSimulation {
  return new RaceSimulation({
    trackId: 'candy-kingdom',
    laps,
    seed: 2024,
    racers: Array.from({ length: bots }, (_, i) => ({
      id: `bot-${i + 1}`,
      name: `Bot ${i + 1}`,
      kind: 'bot' as const,
      characterId: ['candy', 'mandy', 'andy'][i % 3]!,
      kartColor: i % 4,
      difficulty: 'normal' as const,
    })),
  });
}

/**
 * Carrera de pilotos humanos.
 *
 * Para probar los EFECTOS de los objetos hacen falta humanos, no bots: la IA
 * recalcula la entrada en cada paso y decide ella cuándo usar el objeto, así
 * que cualquier entrada puesta a mano se perdería al paso siguiente.
 */
function carreraHumanos(cuantos = 2): RaceSimulation {
  return new RaceSimulation({
    trackId: 'candy-kingdom',
    laps: 3,
    seed: 77,
    skipCountdown: true,
    racers: Array.from({ length: cuantos }, (_, i) => ({
      id: `humano-${i + 1}`,
      name: `Jugador ${i + 1}`,
      kind: 'humano' as const,
      characterId: ['candy', 'mandy', 'andy'][i % 3]!,
      kartColor: i % 4,
      difficulty: 'normal' as const,
    })),
  });
}

/** Acelera a todos unos segundos para que estén en marcha. */
function arrancar(sim: RaceSimulation, segundos: number): void {
  const pasos = Math.round(segundos / PHYSICS_STEP);
  for (let i = 0; i < pasos; i++) {
    for (const r of sim.racers) {
      sim.setInput(r.setup.id, { ...NEUTRAL_INPUT, throttle: 1 });
    }
    sim.fixedStep(PHYSICS_STEP);
  }
  sim.drainEvents();
}

/** Pone un objeto en la mano de un corredor y lo usa en el paso siguiente. */
function usar(sim: RaceSimulation, id: string, item: ItemId): void {
  const r = sim.getRacer(id)!;
  r.item = item;
  r.itemCooldown = 0;
  sim.setInput(id, { ...NEUTRAL_INPUT, throttle: 1, item: true });
  sim.fixedStep(PHYSICS_STEP);
}

function correr(sim: RaceSimulation, segundos: number): void {
  const pasos = Math.round(segundos / PHYSICS_STEP);
  for (let i = 0; i < pasos && sim.phase !== 'terminada'; i++) {
    sim.fixedStep(PHYSICS_STEP);
  }
}

describe('colocación en la pista', () => {
  it('las cajas de objeto se colocan sobre el asfalto', () => {
    const track = getTrackGeometry(CANDY_KINGDOM);
    const cajas = crearCajas(track, CANDY_KINGDOM);
    expect(cajas.length).toBeGreaterThan(6);
    for (const caja of cajas) {
      const proj = track.project(caja.x, caja.z);
      expect(proj.offRoad).toBe(false);
    }
  });

  it('las monedas también, y van en grupos', () => {
    const track = getTrackGeometry(CANDY_KINGDOM);
    const monedas = crearMonedas(track, seededRandom(7), 10);
    expect(monedas).toHaveLength(30);
    for (const m of monedas) {
      const proj = track.project(m.x, m.z);
      expect(proj.offRoad).toBe(false);
    }
  });

  it('tocando() acierta de cerca y falla de lejos', () => {
    const track = getTrackGeometry(CANDY_KINGDOM);
    expect(tocando(track, 100, 0, 101, 1, 3)).toBe(true);
    expect(tocando(track, 100, 0, 110, 0, 3)).toBe(false);
    expect(tocando(track, 100, 0, 100, 9, 3)).toBe(false);
  });

  it('funciona también al cruzar el final de la vuelta', () => {
    const track = getTrackGeometry(CANDY_KINGDOM);
    // Un kart justo antes de meta y un objeto justo después.
    expect(tocando(track, track.length - 1, 0, 1, 0, 3)).toBe(true);
  });
});

describe('recogidas en carrera', () => {
  it('los bots recogen mentas de energía sin sumar moneda de perfil', () => {
    const sim = carreraDeBots(1);
    let mentas = 0;
    const pasos = Math.round(60 / PHYSICS_STEP);
    for (let i = 0; i < pasos && sim.phase !== 'terminada'; i++) {
      sim.fixedStep(PHYSICS_STEP);
      mentas += sim.drainEvents().filter((event) => event.type === 'menta-recogida').length;
    }
    const total = sim.racers.reduce((n, r) => n + r.progress.coins, 0);
    expect(mentas).toBeGreaterThan(10);
    expect(total).toBe(0);
  });

  it('los bots cogen objetos de las cajas y los usan', () => {
    const sim = carreraDeBots(2);
    let recogidos = 0;
    let usados = 0;

    const pasos = Math.round(120 / PHYSICS_STEP);
    for (let i = 0; i < pasos && sim.phase !== 'terminada'; i++) {
      sim.fixedStep(PHYSICS_STEP);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'objeto-recogido') recogidos++;
        if (ev.type === 'objeto-usado') usados++;
      }
    }

    expect(recogidos).toBeGreaterThan(3);
    expect(usados).toBeGreaterThan(3);
    expect(usados).toBeLessThanOrEqual(recogidos);
  }, 30000);

  it('una caja recogida desaparece y vuelve sola', () => {
    const sim = carreraDeBots(2);
    correr(sim, 30);
    const recargando = sim.cajas.filter((c) => c.disponibleEn > sim.elapsed);
    expect(recargando.length).toBeGreaterThan(0);
    // Ninguna recarga dura más de lo previsto.
    for (const c of recargando) {
      expect(c.disponibleEn - sim.elapsed).toBeLessThanOrEqual(6.01);
    }
  });

  it('nadie lleva dos objetos a la vez', () => {
    const sim = carreraDeBots(2);
    const pasos = Math.round(60 / PHYSICS_STEP);
    for (let i = 0; i < pasos && sim.phase !== 'terminada'; i++) {
      sim.fixedStep(PHYSICS_STEP);
      for (const r of sim.racers) {
        // `item` es un solo valor: si alguna vez fuera un array, saltaría aquí.
        expect(r.item === null || typeof r.item === 'string').toBe(true);
      }
    }
  }, 20000);
});

describe('efectos de los objetos', () => {
  it('un impulso acelera de verdad', () => {
    const sim = carreraHumanos(1);
    arrancar(sim, 6);
    usar(sim, 'humano-1', 'rainbow-boost');
    expect(sim.getRacer('humano-1')!.sim.state.boostTime).toBeGreaterThan(3);
  });

  it('el escudo se activa y absorbe el siguiente golpe', () => {
    const sim = carreraHumanos(1);
    arrancar(sim, 6);
    const yo = sim.getRacer('humano-1')!;

    usar(sim, 'humano-1', 'sugar-shield');
    expect(yo.sim.state.shieldTime).toBeGreaterThan(5);

    // Con escudo puesto, un golpe no provoca trompo: gasta el escudo.
    applySpinOut(yo.sim, 2, yo.tuning);
    expect(yo.sim.state.spinOutTime).toBe(0);
    expect(yo.sim.state.shieldTime).toBe(0);

    // Y el siguiente golpe ya sí entra.
    applySpinOut(yo.sim, 2, yo.tuning);
    expect(yo.sim.state.spinOutTime).toBeGreaterThan(0.5);
  });

  it('una trampa soltada se queda en la pista, detrás de quien la suelta', () => {
    const sim = carreraHumanos(1);
    arrancar(sim, 6);
    const yo = sim.getRacer('humano-1')!;
    const antes = yo.sim.projection.distance;

    usar(sim, 'humano-1', 'chocolate-splash');

    expect(sim.peligros).toHaveLength(1);
    const trampa = sim.peligros[0]!;
    expect(trampa.dueno).toBe('humano-1');
    expect(trampa.tipo).toBe('mancha');
    // Detrás: su distancia es menor que la del kart.
    expect(sim.track.signedDistanceDelta(antes, trampa.distance)).toBeLessThan(0);
    // Y su dueño es inmune un instante, para no atropellarse solo.
    expect(trampa.inmuneHasta).toBeGreaterThan(sim.elapsed);
  });

  it('la burbuja ya no existe: nunca sale como objeto', () => {
    // Daba media vuelta a quien la tocaba y la soltaba un rival justo delante
    // de tus ruedas, sin forma de esquivarla. Se quito del juego; este test
    // esta para que no vuelva por descuido.
    const random = seededRandom(11);
    for (let posicion = 1; posicion <= 8; posicion++) {
      for (let i = 0; i < 200; i++) {
        expect(rollItem(posicion, 8, random)).not.toBe('bubble-trap');
      }
    }
    expect(ITEMS.some((objeto) => objeto.id === ('bubble-trap' as ItemId))).toBe(false);
  });

  it('la mancha de chocolate reduce el agarre al que la pisa', () => {
    const sim = carreraHumanos(2);
    arrancar(sim, 6);
    usar(sim, 'humano-1', 'chocolate-splash');

    const victima = sim.getRacer('humano-2')!;
    const mancha = sim.peligros[0]!;
    mancha.distance = victima.sim.projection.distance;
    mancha.lateral = victima.sim.projection.lateral;
    mancha.inmuneHasta = 0;
    mancha.dueno = 'nadie';

    sim.setInput('humano-2', { ...NEUTRAL_INPUT, throttle: 1 });
    sim.fixedStep(PHYSICS_STEP);

    expect(victima.sim.state.lowGripTime).toBeGreaterThan(1);
    // La mancha no se gasta: sigue ahí para el siguiente.
    expect(sim.peligros).toHaveLength(1);
  });

  it('Mint Splash cubre solo a los rivales que van delante', () => {
    const sim = carreraHumanos(3);
    arrancar(sim, 3);
    const track = getTrackGeometry(CANDY_KINGDOM);
    const [atacante, delante, detras] = sim.racers as [
      (typeof sim.racers)[0],
      (typeof sim.racers)[0],
      (typeof sim.racers)[0],
    ];
    const origen = atacante.sim.projection.distance;
    for (const [racer, distancia] of [[delante, 24], [detras, -24]] as const) {
      const punto = track.pointAt(track.wrap(origen + distancia), 0);
      racer.sim.state.position.x = punto.x;
      racer.sim.state.position.y = punto.y;
      racer.sim.state.position.z = punto.z;
      racer.sim.projection = track.project(punto.x, punto.z);
      racer.sim.hintIndex = racer.sim.projection.sampleIndex;
    }

    usar(sim, atacante.setup.id, 'mint-splatter');

    expect(delante.sim.state.screenSplatterTime).toBeGreaterThan(3);
    expect(detras.sim.state.screenSplatterTime).toBe(0);
  });

  it('el rayo descontrola a los rivales cercanos y no a los lejanos', () => {
    const sim = carreraHumanos(3);
    arrancar(sim, 6);
    const [a, b, c] = sim.racers as [
      (typeof sim.racers)[0],
      (typeof sim.racers)[0],
      (typeof sim.racers)[0],
    ];

    b.sim.state.position.x = a.sim.state.position.x + 8;
    b.sim.state.position.z = a.sim.state.position.z;
    c.sim.state.position.x = a.sim.state.position.x + 600;
    c.sim.state.position.z = a.sim.state.position.z;
    b.sim.state.shieldTime = 0;
    c.sim.state.shieldTime = 0;

    usar(sim, a.setup.id, 'lightning-pulse');

    expect(b.sim.state.spinOutTime).toBeGreaterThan(0.5);
    expect(c.sim.state.spinOutTime).toBe(0);
  });

  it('no se puede usar el mismo objeto dos veces', () => {
    const sim = carreraHumanos(1);
    arrancar(sim, 6);
    usar(sim, 'humano-1', 'chocolate-splash');
    expect(sim.peligros).toHaveLength(1);

    // Se mantiene el botón pulsado: no debe soltar una segunda trampa.
    for (let i = 0; i < 20; i++) {
      sim.setInput('humano-1', { ...NEUTRAL_INPUT, throttle: 1, item: true });
      sim.fixedStep(PHYSICS_STEP);
    }
    expect(sim.peligros).toHaveLength(1);
    expect(sim.getRacer('humano-1')!.item).toBeNull();
  });
});

describe('reparto de objetos', () => {
  it('el último recibe cosas de ataque mucho más a menudo que el primero', () => {
    const random = seededRandom(99);
    const cuenta = (posicion: number): Record<string, number> => {
      const r: Record<string, number> = {};
      for (let i = 0; i < 3000; i++) {
        const id = rollItem(posicion, 8, random);
        r[id] = (r[id] ?? 0) + 1;
      }
      return r;
    };

    const primero = cuenta(1);
    const ultimo = cuenta(8);

    // Impulsos fuertes: casi exclusivos del que va detrás.
    expect(ultimo['rainbow-boost'] ?? 0).toBeGreaterThan(200);
    expect(primero['rainbow-boost'] ?? 0).toBe(0);

    // Defensa: sobre todo para el que va delante.
    expect(primero['sugar-shield']!).toBeGreaterThan(ultimo['sugar-shield']!);
  });

  it('siempre devuelve un objeto válido', () => {
    const random = seededRandom(5);
    const validos: ItemId[] = [
      'candy-rush',
      'sugar-shield',
      'chocolate-splash',
      'mint-splatter',
      'lightning-pulse',
      'rainbow-boost',
      'frost-burst',
    ];
    for (let pos = 1; pos <= 8; pos++) {
      for (let i = 0; i < 200; i++) {
        expect(validos).toContain(rollItem(pos, 8, random));
      }
    }
  });

  it('el reparto es reproducible con la misma semilla', () => {
    const tirar = (): ItemId[] => {
      const r = seededRandom(123);
      return Array.from({ length: 40 }, () => rollItem(4, 8, r));
    };
    expect(tirar()).toEqual(tirar());
  });
});
