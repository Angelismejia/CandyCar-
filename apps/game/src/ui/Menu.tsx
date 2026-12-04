/**
 * Pantallas secundarias de información y ajustes.
 *
 * El menú principal vive en `MainMenu.tsx`; aquí están las pantallas a las que
 * lleva: fichas de personajes, récords y configuración.
 */

import { useEffect, useRef, useState } from 'react';
import { TRACKS, getCharacter, type TrackId } from '@candy-car/shared';
import type { PerfilConRelacion } from '@candy-car/shared';
import { formatTime, loadProgression, type Settings } from '../util.js';
import { CabeceraPantalla } from './Submenus.js';
import { ErrorAvatar, procesarAvatar } from './avatar.js';
import { retratoDe } from './retratos.js';
import { BotonInstalar } from './BotonInstalar.js';
import { accountClient } from '../firebase/cuentaSocial.js';

function IconoOjo(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconoOjoTachado(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function CampoContrasena({
  etiqueta,
  valor,
  autoComplete,
  placeholder,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  autoComplete: string;
  placeholder?: string;
  onCambio: (valor: string) => void;
}): JSX.Element {
  const [visible, setVisible] = useState(false);
  return (
    <label className="campo-clave">
      {etiqueta}
      <span className="campo-clave-caja">
        <input
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={6}
          maxLength={128}
          value={valor}
          onChange={(event) => onCambio(event.target.value)}
          placeholder={placeholder}
          required
        />
        <button
          type="button"
          className="ojo-clave"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        >
          {visible ? <IconoOjoTachado /> : <IconoOjo />}
        </button>
      </span>
    </label>
  );
}

type PerfilTab = 'resumen' | 'records' | 'seguidores' | 'siguiendo' | 'amigos' | 'cuenta';

export function PerfilScreen({
  settings,
  onChange,
  onBack,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onBack: () => void;
}): JSX.Element {
  const p = loadProgression();
  const personaje = getCharacter(settings.character);
  const colorKart = personaje.kartColors[settings.kartColor % personaje.kartColors.length]!;
  const nombre = settings.playerName || 'Jugador';
  const entradaArchivo = useRef<HTMLInputElement | null>(null);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [tab, setTab] = useState<PerfilTab>('resumen');
  const [vistaCuenta, setVistaCuenta] = useState<'entrar' | 'crear'>('entrar');
  const [cuenta, setCuenta] = useState<import('@candy-car/shared').Sesion | null>(null);
  const [cuentaConectada, setCuentaConectada] = useState(false);
  const [usuarioCuenta, setUsuarioCuenta] = useState('');
  const [nombreCuenta, setNombreCuenta] = useState(settings.playerName || '');
  const [claveCuenta, setClaveCuenta] = useState('');
  const [enviandoCuenta, setEnviandoCuenta] = useState(false);
  const [errorCuenta, setErrorCuenta] = useState('');
  const [claveActual, setClaveActual] = useState('');
  const [claveNueva, setClaveNueva] = useState('');
  const [mensajeClave, setMensajeClave] = useState('');
  const [cambiandoClave, setCambiandoClave] = useState(false);
  const [editarNombre, setEditarNombre] = useState(false);
  const [busquedaSocial, setBusquedaSocial] = useState('');
  const [resultadosSociales, setResultadosSociales] = useState<PerfilConRelacion[]>([]);
  const [mensajeSocial, setMensajeSocial] = useState('');
  const [cargandoSocial, setCargandoSocial] = useState(false);
  const [comunidad, setComunidad] = useState({ amigos: [] as import('@candy-car/shared').ResumenAmigo[], solicitudes: [] as import('@candy-car/shared').SolicitudAmistad[] });
  const retrato = retratoDe(personaje.id);

  useEffect(() => accountClient.subscribe((session, connected) => {
    setCuenta(session);
    setCuentaConectada(connected);
  }), []);

  useEffect(() => accountClient.subscribeSocial(setComunidad), []);

  useEffect(() => {
    const query = busquedaSocial.trim();
    if (!cuenta || !cuentaConectada || query.length < 2 || !['seguidores', 'siguiendo', 'amigos'].includes(tab)) {
      setResultadosSociales([]);
      setCargandoSocial(false);
      return;
    }
    let cancelado = false;
    setCargandoSocial(true);
    const timer = window.setTimeout(() => {
      void accountClient.searchUsers(query).then((resultados) => {
        if (!cancelado) setResultadosSociales(resultados.filter((perfil) => perfil.id !== cuenta.perfil.id));
      }).catch((error: unknown) => {
        if (!cancelado) setMensajeSocial(error instanceof Error ? error.message : 'No se pudo buscar.');
      }).finally(() => {
        if (!cancelado) setCargandoSocial(false);
      });
    }, 250);
    return () => { cancelado = true; window.clearTimeout(timer); };
  }, [busquedaSocial, cuenta, cuentaConectada, tab]);

  const enviarSolicitudAmistad = async (id: string): Promise<void> => {
    setMensajeSocial('');
    try {
      const respuesta = await accountClient.requestFriend(id);
      setMensajeSocial(respuesta.ok ? (respuesta.aceptada ? '¡Ya son amigos!' : 'Solicitud enviada.') : respuesta.error ?? 'No se pudo enviar la solicitud.');
    } catch (error) {
      setMensajeSocial(error instanceof Error ? error.message : 'No se pudo contactar con el servidor.');
    }
  };

  const responderSolicitudAmistad = async (id: string, aceptar: boolean): Promise<void> => {
    setMensajeSocial('');
    try {
      const respuesta = await accountClient.respondFriendRequest(id, aceptar);
      setMensajeSocial(respuesta.ok ? (aceptar ? 'Solicitud aceptada.' : 'Solicitud rechazada.') : respuesta.error ?? 'No se pudo responder.');
    } catch (error) {
      setMensajeSocial(error instanceof Error ? error.message : 'No se pudo contactar con el servidor.');
    }
  };

  const enviarCuenta = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorCuenta('');
    setEnviandoCuenta(true);
    try {
      const respuesta = vistaCuenta === 'entrar'
        ? await accountClient.enter(usuarioCuenta, claveCuenta)
        : await accountClient.register({
            usuario: usuarioCuenta,
            clave: claveCuenta,
            nombre: nombreCuenta || usuarioCuenta,
            personaje: settings.character,
          });
      if (!respuesta.ok) setErrorCuenta(respuesta.error ?? 'No se pudo completar el acceso.');
      else setClaveCuenta('');
    } catch (error) {
      setErrorCuenta(error instanceof Error ? error.message : 'No se pudo contactar con el servidor.');
    } finally {
      setEnviandoCuenta(false);
    }
  };

  const cambiarClave = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setMensajeClave('');
    setCambiandoClave(true);
    try {
      const respuesta = await accountClient.changePassword(claveActual, claveNueva);
      if (!respuesta.ok) setMensajeClave(respuesta.error ?? 'No se pudo cambiar la contraseña.');
      else {
        setClaveActual('');
        setClaveNueva('');
        setMensajeClave('Contraseña cambiada. Usa la nueva la próxima vez que inicies sesión.');
      }
    } catch (error) {
      setMensajeClave(error instanceof Error ? error.message : 'No se pudo contactar con el servidor.');
    } finally {
      setCambiandoClave(false);
    }
  };

  const elegirFoto = async (archivo: File | undefined): Promise<void> => {
    if (!archivo) return;
    setErrorFoto(null);
    setCargando(true);
    try {
      const dataUrl = await procesarAvatar(archivo);
      onChange({ avatar: dataUrl });

      // Y a la cuenta, si hay una abierta: asi la foto acompana al jugador al
      // movil o al ordenador y la ven sus amigos, en vez de quedarse en el
      // navegador en el que la eligio. Sin cuenta se queda aqui, como antes.
      if (cuenta) {
        const guardada = await accountClient.guardarAvatar(dataUrl);
        if (!guardada.ok) {
          setErrorFoto(
            guardada.error ??
              'La foto se ve en este aparato, pero no se pudo guardar en tu cuenta.',
          );
        }
      }
    } catch (e) {
      setErrorFoto(
        e instanceof ErrorAvatar ? e.message : 'No se pudo usar esa imagen. Prueba con otra.',
      );
    } finally {
      setCargando(false);
      // Permite volver a elegir el mismo archivo si hizo falta reintentar.
      if (entradaArchivo.current) entradaArchivo.current.value = '';
    }
  };

  return (
    <div className="pantalla">
      <div className="fondo-animado" />
      <div className="config perfil-config">
        <CabeceraPantalla
          titulo="Tu perfil"
          subtitulo="Tu piloto, tus carreras y tu gente"
          onBack={onBack}
        />

        <section className="panel perfil-hero-social" style={{ ['--color-piloto' as string]: colorKart }}>
          <div className="perfil-avatar-escena">
            <div className="perfil-avatar-social">
              {settings.avatar ? <img src={settings.avatar} alt={`Foto de ${nombre}`} /> : <img src={retrato.webp} alt={`Retrato de ${personaje.name}`} />}
            </div>
          </div>

          <div className="perfil-identidad">
            <span className="perfil-kicker">{cuenta ? `Cuenta · @${cuenta.perfil.usuario}` : 'Perfil local · invitado'}</span>
            {editarNombre ? (
              <label className="perfil-editar-nombre">
                <span className="hud-etiqueta">Nombre visible</span>
                <input
                  autoFocus
                  maxLength={16}
                  value={settings.playerName}
                  onChange={(event) => onChange({ playerName: event.target.value.slice(0, 16) })}
                  onBlur={() => setEditarNombre(false)}
                  onKeyDown={(event) => { if (event.key === 'Enter') setEditarNombre(false); }}
                  aria-label="Editar nombre visible"
                />
              </label>
            ) : (
              <h2>{nombre}</h2>
            )}
            <p>Corres con {personaje.name} · {personaje.specialty}</p>
            <input
              ref={entradaArchivo}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void elegirFoto(event.target.files?.[0])}
            />
            <div className="perfil-hero-acciones">
              <button className="chip" onClick={() => entradaArchivo.current?.click()} disabled={cargando}>
                {cargando ? 'Procesando…' : settings.avatar ? 'Cambiar foto' : 'Añadir foto'}
              </button>
              <button className="boton-texto perfil-editar-boton" onClick={() => setEditarNombre(true)}>
                Editar nombre
              </button>
            </div>
            {errorFoto && <p className="perfil-error-foto" role="alert">{errorFoto}</p>}
          </div>

          <aside className="perfil-cuenta-cta">
            <span className="perfil-estado-local"><i /> Modo invitado</span>
            <strong>Conecta con tu gente</strong>
            <p>Una cuenta permitirá seguir pilotos, aceptar amistades y reunirte con tus amigos.</p>
            <button className="boton-grande perfil-conectar-boton" onClick={() => setTab('cuenta')}>
              Ver acceso a cuenta
            </button>
          </aside>
        </section>

        <div className="perfil-social-cifras" aria-label="Resumen social">
          {([
            ['seguidores', 'Seguidores'],
            ['siguiendo', 'Siguiendo'],
            ['amigos', 'Amigos'],
          ] as const).map(([destino, label]) => (
            <button className="perfil-social-cifra" key={destino} onClick={() => setTab(destino)}>
              <span aria-hidden="true">—</span>
              <small>{label}</small>
            </button>
          ))}
        </div>

        <nav className="perfil-tabs" aria-label="Secciones del perfil">
          {([
            ['resumen', 'Resumen'],
            ['records', 'Récords'],
            ['seguidores', 'Seguidores'],
            ['siguiendo', 'Siguiendo'],
            ['amigos', 'Amigos'],
            ['cuenta', 'Cuenta'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              className={`perfil-tab${tab === id ? ' activa' : ''}`}
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
            >
              {label}
            </button>
          ))}
        </nav>

        {tab === 'resumen' && (
          <>
            <section className="panel">
              <div className="perfil-panel-heading">
                <h3 className="panel-titulo">Tu recorrido</h3>
                <small>Guardado en este navegador</small>
              </div>
              <div className="perfil-resumen-stats">
                <div><strong>{p.racesFinished}</strong><span>Carreras</span></div>
                <div><strong>{p.wins}</strong><span>Victorias</span></div>
                <div><strong>{p.trophies}</strong><span>Trofeos</span></div>
                <div><strong>{p.coins.toLocaleString('es-ES')}</strong><span>Monedas</span></div>
              </div>
            </section>
            <div className="perfil-social-aviso">
              <span className="perfil-aviso-icono" aria-hidden="true">i</span>
              <span><strong>Tu perfil todavía es local.</strong> Tus seguidores, seguidos y amistades aparecerán aquí cuando conectemos las cuentas. No hay datos sociales inventados.</span>
            </div>
          </>
        )}

        {tab === 'records' && (
          <section className="panel">
            <div className="perfil-panel-heading">
              <h3 className="panel-titulo">Récords por mundo</h3>
              <small>Mejores marcas de este dispositivo</small>
            </div>
            <div className="perfil-tabla-scroll">
              <table className="resultados-tabla">
                <thead><tr><th>Mundo</th><th>Mejor vuelta</th><th>Mejor carrera</th><th>Carreras</th><th>Victorias</th></tr></thead>
                <tbody>
                  {TRACKS.map((track) => {
                    const record = p.records[track.id as TrackId];
                    return <tr key={track.id}><td>{track.name}</td><td>{formatTime(record?.bestLapMs ?? null)}</td><td>{formatTime(record?.bestRaceMs ?? null)}</td><td>{record?.races ?? 0}</td><td>{record?.wins ?? 0}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {(tab === 'seguidores' || tab === 'siguiendo' || tab === 'amigos') && (
          <section className="panel perfil-social-panel">
            <div className="perfil-panel-heading">
              <h3 className="panel-titulo">Buscar jugadores y agregar amigos</h3>
              <small>Busca por nombre o por @usuario</small>
            </div>
            {!cuenta ? (
              <div className="perfil-social-aviso">
                <span className="perfil-aviso-icono" aria-hidden="true">i</span>
                <span>Inicia sesión o crea una cuenta para buscar jugadores y enviar solicitudes.</span>
                <button className="chip" onClick={() => setTab('cuenta')}>Ir a Cuenta</button>
              </div>
            ) : (
              <>
                <label className="social-busqueda">
                  <span>Buscar jugadores</span>
                  <input
                    type="search"
                    value={busquedaSocial}
                    onChange={(event) => { setBusquedaSocial(event.target.value); setMensajeSocial(''); }}
                    placeholder="Escribe al menos 2 letras"
                    aria-label="Buscar cuentas por nombre o usuario"
                    minLength={2}
                  />
                </label>
                {!cuentaConectada && <p className="social-ayuda">Conéctate a internet para buscar y administrar amigos.</p>}
                {mensajeSocial && <p className="cuenta-error" role="status">{mensajeSocial}</p>}
                {cargandoSocial && <p className="social-ayuda">Buscando…</p>}
                {busquedaSocial.trim().length >= 2 && !cargandoSocial && cuentaConectada && resultadosSociales.length === 0 && (
                  <p className="social-ayuda">No encontramos cuentas con ese nombre.</p>
                )}
                <div className="social-lista">
                  {resultadosSociales.map((perfil) => (
                    <article className="social-jugador" key={perfil.id}>
                      <div className="social-jugador-datos">
                        {perfil.avatar ? <img src={perfil.avatar} alt="" /> : <span className="social-avatar">{perfil.nombre.slice(0, 1).toUpperCase()}</span>}
                        <span><strong>{perfil.nombre}</strong><small>@{perfil.usuario}</small></span>
                      </div>
                      {perfil.relacion.amistad === 'amigos' ? <span className="social-estado">Amigos</span>
                        : perfil.relacion.amistad === 'pendiente-enviada' ? <span className="social-estado">Solicitud enviada</span>
                          : perfil.relacion.amistad === 'pendiente-recibida' ? (
                            <div className="social-acciones">
                              <button className="chip" onClick={() => void responderSolicitudAmistad(perfil.id, true)}>Aceptar</button>
                              <button className="boton-texto" onClick={() => void responderSolicitudAmistad(perfil.id, false)}>Rechazar</button>
                            </div>
                          ) : <button className="chip" onClick={() => void enviarSolicitudAmistad(perfil.id)}>Agregar amigo</button>}
                    </article>
                  ))}
                </div>

                {tab === 'amigos' && (
                  <>
                    <h3 className="panel-titulo social-subtitulo">Solicitudes recibidas ({comunidad.solicitudes.length})</h3>
                    {comunidad.solicitudes.length === 0 ? <p className="social-ayuda">No tienes solicitudes pendientes.</p> : (
                      <div className="social-lista">
                        {comunidad.solicitudes.map(({ de }) => <article className="social-jugador" key={de.id}>
                          <div className="social-jugador-datos"><span className="social-avatar">{de.nombre.slice(0, 1).toUpperCase()}</span><span><strong>{de.nombre}</strong><small>@{de.usuario}</small></span></div>
                          <div className="social-acciones"><button className="chip" onClick={() => void responderSolicitudAmistad(de.id, true)}>Aceptar</button><button className="boton-texto" onClick={() => void responderSolicitudAmistad(de.id, false)}>Rechazar</button></div>
                        </article>)}
                      </div>
                    )}
                    <h3 className="panel-titulo social-subtitulo">Mis amigos ({comunidad.amigos.length})</h3>
                    {comunidad.amigos.length === 0 ? <p className="social-ayuda">Todavía no tienes amigos. Búscalos arriba.</p> : (
                      <div className="social-lista">
                        {comunidad.amigos.map((amigo) => <article className="social-jugador" key={amigo.id}>
                          <div className="social-jugador-datos">{amigo.avatar ? <img src={amigo.avatar} alt="" /> : <span className="social-avatar">{amigo.nombre.slice(0, 1).toUpperCase()}</span>}<span><strong>{amigo.nombre}</strong><small>@{amigo.usuario} · {amigo.presencia === 'desconectado' ? 'Desconectado' : amigo.presencia === 'en-carrera' ? 'En carrera' : 'En línea'}</small></span></div>
                        </article>)}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'cuenta' && (
          <section className="cuenta-shell" style={{ ['--color-piloto' as string]: colorKart }}>
            <div className="cuenta-showcase">
              <span className="cuenta-marca"><b>✦</b> CANDY CAR <small>RACE CLUB</small></span>
              <div className="cuenta-showcase-art">
                <span className="cuenta-orbita orbita-uno" /><span className="cuenta-orbita orbita-dos" />
                <picture><source srcSet={retrato.webp} type="image/webp" /><img src={retrato.png} alt={`${personaje.name}, tu piloto`} /></picture>
                <span className="cuenta-piloto-chip"><i /> TU PILOTO · {personaje.name.toUpperCase()}</span>
              </div>
              <div className="cuenta-showcase-copy">
                <span>LA PISTA SE DISFRUTA MÁS EN EQUIPO</span>
                <h2>Tu gente.<br />Tu próxima carrera.</h2>
                <p>Guarda tu perfil y vuelve a encontrar a tus amigos en cada mundo de Candy Car.</p>
              </div>
              <div className="cuenta-beneficios"><span>♡ <small>Amigos</small></span><span>✦ <small>Tu perfil</small></span><span>↗ <small>Carreras</small></span></div>
            </div>

            <div className="cuenta-access">
              {cuenta ? (
                <div className="cuenta-sesion-activa">
                  <span className="cuenta-check">✓</span>
                  <span className="hud-etiqueta">SESIÓN ACTIVA</span>
                  <h2>¡Qué bueno verte, {cuenta.perfil.nombre}!</h2>
                  <p>{cuentaConectada ? 'Tu cuenta está conectada. Tu piloto y tu comunidad te esperan en la pista.' : 'Tu sesión sigue guardada; vuelve a conectarte para acceder a tu comunidad.'}</p>
                  <div className={`cuenta-perfil-resumen${cuentaConectada ? '' : ' desconectada'}`}><img src={retrato.webp} alt="" /><span><strong>{cuenta.perfil.nombre}</strong><small>@{cuenta.perfil.usuario}</small></span><i>{cuentaConectada ? 'EN LÍNEA' : 'SIN CONEXIÓN'}</i></div>
                  <h3 className="panel-titulo">Cambiar contraseña</h3>
                  <form className="perfil-form-preview" onSubmit={(event) => void cambiarClave(event)}>
                    <CampoContrasena etiqueta="Contraseña actual" autoComplete="current-password" valor={claveActual} onCambio={setClaveActual} />
                    <CampoContrasena etiqueta="Nueva contraseña" autoComplete="new-password" valor={claveNueva} onCambio={setClaveNueva} placeholder="Mínimo 6 caracteres" />
                    {mensajeClave && <p className="cuenta-error" role="status">{mensajeClave}</p>}
                    <button className="cuenta-submit" type="submit" disabled={cambiandoClave || !cuentaConectada}>{cambiandoClave ? 'Guardando…' : 'Guardar contraseña'}<span>→</span></button>
                  </form>
                  <button className="cuenta-logout" onClick={() => void accountClient.logout()}>Cerrar sesión</button>
                </div>
              ) : (
                <>
                  <div className="cuenta-access-heading">
                    <span className="cuenta-access-kicker"><i /> ACCESO DE PILOTO</span>
                    <h2>{vistaCuenta === 'entrar' ? 'Qué bueno verte.' : 'Únete a la carrera.'}</h2>
                    <p>{vistaCuenta === 'entrar' ? 'Entra a tu cuenta y vuelve a la pista.' : 'Crea tu perfil y encuentra a tu gente.'}</p>
                  </div>
                  <div className="perfil-form-tabs" role="tablist" aria-label="Tipo de acceso">
                    <button className={vistaCuenta === 'entrar' ? 'activa' : ''} onClick={() => { setVistaCuenta('entrar'); setErrorCuenta(''); }} role="tab" aria-selected={vistaCuenta === 'entrar'}>Iniciar sesión</button>
                    <button className={vistaCuenta === 'crear' ? 'activa' : ''} onClick={() => { setVistaCuenta('crear'); setErrorCuenta(''); }} role="tab" aria-selected={vistaCuenta === 'crear'}>Crear cuenta</button>
                  </div>
                  <form className="perfil-form-preview" onSubmit={(event) => void enviarCuenta(event)}>
                    {vistaCuenta === 'crear' && <label>Nombre de piloto<input autoComplete="nickname" maxLength={20} value={nombreCuenta} onChange={(event) => setNombreCuenta(event.target.value)} placeholder="¿Cómo te llamarán?" required /></label>}
                    <label>Nombre de usuario<input autoComplete="username" minLength={3} maxLength={16} value={usuarioCuenta} onChange={(event) => setUsuarioCuenta(event.target.value)} placeholder="Tu usuario" required /></label>
                    <CampoContrasena etiqueta="Contraseña" autoComplete={vistaCuenta === 'crear' ? 'new-password' : 'current-password'} valor={claveCuenta} onCambio={setClaveCuenta} placeholder="Mínimo 6 caracteres" />
                    {errorCuenta && <p className="cuenta-error" role="alert">{errorCuenta}</p>}
                    <button className="cuenta-submit" type="submit" disabled={enviandoCuenta}>{enviandoCuenta ? 'Conectando…' : vistaCuenta === 'crear' ? 'Crear mi cuenta' : 'Entrar a Candy Car'}<span>→</span></button>
                  </form>
                  <div className="cuenta-seguridad"><span>♧</span><p>Tu contraseña se guarda protegida. Puedes seguir jugando como invitado.</p></div>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function SettingsScreen({
  settings,
  onChange,
  onBack,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onBack: () => void;
}): JSX.Element {
  const pantallaCompleta = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  return (
    <div className="pantalla">
      <div className="fondo-animado" />
      <div className="config">
        <CabeceraPantalla titulo="Configuración" onBack={onBack} />

        <div className="panel">
          <h3 className="panel-titulo">Jugador</h3>
          <input
            value={settings.playerName}
            onChange={(e) => onChange({ playerName: e.target.value.slice(0, 16) })}
            style={{ width: 'min(320px, 100%)' }}
            aria-label="Nombre del jugador"
          />
        </div>

        <div className="panel">
          <h3 className="panel-titulo">Pantalla</h3>
          <div className="hud-etiqueta">Calidad gráfica</div>
          <div className="opciones" style={{ marginTop: '0.3rem' }}>
            {(['bajo', 'medio', 'alto'] as const).map((q) => (
              <button
                key={q}
                className={`chip${settings.quality === q ? ' activo' : ''}`}
                onClick={() => onChange({ quality: q })}
              >
                {q}
              </button>
            ))}
          </div>

          <label
            style={{
              display: 'flex',
              gap: '0.5rem',
              alignItems: 'center',
              marginTop: '0.9rem',
              fontSize: '0.9rem',
              fontWeight: 700,
            }}
          >
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => onChange({ reducedMotion: e.target.checked })}
            />
            Reducir efectos de movimiento
          </label>

          <button className="chip" style={{ marginTop: '0.8rem' }} onClick={pantallaCompleta}>
            Pantalla completa
          </button>

          <p
            style={{
              fontSize: '0.76rem',
              color: 'var(--texto-suave)',
              fontWeight: 700,
              marginBottom: 0,
            }}
          >
            Bajo reduce la resolución y desactiva sombras; medio usa resolución equilibrada;
            alto activa antialiasing, más resolución y sombras. Se aplica al iniciar la carrera.
          </p>
        </div>

        <div className="panel">
          <h3 className="panel-titulo">Instalar en el móvil</h3>
          <p
            style={{
              fontSize: '0.82rem',
              color: 'var(--texto-suave)',
              marginTop: 0,
              fontWeight: 700,
            }}
          >
            Añade Candy Car a tu pantalla de inicio para abrirlo como una app, sin la barra del
            navegador. En iPhone o iPad se hace desde Compartir → Añadir a inicio.
          </p>
          <BotonInstalar variante="panel" />
        </div>

        <div className="panel">
          <h3 className="panel-titulo">Sonido</h3>
          <p
            style={{
              fontSize: '0.82rem',
              color: 'var(--texto-suave)',
              marginTop: 0,
              fontWeight: 700,
            }}
          >
            La canción de Candy Candy suena en segundo plano durante el juego y no se muestra ningún reproductor. En el móvil, toca la pantalla una vez para activar el audio (el navegador lo exige).
          </p>
          <label className="ajuste-youtube">
            <input
              type="checkbox"
              checked={settings.youtubeMusic}
              onChange={(e) => onChange({ youtubeMusic: e.target.checked })}
            />
            Reproducir «Candy Candy» en bucle durante el juego
          </label>
          {(
            [
              ['musicVolume', 'Música'],
              ['sfxVolume', 'Efectos'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} style={{ marginBottom: '0.6rem' }}>
              <div className="hud-etiqueta">
                {label} · {Math.round(settings[key] * 100)}%
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings[key]}
                onChange={(e) => onChange({ [key]: Number(e.target.value) } as Partial<Settings>)}
                style={{ width: 'min(320px, 100%)' }}
              />
            </div>
          ))}
        </div>

        <div className="panel">
          <h3 className="panel-titulo">Controles</h3>
          <div className="ayuda-controles">
            <div>
              <span>Acelerar</span>
              <span>
                <kbd>W</kbd> <kbd>↑</kbd>
              </span>
            </div>
            <div>
              <span>Frenar / atrás</span>
              <span>
                <kbd>S</kbd> <kbd>↓</kbd>
              </span>
            </div>
            <div>
              <span>Girar</span>
              <span>
                <kbd>A</kbd> <kbd>D</kbd>
              </span>
            </div>
            <div>
              <span>Derrapar</span>
              <span>
                <kbd>Espacio</kbd>
              </span>
            </div>
            <div>
              <span>Nitro</span>
              <span>
                <kbd>Shift</kbd>
              </span>
            </div>
            <div>
              <span>Rescate</span>
              <span>
                <kbd>R</kbd>
              </span>
            </div>
            <div>
              <span>Cámara</span>
              <span>
                <kbd>C</kbd>
              </span>
            </div>
            <div>
              <span>Pausa</span>
              <span>
                <kbd>Esc</kbd>
              </span>
            </div>
          </div>
          <p
            style={{
              fontSize: '0.76rem',
              color: 'var(--texto-suave)',
              fontWeight: 700,
              marginBottom: 0,
            }}
          >
            También funcionan los mandos compatibles con la API Gamepad. Para usar el móvil como
            volante, entra en Multijugador → Conectar teléfono.
          </p>
        </div>
      </div>
    </div>
  );
}
