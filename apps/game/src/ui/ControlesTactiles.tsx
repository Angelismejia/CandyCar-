/**
 * Controles en pantalla para jugar en el propio teléfono.
 *
 * Hasta ahora el juego se podía jugar con teclado o emparejando el móvil como
 * mando de la PC. Abrirlo en el navegador del teléfono y jugar ahí mismo no
 * era posible: no había con qué conducir. Esto cubre ese hueco.
 *
 * Tres decisiones que condicionan el resto:
 *
 * 1. **Se usan eventos de puntero, no de toque.** Así los mismos botones
 *    responden al dedo, al ratón y a un lápiz sin escribir el código dos
 *    veces, y se pueden probar en el PC.
 *
 * 2. **Se captura el puntero al pulsar.** Sin eso, deslizar el dedo fuera del
 *    botón —que pasa constantemente en una curva— no dispara `pointerup` y el
 *    acelerador se queda pegado. La captura es lo que garantiza que el botón
 *    se suelte siempre, acabe el dedo donde acabe.
 *
 * 3. **El volante es una franja, no un botón.** Girar bien exige dosificar, y
 *    un botón solo sabe de todo o nada. Deslizando el pulgar por la franja se
 *    elige cuánto se gira, que es lo que diferencia tomar una curva de
 *    rebotar contra el muro.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { TOUCH_NEUTRO, type TouchInput } from '../input/localInput.js';

interface Props {
  /** Se llama en cada cambio con el estado completo de los botones. */
  onCambio: (touch: TouchInput) => void;
}

/**
 * ¿Conviene enseñar los controles táctiles?
 *
 * Se pregunta por el puntero, no por el ancho de la ventana ni por el nombre
 * del navegador. Una ventana estrecha en un portátil no necesita botones, y
 * una tablet ancha sí. `pointer: coarse` es justo «se maneja con el dedo».
 */
export function tieneTactil(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return 'ontouchstart' in window;
  }
}

export function ControlesTactiles({ onCambio }: Props): JSX.Element {
  const estado = useRef<TouchInput>({ ...TOUCH_NEUTRO });
  const franja = useRef<HTMLDivElement | null>(null);
  const [volanteVisual, setVolanteVisual] = useState(0);
  const [pulsados, setPulsados] = useState<Record<string, boolean>>({});

  const publicar = useCallback(() => {
    onCambio({ ...estado.current });
  }, [onCambio]);

  // Si el componente desaparece a media carrera (al pausar, por ejemplo) hay
  // que soltarlo todo: si no, el kart se queda acelerando solo.
  useEffect(() => {
    return () => {
      estado.current = { ...TOUCH_NEUTRO };
      onCambio({ ...TOUCH_NEUTRO });
    };
  }, [onCambio]);

  const fijar = useCallback(
    (clave: keyof TouchInput, valor: boolean) => {
      (estado.current[clave] as boolean) = valor;
      setPulsados((p) => (p[clave] === valor ? p : { ...p, [clave]: valor }));
      publicar();
    },
    [publicar],
  );

  /** Props comunes de un botón que se mantiene pulsado. */
  const boton = (clave: keyof TouchInput) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      // Primero se registra la pulsación y después se captura: si la captura
      // falla (pasa en algunos navegadores), el botón sigue funcionando.
      fijar(clave, true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* sin captura: el botón funciona igual, solo es menos tolerante */
      }
    },
    onPointerUp: () => fijar(clave, false),
    onPointerCancel: () => fijar(clave, false),
    // Sin esto, mantener pulsado abre el menú contextual de iOS y Android y
    // se pierde el control justo en mitad de una curva.
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    className: `tactil-boton${pulsados[clave] ? ' pulsado' : ''}`,
    type: 'button' as const,
  });

  const moverVolante = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const caja = franja.current?.getBoundingClientRect();
      if (!caja) return;
      // Posición del dedo dentro de la franja, de -1 a 1.
      const crudo = ((e.clientX - caja.left) / caja.width) * 2 - 1;
      // Zona muerta en el centro: sin ella es imposible ir recto, porque el
      // pulgar nunca se queda exactamente en el medio.
      const v = Math.abs(crudo) < 0.12 ? 0 : Math.max(-1, Math.min(1, crudo * 1.15));
      estado.current.volante = v;
      setVolanteVisual(v);
      publicar();
    },
    [publicar],
  );

  const soltarVolante = useCallback(() => {
    estado.current.volante = 0;
    setVolanteVisual(0);
    publicar();
  }, [publicar]);

  return (
    <>
      {/*
        Volver a la pista va aqui arriba, al lado del boton de pausa, y no
        abajo con los de conducir.

        Lo que hace es teletransportarte: en el teclado es la tecla R, que no
        se pulsa sin querer. Abajo estaba pegado al de objeto, justo encima de
        donde el pulgar derecho se pasa la carrera entre DERRAPE y GAS, y
        rozarlo te sacaba de la pista a mitad de curva. Arriba hay que ir a
        buscarlo a proposito, que es como debe ser una accion que no tiene
        vuelta atras.
      */}
      <button {...boton('rescate')} className="tactil-rescate" aria-label="Volver a la pista">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" />
        </svg>
      </button>

      <div className="tactil" aria-label="Controles del juego">
      <div className="tactil-izq">
        <div
          ref={franja}
          className="tactil-volante"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* ver arriba */
            }
            moverVolante(e);
          }}
          onPointerMove={(e) => {
            // `buttons` distingue arrastrar de solo pasar por encima: sin esto,
            // mover el ratón sobre la franja giraría el kart sin pulsar.
            if (e.buttons !== 0 || e.pointerType === 'touch') moverVolante(e);
          }}
          onPointerUp={soltarVolante}
          onPointerCancel={soltarVolante}
          onContextMenu={(e) => e.preventDefault()}
          role="slider"
          aria-label="Volante"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={Math.round(volanteVisual * 100)}
        >
          <span className="tactil-volante-pista" />
          <span
            className="tactil-volante-pomo"
            style={{ left: `${50 + volanteVisual * 42}%` }}
          />
          <span className="tactil-volante-texto">VOLANTE</span>
        </div>
      </div>

      <div className="tactil-der">
        {/*
          El freno pasa a este lado. Estaba pegado al volante, y como el
          volante se lleva con el pulgar izquierdo, frenar en una curva
          obligaba a soltar la direccion justo cuando hace mas falta. Aqui se
          frena con el pulgar derecho sin dejar de girar.
        */}
        <div className="tactil-fila-menor">
          <button {...boton('objeto')} aria-label="Usar objeto">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3l2.4 5.6L20 10l-4 3.9.9 5.6L12 17l-4.9 2.5.9-5.6L4 10l5.6-1.4z" />
            </svg>
          </button>
          <button {...boton('frenar')} aria-label="Frenar">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
        </div>
        <button {...boton('derrape')} aria-label="Derrapar">
          DERRAPE
        </button>
        <button {...boton('acelerar')} aria-label="Acelerar" className={`tactil-gas${pulsados.acelerar ? ' pulsado' : ''}`}
          onPointerDown={(e) => {
            fijar('acelerar', true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* ver arriba */
            }
          }}
          onPointerUp={() => fijar('acelerar', false)}
          onPointerCancel={() => fijar('acelerar', false)}
          onContextMenu={(e) => e.preventDefault()}
          type="button"
        >
          GAS
        </button>
      </div>
      </div>
    </>
  );
}
