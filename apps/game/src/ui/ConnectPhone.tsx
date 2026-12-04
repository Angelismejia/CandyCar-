/**
 * Pantalla «Conectar teléfono».
 *
 * Muestra el QR y el código de 6 dígitos, y explica con claridad qué puede y
 * qué no puede hacer el móvil según cómo esté servida la página. Ese último
 * punto importa: si la URL no es https, el navegador del teléfono NO entrega
 * los sensores de movimiento, y es mucho mejor decirlo aquí que dejar que el
 * jugador descubra solo que el volante no gira.
 */

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { phoneLink, type EstadoEnlace } from '../net/phoneLink.js';
import { CabeceraPantalla } from './Submenus.js';

export interface ConnectPhoneProps {
  onBack: () => void;
  /** Huecos que se ofrecen a los mandos. */
  slots: { slotId: string; label: string }[];
  titulo?: string;
  subtitulo?: string;
  /**
   * Modo fiesta: con esto, la pantalla deja de ser solo de emparejar y pasa
   * a ser la sala de espera de una carrera en una misma pantalla. Recibe los
   * huecos que han cogido un movil, en orden.
   */
  onEmpezar?: (huecos: { slotId: string; nombre: string; personaje: string | null }[]) => void;
  /** Cuantos mandos hacen falta para poder empezar. */
  minimo?: number;
}

