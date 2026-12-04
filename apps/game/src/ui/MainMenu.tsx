/**
 * Lobby principal de CANDY CAR.
 *
 * El contenido son tres bloques independientes —marca, piloto y acciones—
 * colocados con CSS Grid. Esa separación es lo que permite dos composiciones
 * de verdad distintas sin duplicar nada de maquetado:
 *
 *   · En pantalla ancha: marca y acciones apiladas a la izquierda, y el piloto
 *     ocupando la mitad derecha de arriba abajo.
 *   · En móvil vertical: marca arriba, piloto en medio a tamaño completo y
 *     acciones debajo. El piloto NUNCA queda detrás de los botones.
 *
 * La ilustración cambia según el personaje seleccionado, así que el menú
 * siempre enseña con quién vas a correr.
 *
 * Regla que se respeta sin excepciones: **ningún botón miente**. Lo
 * implementado se pulsa y funciona; lo que no, aparece atenuado con el hito en
 * el que llega. Igual con los datos del jugador: solo se muestran los trofeos,
 * que son victorias de verdad. No hay gemas ni nivel de experiencia inventados,
 * y tampoco monedas, que se guardan pero todavía no sirven para nada.
 */

import { useEffect, useMemo, useState } from 'react';
import { getCharacter } from '@candy-car/shared';
import {
  IconoBandera,
  IconoCasco,
  IconoCopa,
  IconoEngranaje,
  IconoMando,
  IconoTrofeo,
} from './icons.js';
import { Escenario } from './Escenario.js';
import { retratoDe } from './retratos.js';
import { BotonInstalar } from './BotonInstalar.js';
import { accountClient } from '../firebase/cuentaSocial.js';
import { loadProgression, type Settings } from '../util.js';

export type MenuAction =
  | 'jugar'
  | 'modos'
  | 'personajes'
  | 'campeonato'
  | 'multijugador'
  | 'perfil'
  | 'ajustes';

interface MainMenuProps {
  settings: Settings;
  onAction: (a: MenuAction) => void;
}

