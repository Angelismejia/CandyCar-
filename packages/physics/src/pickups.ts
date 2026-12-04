/**
 * Cosas que hay sobre la pista: cajas de objeto, monedas y obstáculos.
 *
 * Todo se coloca y se detecta en **coordenadas de pista** (distancia recorrida
 * a lo largo de la línea central + desplazamiento lateral) en vez de en
 * coordenadas del mundo. Esa decisión ahorra muchísimo trabajo: comprobar si
 * un kart toca algo pasa de comparar distancias en 3D contra cientos de
 * objetos a comparar dos números que ya hemos calculado igualmente para saber
 * si el kart va por el asfalto.
 */

import type { TrackDefinition, TrackGeometry } from '@candy-car/shared';

/** Caja de objeto: se recoge y vuelve a aparecer sola. */
export interface CajaObjeto {
  distance: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  /** Tiempo de simulación en el que vuelve a estar disponible. */
  disponibleEn: number;
}

/** Moneda: suma al marcador y da un empujoncito. */
export interface Moneda {
  distance: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  disponibleEn: number;
}

/**
 * Solo hay una cosa que un corredor pueda soltar: el charco.
 *
 * Habia tambien una burbuja que daba media vuelta a quien la tocaba. Se quito:
 * la soltaba un rival justo delante de tus ruedas y no habia forma de
 * esquivarla, asi que no castigaba conducir mal, castigaba ir detras.
 */
export type TipoPeligro = 'mancha';

/** Obstáculo soltado por un corredor. */
export interface Peligro {
  id: number;
  tipo: TipoPeligro;
  distance: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  /** Quién lo soltó: no le afecta durante el primer segundo. */
  dueno: string;
  /** Tiempo de simulación en el que desaparece. */
  muereEn: number;
  /** Tiempo hasta el que su propio dueño es inmune. */
  inmuneHasta: number;
  radio: number;
}

/** Segundos que tarda una caja en reaparecer. */
export const RECARGA_CAJA = 6;
/** Segundos que tarda una moneda en reaparecer. */
export const RECARGA_MONEDA = 9;
/** Radio de recogida, en metros. */
const RADIO_RECOGIDA = 3.2;

export function crearCajas(track: TrackGeometry, def: TrackDefinition): CajaObjeto[] {
  return def.itemBoxes.map((p) => {
    const distance = p.t * track.length;
    const lateral = p.lateral * track.halfWidth * 0.75;
    const punto = track.pointAt(distance, lateral);
    return { distance, lateral, x: punto.x, y: punto.y, z: punto.z, disponibleEn: 0 };
  });
}

/**
 * Reparte monedas por el trazado.
 *
 * Van en grupos de tres en diagonal: una fila recta es fácil de barrer sin
 * pensar, mientras que una diagonal obliga a elegir entre la trazada rápida y
 * las monedas. Eso es una decisión, y las decisiones son lo que hace un
 * circuito interesante.
 */
export function crearMonedas(
  track: TrackGeometry,
  random: () => number,
  grupos = 26,
): Moneda[] {
  const monedas: Moneda[] = [];
  for (let g = 0; g < grupos; g++) {
    const base = ((g + 0.5) / grupos) * track.length;
    const ladoBase = (random() - 0.5) * 1.3;
    const sentido = random() < 0.5 ? -1 : 1;

    for (let i = 0; i < 3; i++) {
      const distance = track.wrap(base + i * 4.5);
      const lateralNorm = Math.max(-0.82, Math.min(0.82, ladoBase + i * 0.22 * sentido));
      const lateral = lateralNorm * track.halfWidth;
      const punto = track.pointAt(distance, lateral);
      monedas.push({
        distance,
        lateral,
        x: punto.x,
        y: punto.y,
        z: punto.z,
        disponibleEn: 0,
      });
    }
  }
  return monedas;
}

/** ¿Está el kart encima de esta cosa? */
export function tocando(
  track: TrackGeometry,
  kartDistance: number,
  kartLateral: number,
  cosaDistance: number,
  cosaLateral: number,
  radio = RADIO_RECOGIDA,
): boolean {
  const alargo = track.signedDistanceDelta(kartDistance, cosaDistance);
  if (Math.abs(alargo) > radio) return false;
  return Math.abs(kartLateral - cosaLateral) < radio;
}

let siguienteIdPeligro = 1;

/** Crea un obstáculo justo detrás del kart que lo suelta. */
export function soltarPeligro(
  track: TrackGeometry,
  tipo: TipoPeligro,
  dueno: string,
  kartDistance: number,
  kartLateral: number,
  tiempo: number,
  duracion: number,
): Peligro {
  // Seis metros por detrás: lo justo para que no te atropelle tu propia trampa.
  const distance = track.wrap(kartDistance - 6);
  const punto = track.pointAt(distance, kartLateral);
  return {
    id: siguienteIdPeligro++,
    tipo,
    distance,
    lateral: kartLateral,
    x: punto.x,
    y: punto.y,
    z: punto.z,
    dueno,
    muereEn: tiempo + duracion,
    inmuneHasta: tiempo + 1.2,
    radio: tipo === 'mancha' ? 5.5 : 3,
  };
}