export function ConnectPhone({
  onBack,
  slots,
  titulo = 'Conectar teléfono',
  subtitulo = 'Tu móvil como volante inalámbrico',
  onEmpezar,
  minimo = 2,
}: ConnectPhoneProps): JSX.Element {
  const [estado, setEstado] = useState<EstadoEnlace>(phoneLink.snapshot);
  const [qr, setQr] = useState<string | null>(null);
  const [segundos, setSegundos] = useState<number | null>(null);

  // Abrir sesión al entrar.
  useEffect(() => {
    const off = phoneLink.subscribe(setEstado);
    phoneLink.crearSesion(slots.map((s) => ({ ...s, takenBy: null })));
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Generar la imagen del QR cuando llega la URL.
  useEffect(() => {
    const url = estado.info?.controllerUrl;
    if (!url) {
      setQr(null);
      return;
    }
    let cancelado = false;
    QRCode.toDataURL(url, {
      width: 420,
      margin: 1,
      color: { dark: '#2a0a19', light: '#fffaf3' },
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => {
        if (!cancelado) setQr(dataUrl);
      })
      .catch(() => setQr(null));
    return () => {
      cancelado = true;
    };
  }, [estado.info?.controllerUrl]);

  // Cuenta atrás de caducidad del código.
  useEffect(() => {
    const expira = estado.info?.expiresAt;
    if (!expira) {
      setSegundos(null);
      return;
    }
    const tick = (): void => setSegundos(Math.max(0, Math.round((expira - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [estado.info?.expiresAt]);

  const mandos = [...estado.mandos.entries()];
  const seguro = estado.info?.secure ?? false;

  return (
    <div className="pantalla">
      <div className="fondo-animado" />
      <div className="config">
        <CabeceraPantalla titulo={titulo} subtitulo={subtitulo} onBack={onBack} />

        {estado.error && (
          <div className="panel" style={{ borderColor: '#f87171' }}>
            <h3 className="panel-titulo" style={{ color: '#ff9d9d' }}>
              No hay conexión con el servidor
            </h3>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>{estado.error}</p>
            <p style={{ fontSize: '0.8rem', opacity: 0.7, marginBottom: 0 }}>
              Abre otra terminal en la carpeta del proyecto y ejecuta{' '}
              <code>npm run dev:server</code>.
            </p>
          </div>
        )}

        <div className="config-fila">
          {/* --- QR --- */}
          <div className="panel" style={{ textAlign: 'center' }}>
            <h3 className="panel-titulo">1 · Escanea con el móvil</h3>
            {qr ? (
              <img
                src={qr}
                alt="Código QR para conectar el teléfono"
                style={{
                  width: 'min(300px, 70vw)',
                  borderRadius: 18,
                  border: '6px solid #fffaf3',
                  boxShadow: '0 14px 40px rgba(0,0,0,0.45)',
                }}
              />
            ) : (
              <div
                style={{
                  width: 'min(300px, 70vw)',
                  aspectRatio: '1',
                  margin: '0 auto',
                  display: 'grid',
                  placeItems: 'center',
                  borderRadius: 18,
                  border: '2px dashed rgba(255,255,255,0.25)',
                }}
              >
                <span style={{ opacity: 0.6 }}>Generando código…</span>
              </div>
            )}

            {estado.info && (
              <>
                <div className="hud-etiqueta" style={{ marginTop: '0.8rem' }}>
                  o teclea este código en el móvil
                </div>
                <div
                  style={{
                    fontFamily: 'var(--fuente-titulo)',
                    fontSize: 'clamp(2rem, 7vw, 3.2rem)',
                    fontWeight: 800,
                    letterSpacing: '0.22em',
                    color: 'var(--oro)',
                  }}
                >
                  {estado.info.code}
                </div>
                <div style={{ fontSize: '0.76rem', opacity: 0.6 }}>
                  {segundos !== null && segundos > 0
                    ? `Caduca en ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`
                    : 'Código caducado. Vuelve atrás y entra otra vez.'}
                </div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    opacity: 0.55,
                    marginTop: '0.5rem',
                    wordBreak: 'break-all',
                  }}
                >
                  {estado.info.controllerUrl}
                </div>
              </>
            )}
          </div>

          {/* --- Instrucciones y estado --- */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="panel">
              <h3 className="panel-titulo">2 · En el teléfono</h3>
              <ol
                style={{
                  margin: 0,
                  paddingLeft: '1.1rem',
                  fontSize: '0.88rem',
                  lineHeight: 1.7,
                }}
              >
                <li>Se abre la web del volante. No hay que instalar nada.</li>
                <li>
                  Pulsa <strong>Activar volante por movimiento</strong> y acepta el permiso.
                </li>
                <li>Pon el móvil en horizontal, con la pantalla hacia ti, como un volante; no lo dejes plano.</li>
                <li>Sujétalo recto y pulsa <strong>Centrar</strong>. Inclina los bordes para girar.</li>
              </ol>
            </div>

            <div
              className="panel"
              style={{ borderColor: seguro ? 'rgba(110,231,183,0.6)' : 'rgba(255,209,102,0.6)' }}
            >
              <h3
                className="panel-titulo"
                style={{ color: seguro ? '#6ee7b7' : 'var(--oro)' }}
              >
                {seguro ? 'Volante por movimiento disponible' : 'Atención: conexión sin https'}
              </h3>
              {seguro ? (
                <p style={{ margin: 0, fontSize: '0.85rem' }}>
                  La página se sirve por https, así que el móvil podrá usar sus sensores de
                  movimiento.
                </p>
              ) : (
                <>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem' }}>
                    Los navegadores <strong>solo entregan los sensores de movimiento en
                    páginas https</strong>. Con la IP de la red local (http) el móvil funciona
                    igualmente, pero con el <strong>volante táctil</strong>: se arrastra con el
                    dedo.
                  </p>
                  <p style={{ margin: 0, fontSize: '0.8rem', opacity: 0.78 }}>
                    Para el volante por movimiento necesitas un túnel https. El más rápido:
                    <br />
                    <code>cloudflared tunnel --url http://localhost:8787</code>
                    <br />
                    y pon la URL que te dé en <code>PUBLIC_BASE_URL</code> del archivo{' '}
                    <code>.env</code>.
                  </p>
                </>
              )}
              {estado.aviso && (
                <p style={{ fontSize: '0.76rem', opacity: 0.6, marginBottom: 0 }}>
                  {estado.aviso}
                </p>
              )}
            </div>

            <div className="panel">
              <h3 className="panel-titulo">Mandos conectados</h3>
              {mandos.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.86rem', opacity: 0.7 }}>
                  Ninguno todavía. Escanea el QR con el móvil.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.9rem' }}>
                  {mandos.map(([slotId, m]) => (
                    <li key={slotId}>
                      <strong style={{ color: 'var(--cian)' }}>{m.nombre}</strong> ·{' '}
                      {slots.find((s) => s.slotId === slotId)?.label ?? slotId} ·{' '}
                      {m.fuente === 'sensor' ? 'movimiento' : 'táctil'}
                    </li>
                  ))}
                </ul>
              )}
              <p style={{ fontSize: '0.76rem', opacity: 0.6, marginBottom: 0 }}>
                El mando sigue conectado al salir de esta pantalla. Puedes empezar una carrera y
                conducir con el móvil.
              </p>
            </div>
          </div>
        </div>

        <div className="barra-acciones">
          <span style={{ fontSize: '0.78rem', color: 'var(--texto-suave)', fontWeight: 700 }}>
            Servidor: {estado.conectado ? 'conectado' : 'sin conexión'}
            {estado.origen ? ` · URL por ${estado.origen}` : ''}
          </span>
          {onEmpezar && (
            <button
              className="boton-grande"
              disabled={mandos.length < minimo}
              onClick={() =>
                onEmpezar(
                  // En el orden de los huecos, no en el de llegada: asi la
                  // pantalla de arriba es siempre la del Jugador 1.
                  slots
                    .map((hueco) => {
                      const m = estado.mandos.get(hueco.slotId);
                      return m
                        ? { slotId: hueco.slotId, nombre: m.nombre, personaje: m.personaje ?? null }
                        : null;
                    })
                    .filter(
                      (x): x is { slotId: string; nombre: string; personaje: string | null } =>
                        x !== null,
                    ),
                )
              }
            >
              {mandos.length < minimo
                ? `Faltan ${minimo - mandos.length} mando${minimo - mandos.length === 1 ? '' : 's'}`
                : `Empezar con ${mandos.length} jugadores`}{' '}
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