export function MainMenu({ settings, onAction }: MainMenuProps): JSX.Element {
  /*
    Avisos pendientes: solicitudes de amistad sin contestar y amigos con
    mensajes sin leer.

    Las dos cosas ya llegaban en tiempo real, pero solo las escuchaba la
    pantalla de perfil: si no entrabas a mirar, no te enterabas de que te
    habian escrito. Con el chat recien hecho, eso dejaba la funcion casi sin
    usar. Aqui solo se cuenta; el detalle sigue estando dentro.
  */
  const [avisos, setAvisos] = useState(0);
  useEffect(
    () =>
      accountClient.subscribeSocial((comunidad) =>
        setAvisos(
          comunidad.solicitudes.length +
            comunidad.amigos.reduce((suma, amigo) => suma + amigo.sinLeer, 0),
        ),
      ),
    [],
  );

  const progresion = useMemo(() => loadProgression(), []);
  const personaje = getCharacter(settings.character);
  const colorKart = personaje.kartColors[settings.kartColor % personaje.kartColors.length]!;
  const nombre = settings.playerName || 'Jugador';
  const quieto = settings.reducedMotion;
  const retrato = retratoDe(personaje.id);

  return (
    <div className={`lobby${quieto ? ' quieto' : ''}`}>
      <Escenario sinMovimiento={quieto} />

      {/* ====== Ajustes, arriba a la izquierda ====== */}
      <button
        className="chip-boton esquina-izq"
        onClick={() => onAction('ajustes')}
        title="Configuración"
        aria-label="Configuración"
      >
        <IconoEngranaje />
      </button>

      {/* ====== Trofeos y perfil, arriba a la derecha ====== */}
      <div className="hud-esquina-der">
        {/*
          Aqui habia tambien un contador de monedas. Se quito: las monedas se
          recogen en carrera y se guardan, pero no hacen nada ni se pueden
          gastar en nada, porque el garaje y la tienda son del hito 4 y no
          existen. Un contador de algo que no sirve ocupa sitio y promete una
          recompensa que no llega. Vuelve el dia que haya donde gastarlas.
        */}
        <span className="chip-dato" title="Trofeos (victorias)">
          <IconoCopa />
          <b>{progresion.trophies}</b>
        </span>
        <button
          className="chip-perfil"
          onClick={() => onAction('perfil')}
          title={
            avisos > 0
              ? `Tu perfil · ${avisos} aviso${avisos === 1 ? '' : 's'} sin ver`
              : 'Tu perfil: estadísticas, seguidores y amigos'
          }
        >
          {avisos > 0 && (
            <span className="chip-avisos" aria-label={`${avisos} avisos sin ver`}>
              {avisos > 9 ? '9+' : avisos}
            </span>
          )}
          <span className="avatar" style={{ borderColor: colorKart }}>
            {settings.avatar ? (
              <img src={settings.avatar} alt="" />
            ) : (
              // Sin foto propia, la cara del piloto elegido. El recorte alto
              // deja fuera el kart y centra el encuadre en el personaje.
              <img className="avatar-piloto" src={retrato.webp} alt="" />
            )}
          </span>
          <span className="chip-perfil-datos">
            <b>{nombre}</b>
            <small>
              {progresion.racesFinished === 0
                ? 'Sin carreras aún'
                : `${progresion.wins} ${progresion.wins === 1 ? 'victoria' : 'victorias'} · ${progresion.racesFinished} ${progresion.racesFinished === 1 ? 'carrera' : 'carreras'}`}
            </small>
          </span>
        </button>
      </div>

      {/* ====== Contenido ====== */}
      <div className="lobby-contenido">
        {/* --- Marca --- */}
        <div className="bloque-marca">
          <picture className="marca">
            <source srcSet="/img/logo-candy-car.webp" type="image/webp" />
            <img src="/img/logo-candy-car.png" alt="Candy Car" decoding="async" />
          </picture>
        </div>

        {/* --- El piloto elegido, apoyado sobre la pista --- */}
        <div className="bloque-piloto">
          <div className="piloto-escena">
            {/* Sombra de contacto: sin ella el kart parece recortado y pegado */}
            <span className="piloto-sombra" />
            <picture className="piloto-hero" key={personaje.id}>
              <source srcSet={retrato.webp} type="image/webp" />
              <img src={retrato.png} alt={`${personaje.name} con su kart`} decoding="async" />
            </picture>
          </div>

          <button
            className="placa-piloto"
            onClick={() => onAction('personajes')}
            title="Cambiar de piloto"
          >
            <b style={{ color: colorKart }}>{personaje.name}</b>
            <small>{personaje.specialty}</small>
          </button>
        </div>

        {/* --- Acciones --- */}
        <div className="bloque-acciones">
          <button className="boton-jugar" onClick={() => onAction('jugar')}>
            <svg className="jugar-glaseado" viewBox="0 0 320 34" preserveAspectRatio="none">
              <path
                d="M0 0h320v12c-14 0-18 14-32 14s-16-10-30-10-14 18-28 18-16-20-30-20-14 12-26 12-18-14-32-14-16 20-30 20-16-18-30-18-14 12-26 12-20-14-30-14V0z"
                fill="#ffd9e4"
              />
            </svg>
            <span className="jugar-brillo" />
            <span className="jugar-icono">
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path
                  d="M16 10.5c0-2.2 2.4-3.6 4.3-2.4l20 12.6c1.8 1.1 1.8 3.7 0 4.8l-20 12.6c-1.9 1.2-4.3-.2-4.3-2.4z"
                  fill="#fffaf3"
                />
              </svg>
            </span>
            <span className="jugar-texto">Jugar</span>
          </button>

          <nav className="fila-nav">
            <BotonCaramelo etiqueta="Campeonato" icono={<IconoTrofeo />} onClick={() => onAction('campeonato')} />
            <BotonCaramelo
              etiqueta="Multijugador"
              icono={<IconoMando />}
              onClick={() => onAction('multijugador')}
            />
            <BotonCaramelo
              etiqueta="Modos"
              icono={<IconoBandera />}
              onClick={() => onAction('modos')}
            />
            <BotonCaramelo
              etiqueta="Personajes"
              icono={<IconoCasco />}
              onClick={() => onAction('personajes')}
            />
          </nav>

          <BotonInstalar variante="menu" />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function BotonCaramelo({
  etiqueta,
  icono,
  onClick,
  pronto,
}: {
  etiqueta: string;
  icono: JSX.Element;
  onClick?: () => void;
  pronto?: string;
}): JSX.Element {
  return (
    <button
      className="boton-caramelo"
      onClick={onClick}
      disabled={!onClick}
      title={pronto ? `Disponible en el ${pronto}` : etiqueta}
    >
      {pronto && <span className="insignia-pronto">{pronto}</span>}
      <span className="caramelo-brillo" />
      {icono}
      <span className="caramelo-texto">{etiqueta}</span>
    </button>
  );
}
