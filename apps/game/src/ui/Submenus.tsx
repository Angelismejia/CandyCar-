/**
 * Submenús de «Jugar» y «Multijugador».
 *
 * El menú principal solo tiene cuatro botones grandes a propósito: la pantalla
 * de inicio de un juego debe decidirse de un vistazo. Todo lo demás se agrupa
 * aquí, en pantallas pequeñas y específicas.
 */

import type { ReactNode } from 'react';
import {
  IconoBandera,
  IconoCarretera,
  IconoCronometro,
  IconoEntrenamiento,
  IconoMando,
  IconoRegalo,
  IconoTelefono,
  IconoTrofeo,
  IconoVolver,
} from './icons.js';

/** Cabecera común de todas las pantallas secundarias. */
export function CabeceraPantalla({
  titulo,
  subtitulo,
  onBack,
}: {
  titulo: string;
  subtitulo?: string;
  onBack: () => void;
}): JSX.Element {
  return (
    <div className="cabecera-pantalla">
      <button className="boton-volver" onClick={onBack} aria-label="Volver">
        <IconoVolver />
      </button>
      <h1 className="titulo-pantalla">
        {titulo}
        {subtitulo && <small>{subtitulo}</small>}
      </h1>
    </div>
  );
}

interface Modo {
  id: string;
  titulo: string;
  desc: string;
  icono: JSX.Element;
  onClick?: () => void;
  pronto?: string;
}

function ListaModos({ modos }: { modos: Modo[] }): JSX.Element {
  return (
    <div className="lista-modos">
      {modos.map((m) => (
        <button
          key={m.id}
          className="tarjeta-modo"
          onClick={m.onClick}
          disabled={!m.onClick}
          title={m.pronto ? `Disponible en el ${m.pronto}` : m.titulo}
        >
          {m.pronto && <span className="insignia-pronto">{m.pronto}</span>}
          {m.icono}
          <span>
            <b>{m.titulo}</b>
            <small>{m.desc}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function Envoltorio({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="pantalla">
      <div className="fondo-animado" />
      <div className="config">{children}</div>
    </div>
  );
}

export function SubmenuJugar({
  onBack,
  onCarreraRapida,
  onConduccionLibre,
  onContrarreloj,
  onEntrenamiento,
  onCampeonato,
}: {
  onBack: () => void;
  onCarreraRapida: () => void;
  onConduccionLibre: () => void;
  onContrarreloj: () => void;
  onEntrenamiento: () => void;
  onCampeonato: () => void;
}): JSX.Element {
  return (
    <Envoltorio>
      <CabeceraPantalla
        titulo="Jugar"
        subtitulo="Elige cómo quieres correr hoy"
        onBack={onBack}
      />
      <div className="panel">
        <ListaModos
          modos={[
            {
              id: 'rapida',
              titulo: 'Carrera rápida',
              desc: 'Contra la IA en cualquiera de los 6 mundos',
              icono: <IconoBandera />,
              onClick: onCarreraRapida,
            },
            {
              id: 'libre',
              titulo: 'Conducción libre',
              desc: 'Sin rivales ni reloj: solo practicar',
              icono: <IconoCarretera />,
              onClick: onConduccionLibre,
            },
            {
              id: 'contrarreloj',
              titulo: 'Contrarreloj',
              desc: 'Solo contra el cronómetro, con fantasma',
              icono: <IconoCronometro />,
              onClick: onContrarreloj,
            },
            {
              id: 'entrenamiento',
              titulo: 'Entrenamiento',
              desc: 'Aprende a derrapar y a usar el nitro',
              icono: <IconoEntrenamiento />,
              onClick: onEntrenamiento,
            },
            {
              id: 'campeonato',
              titulo: 'Campeonato',
              desc: 'Los 6 mundos seguidos, con puntos y trofeo',
              icono: <IconoTrofeo />,
              onClick: onCampeonato,
            },
          ]}
        />
      </div>
    </Envoltorio>
  );
}

export function SubmenuMultijugador({
  onBack,
  onConectarTelefono,
  onOnline,
  onFiesta,
}: {
  onBack: () => void;
  onConectarTelefono: () => void;
  onOnline: () => void;
  onFiesta: () => void;
}): JSX.Element {
  return (
    <Envoltorio>
      <CabeceraPantalla
        titulo="Multijugador"
        subtitulo="Juega con tu móvil o con más gente"
        onBack={onBack}
      />
      <div className="panel">
        <ListaModos
          modos={[
            {
              id: 'telefono',
              titulo: 'Conectar teléfono',
              desc: 'Usa el móvil como volante escaneando un QR',
              icono: <IconoTelefono />,
              onClick: onConectarTelefono,
            },
            {
              id: 'online',
              titulo: 'Multijugador online',
              desc: 'Salas públicas y privadas, hasta 8 corredores',
              icono: <IconoMando />,
              onClick: onOnline,
            },
            {
              id: 'fiesta',
              titulo: 'Modo fiesta',
              desc: 'Hasta 4 móviles en esta misma pantalla, a pantalla partida',
              icono: <IconoRegalo />,
              onClick: onFiesta,
            },
          ]}
        />
      </div>

      <div className="panel">
        <h3 className="panel-titulo">Cómo funciona el volante del móvil</h3>
        <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.6 }}>
          El teléfono y el PC se hablan por <strong>WiFi</strong>, no por Bluetooth: los
          navegadores de iPhone no tienen Web Bluetooth, así que por ahí un iPhone nunca podría
          conectarse. Con el QR funcionan iPhone y Android por igual, y no hay que instalar
          ninguna aplicación.
        </p>
      </div>
    </Envoltorio>
  );
}
