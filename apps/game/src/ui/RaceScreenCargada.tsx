/**
 * La pantalla de carrera, cargada solo cuando hace falta.
 *
 * La carrera arrastra Three.js, que son 552 KB: más que todo el resto del
 * juego junto. Hasta ahora se descargaba al abrir la web, antes incluso de
 * ver el menú, aunque la mayoría de las visitas no llegan a correr en los
 * primeros segundos.
 *
 * Con la importación diferida, abrir el juego baja el menú y poco más, y
 * Three.js llega mientras se elige piloto y circuito. En un móvil con datos
 * eso es la diferencia entre entrar y cerrar la pestaña.
 *
 * Este envoltorio existe para que el resto del código no se entere: `App`
 * sigue escribiendo `<RaceScreen …>` igual que antes, con los mismos
 * parámetros, y el `Suspense` vive aquí dentro en vez de repartido por las
 * seis pantallas que montan una carrera.
 */

import { Suspense, lazy } from 'react';
import type { RaceScreenProps } from './RaceScreen.js';

const Carrera = lazy(() =>
  import('./RaceScreen.js').then((modulo) => ({ default: modulo.RaceScreen })),
);

export function RaceScreen(props: RaceScreenProps): JSX.Element {
  return (
    <Suspense
      fallback={
        <div className="pantalla pantalla-cargando">
          <div className="fondo-animado" />
          <p>Preparando la pista…</p>
        </div>
      }
    >
      <Carrera {...props} />
    </Suspense>
  );
}
