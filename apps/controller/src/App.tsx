/**
 * Interfaz del mando (el telefono).
 *
 * Decisiones de diseno que no son estéticas sino funcionales:
 *
 *  - Se usan eventos de puntero (`pointerdown`/`pointerup`) y no `onClick`.
 *    Con click no hay multitáctil: no podrias acelerar y derrapar a la vez.
 *  - Cada boton captura su puntero, asi que si arrastras el dedo fuera del
 *    boton sigue pulsado, como en un mando de verdad.
 *  - El volante se dibuja con una transformacion CSS, no redibujando un
 *    canvas: la GPU lo mueve gratis y el movil no se calienta.
 *  - Nada hace scroll ni zoom: en pleno adelantamiento, un gesto accidental
 *    que mueva la pagina arruina la carrera.
 */

import { useEffect, useRef, useState } from 'react';
import { CHARACTERS, DEFAULT_STEERING_SETTINGS } from '@candy-car/shared';
import { useController, type Botones, type EstadoSensores } from './useController.js';

export function App(): JSX.Element {
  const c = useController();
  const [ajustesAbiertos, setAjustesAbiertos] = useState(false);
  const [vertical, setVertical] = useState(() => window.innerHeight > window.innerWidth);

  // Bloquear gestos del navegador que estropearian la partida.
  useEffect(() => {
    const noScroll = (e: TouchEvent): void => {
      if (e.touches.length > 0) e.preventDefault();
    };
    document.addEventListener('touchmove', noScroll, { passive: false });
    const noZoom = (e: Event): void => e.preventDefault();
    document.addEventListener('gesturestart', noZoom);
    document.addEventListener('dblclick', noZoom);

    const alGirar = (): void => setVertical(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', alGirar);
    window.addEventListener('orientationchange', alGirar);

    return () => {
      document.removeEventListener('touchmove', noScroll);
      document.removeEventListener('gesturestart', noZoom);
      document.removeEventListener('dblclick', noZoom);
      window.removeEventListener('resize', alGirar);
      window.removeEventListener('orientationchange', alGirar);
    };
  }, []);

  // Si la ventana pierde el foco (llamada entrante, notificacion), soltamos
  // todos los botones: el kart no debe quedarse acelerando solo.
  useEffect(() => {
    const alOcultar = (): void => {
      if (document.visibilityState === 'hidden') c.soltarTodo();
    };
    document.addEventListener('visibilitychange', alOcultar);
    window.addEventListener('blur', c.soltarTodo);
    return () => {
      document.removeEventListener('visibilitychange', alOcultar);
      window.removeEventListener('blur', c.soltarTodo);
    };
  }, [c.soltarTodo]);

  if (c.fase === 'emparejar') {
    return <PantallaEmparejar c={c} />;
  }

  return (
    <div className="mando">
      {vertical && (
        <div className="girar-aviso">
          <div className="girar-icono">📱</div>
          <strong>Gira el teléfono</strong>
          <span>El volante funciona en horizontal</span>
        </div>
      )}

      <BarraEstado c={c} />

      <div className="zona-juego">
        <LadoIzquierdo c={c} />
        <Volante c={c} />
        <LadoDerecho c={c} />
      </div>

      <div className="barra-inferior">
        <button className="mini" onPointerDown={c.calibrar}>
          🎯 Centrar
        </button>
        <button className="mini" onPointerDown={() => setAjustesAbiertos((v) => !v)}>
          ⚙ Ajustes
        </button>
        <button className="mini" onPointerDown={c.enviarPausa}>
          ⏸ Pausa
        </button>
        <button className="mini peligro" onPointerDown={c.desconectar}>
          ✕ Salir
        </button>
      </div>

      {ajustesAbiertos && <PanelAjustes c={c} onCerrar={() => setAjustesAbiertos(false)} />}
      {c.mensaje && <div className="aviso-flotante">{c.mensaje}</div>}
    </div>
  );
}

type Ctrl = ReturnType<typeof useController>;

// ---------------------------------------------------------------------------
// Emparejamiento
// ---------------------------------------------------------------------------

const TEXTOS_SENSOR: Record<EstadoSensores, { titulo: string; detalle: string }> = {
  desconocido: { titulo: 'Comprobando sensores…', detalle: '' },
  pendiente: {
    titulo: 'Sensores disponibles',
    detalle: 'Pulsa «Activar volante» para usar el movimiento del teléfono.',
  },
  comprobando: {
    titulo: 'Comprobando el sensor…',
    detalle: 'Mueve un poco el teléfono.',
  },
  activo: { titulo: 'Volante por movimiento activo', detalle: 'Gira el teléfono para conducir.' },
  denegado: {
    titulo: 'Sin permiso para el movimiento',
    detalle:
      'Si lo rechazaste sin querer, vuelve a pulsar el botón. En iPhone, si no te pregunta nada, entra en Ajustes › Safari y enciende «Movimiento y orientación».',
  },
  'no-soportado': {
    titulo: 'Este dispositivo no tiene sensores',
    detalle: 'Usarás el volante táctil, que funciona igual de bien con el dedo.',
  },
  'sin-https': {
    titulo: 'Sin conexión segura (https)',
    detalle:
      'Los navegadores solo dan los sensores de movimiento en páginas https. Puedes conducir con el volante táctil. Para el volante por movimiento, el PC tiene que servir el juego por https (mira docs/DEPLOYMENT.md).',
  },
  'sin-datos': {
    titulo: 'El sensor no manda datos',
    detalle:
      'En iPhone esto casi siempre es Ajustes › Safari › «Movimiento y orientación», que está apagado. Enciéndelo, recarga y vuelve a intentarlo. Mientras, tienes el volante táctil.',
  },
};

function PantallaEmparejar({ c }: { c: Ctrl }): JSX.Element {
  const [codigo, setCodigo] = useState(c.codigoInicial);
  const [nombre, setNombre] = useState(() => {
    try {
      return localStorage.getItem('candycar.mando.nombre') ?? '';
    } catch {
      return '';
    }
  });
  /*
    Piloto elegido desde el movil.

    Hace falta para el modo fiesta: si cuatro personas se sientan delante de
    la misma pantalla, el juego no puede adivinar con quien quiere correr
    cada una, y repartirlos por orden de llegada deja a casi todos con un
    piloto que no han pedido.

    Se recuerda, como el nombre: en la siguiente partida ya esta puesto.
  */
  const [personaje, setPersonaje] = useState(() => {
    try {
      return localStorage.getItem('candycar.mando.personaje') ?? CHARACTERS[0]!.id;
    } catch {
      return CHARACTERS[0]!.id;
    }
  });

  const info = TEXTOS_SENSOR[c.sensores];
  // Se puede reintentar siempre que el fallo pueda deberse a un ajuste del
  // telefono. Antes el boton desaparecia al primer fallo y la unica salida era
  // recargar la pagina, que es justo lo que nadie adivina que hay que hacer.
  const puedeActivar =
    c.sensores === 'pendiente' ||
    c.sensores === 'desconocido' ||
    c.sensores === 'denegado' ||
    c.sensores === 'sin-datos';
  const etiquetaActivar =
    c.sensores === 'denegado' || c.sensores === 'sin-datos'
      ? 'Reintentar el volante por movimiento'
      : 'Activar volante por movimiento';

  const conectar = (): void => {
    const limpio = codigo.replace(/\D/g, '').slice(0, 6);
    if (limpio.length !== 6) {
      c.setError('El código son 6 dígitos.');
      return;
    }
    try {
      localStorage.setItem('candycar.mando.nombre', nombre);
      localStorage.setItem('candycar.mando.personaje', personaje);
    } catch {
      /* ignorado */
    }
    c.conectar(limpio, nombre || 'Jugador', personaje);
  };

  return (
    <div className="emparejar">
      <h1 className="marca">
        CANDY <span>CAR</span>
      </h1>
      <p className="marca-sub">Volante inalámbrico</p>

      <div className="tarjeta">
        <label className="campo">
          <span>Código del PC</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            placeholder="000000"
            maxLength={6}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="codigo"
          />
        </label>

        <label className="campo">
          <span>Tu nombre</span>
          <input
            placeholder="Jugador"
            maxLength={16}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </label>

        <div className="campo">
          <span>Tu piloto</span>
          <div className="pilotos">
            {CHARACTERS.map((piloto) => (
              <button
                key={piloto.id}
                type="button"
                className={`piloto${piloto.id === personaje ? ' piloto-activo' : ''}`}
                style={{ ['--color-piloto' as string]: piloto.kartColors[0] }}
                onClick={() => setPersonaje(piloto.id)}
                aria-pressed={piloto.id === personaje}
              >
                <span className="piloto-punto" aria-hidden="true" />
                {piloto.name}
              </button>
            ))}
          </div>
        </div>

        <div className={`estado-sensor ${c.sensores}`}>
          <strong>{info.titulo}</strong>
          {info.detalle && <span>{info.detalle}</span>}
        </div>

        {puedeActivar && (
          <button className="boton-sensor" onClick={() => void c.activarSensores()}>
            {etiquetaActivar}
          </button>
        )}

        {c.error && <div className="error">{c.error}</div>}
        {c.mensaje && <div className="info">{c.mensaje}</div>}

        <button className="boton-principal" onClick={conectar}>
          Conectar
        </button>

        <p className="pie">
          Para usar el movimiento, pon el teléfono en horizontal con la pantalla hacia ti,
          como un volante; no lo apoyes plano. Si los sensores no están disponibles tendrás
          un volante táctil.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pantalla de conducción
// ---------------------------------------------------------------------------

function BarraEstado({ c }: { c: Ctrl }): JSX.Element {
  const t = c.telemetria;
  const calidad =
    c.ping === null ? 'desconocida' : c.ping < 60 ? 'buena' : c.ping < 140 ? 'media' : 'mala';

  return (
    <div className="barra-estado">
      <span className={`punto ${c.conectado ? 'ok' : 'ko'}`} />
      <span className={`ping ${calidad}`}>{c.ping === null ? '—' : `${c.ping} ms`}</span>
      {t ? (
        <>
          <span className="dato">
            <b>{Math.round(t.speedKmh)}</b> km/h
          </span>
          <span className="dato">
            Pos <b>{t.position}</b>/{t.totalRacers}
          </span>
          <span className="dato">
            Vuelta <b>{t.lap}</b>/{t.totalLaps}
          </span>
          <span className="dato piloto" style={{ color: t.characterColor }}>
            {t.characterName}
          </span>
        </>
      ) : (
        <span className="dato">Esperando a la carrera…</span>
      )}
      <span className="dato fuente">{c.usandoSensores ? 'Movimiento' : 'Táctil'}</span>
    </div>
  );
}

function Volante({ c }: { c: Ctrl }): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const arrastrando = useRef(false);
  const centroX = useRef(0);

  // El volante gira 120 grados como mucho: mas que eso se ve raro.
  const giro = c.steerMostrado * 120;

  // --- Volante tactil: arrastrar con el dedo ---------------------------
  const alBajar = (e: React.PointerEvent): void => {
    if (c.usandoSensores) return;
    arrastrando.current = true;
    const caja = ref.current?.getBoundingClientRect();
    centroX.current = caja ? caja.left + caja.width / 2 : e.clientX;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* sin captura: se puede girar igual mientras el dedo siga encima */
    }
  };

  const alMover = (e: React.PointerEvent): void => {
    if (!arrastrando.current || c.usandoSensores) return;
    const caja = ref.current?.getBoundingClientRect();
    const radio = caja ? caja.width / 2 : 100;
    const delta = (e.clientX - centroX.current) / radio;
    c.setVolanteTactil(Math.max(-1, Math.min(1, delta)));
  };

  const alSoltar = (): void => {
    if (!arrastrando.current) return;
    arrastrando.current = false;
    // Al soltar, el volante vuelve al centro, como el de un coche.
    c.setVolanteTactil(0);
  };

  return (
    <div className="volante-zona">
      <div
        className={`volante ${c.usandoSensores ? 'sensor' : 'tactil'}`}
        ref={ref}
        onPointerDown={alBajar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={alSoltar}
        style={{ transform: `rotate(${giro}deg)` }}
      >
        <div className="volante-aro" />
        <div className="volante-radio h" />
        <div className="volante-radio v" />
        <div className="volante-centro" />
      </div>

      <div className="volante-info">
        <div className="barra-giro">
          <div className="barra-giro-centro" />
          <div
            className="barra-giro-aguja"
            style={{ left: `${50 + c.steerMostrado * 50}%` }}
          />
        </div>
        <span className="angulo">
          {c.usandoSensores ? `${Math.round(c.anguloMostrado)}°` : 'Arrastra para girar'}
        </span>
        {c.usandoSensores && !c.calibrado && (
          <span className="pista">Sujétalo vertical, con la pantalla hacia ti, y pulsa «Centrar»</span>
        )}
      </div>
    </div>
  );
}

interface BotonProps {
  c: Ctrl;
  boton: keyof Botones;
  etiqueta: string;
  clase: string;
}

function BotonMando({ c, boton, etiqueta, clase }: BotonProps): JSX.Element {
  const activo = c.botones[boton];
  return (
    <button
      className={`boton-mando ${clase} ${activo ? 'pulsado' : ''}`}
      onPointerDown={(e) => {
        // Primero registrar la pulsacion y despues capturar el puntero.
        // setPointerCapture puede lanzar excepcion (puntero ya liberado,
        // eventos sinteticos, algun navegador raro) y si lo pusieramos antes,
        // esa excepcion dejaria el boton sin responder.
        c.pulsar(boton, true);
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* sin captura: el boton sigue funcionando igual */
        }
      }}
      onPointerUp={() => c.pulsar(boton, false)}
      onPointerCancel={() => c.pulsar(boton, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {etiqueta}
    </button>
  );
}

function LadoIzquierdo({ c }: { c: Ctrl }): JSX.Element {
  return (
    <div className="lado izquierdo">
      <BotonMando c={c} boton="frenar" etiqueta="FRENO" clase="freno" />
      <BotonMando c={c} boton="derrape" etiqueta="DERRAPE" clase="derrape" />
    </div>
  );
}

function LadoDerecho({ c }: { c: Ctrl }): JSX.Element {
  return (
    <div className="lado derecho">
      <BotonMando c={c} boton="acelerar" etiqueta="GAS" clase="gas" />
      <div className="fila-secundaria">
        <BotonMando c={c} boton="nitro" etiqueta="NITRO" clase="nitro" />
        <BotonMando c={c} boton="objeto" etiqueta="OBJETO" clase="objeto" />
      </div>
    </div>
  );
}

function PanelAjustes({ c, onCerrar }: { c: Ctrl; onCerrar: () => void }): JSX.Element {
  const a = c.ajustes;
  const set = (patch: Partial<typeof a>): void => c.setAjustes({ ...a, ...patch });

  return (
    <div className="panel-ajustes">
      <div className="panel-cabecera">
        <strong>Ajustes del volante</strong>
        <button className="mini" onPointerDown={onCerrar}>
          Cerrar
        </button>
      </div>

      <Deslizador
        etiqueta="Sensibilidad"
        valor={a.sensitivity}
        min={0.4}
        max={2.5}
        paso={0.1}
        formato={(v) => `${v.toFixed(1)}x`}
        onCambio={(sensitivity) => set({ sensitivity })}
      />
      <Deslizador
        etiqueta="Giro máximo"
        valor={a.maxAngleDeg}
        min={15}
        max={90}
        paso={5}
        formato={(v) => `${v}°`}
        onCambio={(maxAngleDeg) => set({ maxAngleDeg })}
      />
      <Deslizador
        etiqueta="Zona muerta"
        valor={a.deadzoneDeg}
        min={0}
        max={12}
        paso={1}
        formato={(v) => `${v}°`}
        onCambio={(deadzoneDeg) => set({ deadzoneDeg })}
      />
      <Deslizador
        etiqueta="Suavizado"
        valor={a.smoothing}
        min={0}
        max={0.85}
        paso={0.05}
        formato={(v) => (v === 0 ? 'ninguno' : v.toFixed(2))}
        onCambio={(smoothing) => set({ smoothing })}
      />

      <label className="interruptor">
        <input
          type="checkbox"
          checked={a.invert}
          onChange={(e) => set({ invert: e.target.checked })}
        />
        Invertir el giro
      </label>
      <label className="interruptor">
        <input
          type="checkbox"
          checked={a.autoThrottle}
          onChange={(e) => set({ autoThrottle: e.target.checked })}
        />
        Acelerador automático
      </label>

      <button
        className="mini"
        onPointerDown={() => c.setAjustes({ ...DEFAULT_STEERING_SETTINGS })}
      >
        Restaurar valores por defecto
      </button>
    </div>
  );
}

function Deslizador({
  etiqueta,
  valor,
  min,
  max,
  paso,
  formato,
  onCambio,
}: {
  etiqueta: string;
  valor: number;
  min: number;
  max: number;
  paso: number;
  formato: (v: number) => string;
  onCambio: (v: number) => void;
}): JSX.Element {
  return (
    <label className="deslizador">
      <span>
        {etiqueta} <b>{formato(valor)}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={paso}
        value={valor}
        onChange={(e) => onCambio(Number(e.target.value))}
      />
    </label>
  );
}
