/**
 * Objetos y obstáculos de CANDY CAR.
 *
 * El reparto NO es uniforme: depende de la posición en carrera. Quien va
 * último recibe objetos potentes y quien va primero recibe sobre todo defensa.
 * Eso es lo que mantiene una carrera viva hasta la última curva; con reparto
 * plano, el que se escapa al principio gana siempre y el resto deja de jugar.
 *
 * El equilibrio está pensado para que ayudar al rezagado no sea un regalo:
 * el que va primero sigue teniendo escudo y el charco para defenderse.
 */

export type ItemId =
  | 'candy-rush'
  | 'sugar-shield'
  | 'chocolate-splash'
  | 'mint-splatter'
  | 'lightning-pulse'
  | 'rainbow-boost'
  | 'frost-burst';

/** Cómo se comporta el objeto al usarlo. */
export type ItemKind =
  | 'impulso' // acelera a quien lo usa
  | 'escudo' // protege de un golpe
  | 'mancha' // deja una zona resbaladiza
  | 'salpicadura' // cubre brevemente la vista de rivales que van delante
  | 'ataque'; // afecta a los rivales de alrededor

export interface ItemDefinition {
  id: ItemId;
  name: string;
  description: string;
  kind: ItemKind;
  /** Segundos que dura el efecto. */
  duration: number;
  /** Color para el HUD y el modelo 3D. */
  color: string;
  /** Alcance en metros (solo para 'ataque'). */
  radius?: number;
}

export const ITEMS: ItemDefinition[] = [
  {
    id: 'candy-rush',
    name: 'Candy Rush',
    description: 'Un empujón de velocidad inmediato.',
    kind: 'impulso',
    duration: 2.2,
    color: '#ff4d8d',
  },
  {
    id: 'rainbow-boost',
    name: 'Rainbow Boost',
    description: 'Impulso largo y potente.',
    kind: 'impulso',
    duration: 3.6,
    color: '#c084fc',
  },
  {
    id: 'sugar-shield',
    name: 'Sugar Shield',
    description: 'Absorbe el próximo golpe que recibas.',
    kind: 'escudo',
    duration: 9,
    color: '#4de3ff',
  },
  {
    id: 'chocolate-splash',
    name: 'Chocolate Splash',
    description: 'Deja una mancha resbaladiza en la pista.',
    kind: 'mancha',
    duration: 18,
    color: '#7a4328',
  },
  {
    id: 'mint-splatter',
    name: 'Mint Splash',
    description: 'Salpica glaseado a los rivales que van delante y les cubre parte de la vista.',
    kind: 'salpicadura',
    duration: 3.2,
    color: '#a8ebc2',
    radius: 76,
  },
  {
    id: 'lightning-pulse',
    name: 'Lightning Pulse',
    description: 'Descarga que descontrola a los rivales cercanos.',
    kind: 'ataque',
    duration: 1.6,
    color: '#ffd166',
    radius: 42,
  },
  {
    id: 'frost-burst',
    name: 'Frost Burst',
    description: 'Congela el agarre de los rivales de alrededor.',
    kind: 'ataque',
    duration: 3,
    color: '#cfe8ff',
    radius: 36,
  },
];

export const ITEMS_BY_ID: Record<ItemId, ItemDefinition> = ITEMS.reduce(
  (acc, i) => {
    acc[i.id] = i;
    return acc;
  },
  {} as Record<ItemId, ItemDefinition>,
);

export function getItem(id: ItemId): ItemDefinition {
  return ITEMS_BY_ID[id];
}

/**
 * Pesos de reparto según en qué parte de la carrera vas.
 * `t` es tu posición normalizada: 0 = primero, 1 = último.
 */
interface Peso {
  id: ItemId;
  /** Peso cuando vas primero. */
  delante: number;
  /** Peso cuando vas último. */
  detras: number;
}

const PESOS: Peso[] = [
  { id: 'sugar-shield', delante: 34, detras: 6 },
  // El charco hereda el peso de la burbuja, que se quito del juego: si no,
  // quien va primero se quedaba sin nada con lo que defender la posicion.
  { id: 'chocolate-splash', delante: 52, detras: 18 },
  { id: 'mint-splatter', delante: 1, detras: 13 },
  { id: 'candy-rush', delante: 12, detras: 26 },
  { id: 'frost-burst', delante: 2, detras: 18 },
  { id: 'lightning-pulse', delante: 0, detras: 16 },
  { id: 'rainbow-boost', delante: 0, detras: 16 },
];

/**
 * Elige un objeto para quien va en la posición `position` de `total`.
 * `random` se pasa desde fuera para que el resultado sea reproducible: con la
 * misma semilla, la misma carrera da los mismos objetos en cliente y servidor.
 */
export function rollItem(position: number, total: number, random: () => number): ItemId {
  const t = total <= 1 ? 0 : (position - 1) / (total - 1);

  let suma = 0;
  const pesos = PESOS.map((p) => {
    const peso = p.delante + (p.detras - p.delante) * t;
    suma += peso;
    return { id: p.id, peso };
  });

  let tirada = random() * suma;
  for (const p of pesos) {
    tirada -= p.peso;
    if (tirada <= 0) return p.id;
  }
  return 'candy-rush';
}
