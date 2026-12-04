/**
 * HUD de carrera.
 *
 * Recibe una foto del estado (`HudSnapshot`) ya calculada por el motor, unas 10
 * veces por segundo. No lee nada del motor por su cuenta ni se redibuja a 60
 * fps: eso mantiene React fuera del presupuesto de frame del render 3D.
 */

import { useEffect, useRef } from 'react';
import { getItem } from '@candy-car/shared';
import type { HudSnapshot, MinimapPoint } from '../engine/RaceEngine.js';
import { CAMERA_MODE_LABELS } from '../three/camera.js';
import { formatTime } from '../util.js';

interface MinimapProps {
  path: MinimapPoint[];
  blips: HudSnapshot['blips'];
  size?: number;
}

/**
 * Minimapa dibujado en un canvas 2D.
 * Usamos canvas y no SVG porque los puntos se mueven 10 veces por segundo y
 * crear nodos del DOM para eso es desperdiciar trabajo.
 */
function Minimap({ path, blips, size = 128 }: MinimapProps): JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const pad = 10;
    const inner = size - pad * 2;
    const toPx = (p: MinimapPoint): [number, number] => [pad + p.x * inner, pad + p.y * inner];

    // Trazado del circuito.
    if (path.length > 1) {
      ctx.beginPath();
      const [sx, sy] = toPx(path[0]!);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < path.length; i++) {
        const [x, y] = toPx(path[i]!);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Karts. El jugador se dibuja al final para que quede encima.
    const ordered = [...blips].sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
    for (const blip of ordered) {
      const [x, y] = toPx(blip);
      ctx.beginPath();
      ctx.arc(x, y, blip.isPlayer ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = blip.color;
      ctx.fill();
      ctx.lineWidth = blip.isPlayer ? 2.4 : 1.2;
      ctx.strokeStyle = blip.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.5)';
      ctx.stroke();
    }
  }, [path, blips, size]);

  return <canvas ref={ref} style={{ width: size, height: size, display: 'block' }} />;
}

interface HudProps {
  snapshot: HudSnapshot;
  minimapPath: MinimapPoint[];
  showFps: boolean;
}

export function Hud({ snapshot, minimapPath, showFps }: HudProps): JSX.Element {
  const s = snapshot;
  /*
    En modo fiesta la pantalla esta partida y estas cajas son de una sola
    persona: el minimapa y el velocimetro caerian dentro de la vista de otro
    jugador, contandole datos que no son suyos. Se ocultan por CSS y cada
    vista pinta su propio marcador. Lo que si se queda es la cuenta atras y
    los avisos, que valen para todos.
  */
  const fiesta = s.locales.length >= 2;
  const countdownLabel =
    s.phase === 'cuenta-atras'
      ? s.countdown > 0.9
        ? String(Math.min(3, Math.ceil(s.countdown - 0.9)))
        : '¡YA!'
      : null;

  return (
    <div className={`hud${fiesta ? ' hud--fiesta' : ''}`}>
      {fiesta && (
        <div className={`fiesta-marcadores fiesta-marcadores--${s.locales.length}`}>
          {s.locales.map((j) => (
            <div className="fiesta-marcador" key={j.id}>
              <span className="fiesta-marcador-pos">{j.position}</span>
              <span className="fiesta-marcador-datos">
                <strong>{j.name}</strong>
                <small>
                  Vuelta {j.lap}/{s.totalLaps} · {Math.round(j.speedKmh)} km/h
                </small>
              </span>
            </div>
          ))}
        </div>
      )}
      {/* Posicion */}
      <div className="hud-caja hud-posicion">
        <span className="hud-posicion-num">{s.position}</span>
        <span className="hud-posicion-total">/{s.totalRacers}</span>
      </div>

      {/* Vuelta */}
      <div className="hud-caja hud-vuelta">
        <div className="hud-etiqueta">Vuelta</div>
        <div className="hud-valor">
          {s.lap}
          <span style={{ opacity: 0.55, fontSize: '0.9rem' }}>/{s.totalLaps}</span>
        </div>
      </div>

      {/* Tiempos */}
      <div className="hud-caja hud-tiempos">
        <div className="hud-tiempo-fila">
          <span>Tiempo</span>
          <strong>{formatTime(s.raceTimeMs)}</strong>
        </div>
        <div className="hud-tiempo-fila">
          <span>Última</span>
          <strong>{formatTime(s.lastLapMs)}</strong>
        </div>
        <div className="hud-tiempo-fila">
          <span>Mejor</span>
          <strong style={{ color: 'var(--oro)' }}>{formatTime(s.bestLapMs)}</strong>
        </div>
      </div>

      {/* Clasificacion */}
      <div className="hud-caja hud-clasificacion">
        <ol>
          {s.standings.map((row) => (
            <li key={row.racerId} className={row.isPlayer ? 'yo' : undefined}>
              <span className="hud-pos-mini">{row.position}</span>
              <span className="hud-punto" style={{ background: row.color }} />
              <span>{row.name}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* Minimapa */}
      <div className="hud-caja hud-minimapa">
        <Minimap path={minimapPath} blips={s.blips} />
      </div>

      {/* Velocimetro, nitro y carga de derrape */}
      <div className="hud-caja hud-velocimetro">
        <div className="hud-kmh">
          {Math.round(s.speedKmh)}
          <small>km/h</small>
        </div>
        <div className="hud-etiqueta" style={{ textAlign: 'left' }}>
          Nitro
        </div>
        <div className="hud-barra hud-nitro">
          <div className="hud-barra-relleno" style={{ width: `${s.nitro * 100}%` }} />
        </div>
        {s.driftCharge > 0 && (
          <>
            <div className="hud-etiqueta" style={{ textAlign: 'left', marginTop: '0.25rem' }}>
              Derrape
            </div>
            <div className="hud-barra hud-derrape">
              <div className="hud-barra-relleno" style={{ width: `${s.driftCharge * 100}%` }} />
            </div>
          </>
        )}
        <div className="hud-etiqueta" style={{ marginTop: '0.3rem', opacity: 0.45 }}>
          {CAMERA_MODE_LABELS[s.cameraMode]} · C
        </div>
      </div>

      {/* Objeto y monedas */}
      <div className="hud-caja hud-objeto">
        <div className="hud-etiqueta">Objeto</div>
        <div className={`ranura-objeto${s.item ? ' llena' : ''}`}>
          {s.item ? (
            <span
              className="objeto-ficha"
              style={{ background: getItem(s.item).color }}
              title={getItem(s.item).description}
            >
              {getItem(s.item).name}
            </span>
          ) : (
            <span className="objeto-vacio">—</span>
          )}
        </div>
        {s.item && <div className="objeto-pista">Pulsa E</div>}
        {s.shield && <div className="objeto-escudo">Escudo activo</div>}
      </div>

      {/* Avisos */}
      {s.wrongWay && <div className="hud-aviso">¡SENTIDO CONTRARIO!</div>}

      {countdownLabel && (
        <div
          key={countdownLabel}
          className={`cuenta-atras${countdownLabel === '¡YA!' ? ' ya' : ''}`}
        >
          {countdownLabel}
        </div>
      )}

      {showFps && <div className="fps">{Math.round(s.fps)} fps</div>}
    </div>
  );
}
