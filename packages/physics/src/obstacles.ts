import type { TrackGeometry } from '@candy-car/shared';

export type TrackObstacleKind =
  | 'caramel'
  | 'marshmallow'
  | 'candy-cane'
  | 'cupcake'
  | 'lollipop'
  | 'ice-cream';

export interface TrackObstacle {
  id: number;
  kind: TrackObstacleKind;
  distance: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  phase: number;
}

/**
 * Dónde va cada obstáculo, circuito por circuito.
 *
 * Tres números por obstáculo: el tipo, en qué punto de la vuelta va (de 0 a 1)
 * y a qué lado, como fracción del semiancho de la pista. La fracción, y no
 * metros, porque los circuitos no miden lo mismo de ancho: Vía Láctea tiene 13
 * y Cumbres Sundae 16, y un desplazamiento fijo de 7 metros deja un hueco
 * cómodo en uno y tapona el otro. Con fracción, el hueco para pasar es
 * proporcional en todos.
 *
 * Ninguno llega al borde: el invariante es `|lateral| < semiancho - radio`,
 * así que por el otro lado siempre se puede pasar. Un obstáculo que obligue a
 * frenar sí; uno que no deje pasar, no.
 *
 * Las posiciones esquivan las cajas de objeto, las plataformas de turbo y las
 * rampas de planeo de cada circuito: tropezar justo al coger un objeto o al
 * despegar es frustrante y parece un fallo, no una trampa.
 *
 * Los lados se alternan para que haya que trenzar en lugar de pegarse a un
 * borde y olvidarse.
 */
type Disposicion = [TrackObstacleKind, number, number][];

const DISPOSICIONES: Record<string, Disposicion> = {
  // El primero: pocos y repartidos, para aprender.
  'candy-kingdom': [
    ['caramel', 0.14, -0.48],
    ['marshmallow', 0.27, 0.48],
    ['candy-cane', 0.4, -0.48],
    ['cupcake', 0.53, 0.48],
    ['lollipop', 0.66, -0.48],
    ['caramel', 0.78, 0.48],
    ['marshmallow', 0.9, -0.48],
    ['cupcake', 0.97, 0.48],
  ],

  // Bahía Coco-Chispa: ancha y rápida, así que sobre todo cosas que frenan.
  'paraiso-caribeno': [
    ['marshmallow', 0.15, -0.48],
    ['lollipop', 0.28, 0.48],
    ['marshmallow', 0.37, -0.48],
    ['caramel', 0.47, 0.48],
    ['cupcake', 0.68, -0.48],
    ['marshmallow', 0.88, 0.48],
    ['lollipop', 0.94, -0.48],
  ],

  // Ciudad Chicle Neón: la más estrecha y la de más agarre, o sea la más
  // rápida. Casi todos de los que aparecen y desaparecen: avisan con un
  // destello antes de activarse, y a esa velocidad hace falta el aviso.
  'ciudad-neon': [
    ['cupcake', 0.1, -0.5],
    ['candy-cane', 0.23, 0.5],
    ['cupcake', 0.37, -0.5],
    ['ice-cream', 0.49, 0.5],
    ['candy-cane', 0.61, -0.5],
    ['cupcake', 0.75, 0.5],
    ['ice-cream', 0.87, -0.5],
    ['candy-cane', 0.95, 0.5],
  ],

  // Cumbres Sundae: hielo, agarre 0.78. Aquí no va ni un caramelo: el caramelo
  // quita agarre, y quitar agarre sobre hielo es mandarte fuera sin remedio.
  // Los de aquí frenan o empujan, que se puede corregir.
  'reino-helado': [
    ['marshmallow', 0.1, -0.46],
    ['ice-cream', 0.3, 0.46],
    ['marshmallow', 0.38, -0.46],
    ['ice-cream', 0.46, 0.46],
    ['marshmallow', 0.57, -0.46],
    ['cupcake', 0.72, 0.46],
    ['ice-cream', 0.94, -0.46],
  ],

  // Volcán Choco-Lava: mezcla de todo, ya se supone oficio.
  'volcan-rush': [
    ['caramel', 0.08, -0.5],
    ['candy-cane', 0.23, 0.5],
    ['cupcake', 0.33, -0.5],
    ['marshmallow', 0.39, 0.5],
    ['caramel', 0.48, -0.5],
    ['lollipop', 0.64, 0.5],
    ['cupcake', 0.76, -0.5],
    ['candy-cane', 0.92, 0.5],
  ],

  // Vía Láctea de Confites: el último y el más estrecho. Los lados se alternan
  // sin descanso y más de la mitad están siempre puestos, así que no hay
  // destello que avise: hay que mirar la pista.
  'ruta-galaxia': [
    ['lollipop', 0.08, -0.52],
    ['cupcake', 0.2, 0.52],
    ['caramel', 0.31, -0.52],
    ['candy-cane', 0.43, 0.52],
    ['lollipop', 0.55, -0.52],
    ['cupcake', 0.68, 0.52],
    ['caramel', 0.81, -0.52],
    ['candy-cane', 0.93, 0.52],
  ],
};

/** Colocación fija y determinista: servidor y clientes montan el mismo trazado. */
export function createTrackObstacles(track: TrackGeometry): TrackObstacle[] {
  const disposicion = DISPOSICIONES[track.def.id];
  if (!disposicion) return [];
  return disposicion.map(([kind, t, fraccionLateral], index) => {
    const distance = t * track.length;
    const lateral = fraccionLateral * track.halfWidth;
    const point = track.pointAt(distance, lateral);
    return {
      id: index + 1,
      kind,
      distance,
      lateral,
      x: point.x,
      y: point.y,
      z: point.z,
      radius: kind === 'caramel' ? 4.8 : 3.8,
      phase: index * 1.73,
    };
  });
}

export function obstacleIsActive(obstacle: TrackObstacle, time: number): boolean {
  if (obstacle.kind === 'caramel' || obstacle.kind === 'lollipop') return true;
  if (obstacle.kind === 'candy-cane') return Math.sin((time + obstacle.phase) * 1.1) > -0.55;
  const cycle = ((time + obstacle.phase) % 6 + 6) % 6;
  return cycle >= 2.2 && cycle <= 4.2;
}

export function obstacleIsWarning(obstacle: TrackObstacle, time: number): boolean {
  if (obstacle.kind === 'caramel') return false;
  if (obstacle.kind === 'lollipop') return Math.sin((time + obstacle.phase) * 2) > 0.75;
  if (obstacle.kind === 'candy-cane') return Math.sin((time + obstacle.phase) * 1.1) < -0.55;
  const cycle = ((time + obstacle.phase) % 6 + 6) % 6;
  return cycle > 1.35 && cycle < 2.2;
}
