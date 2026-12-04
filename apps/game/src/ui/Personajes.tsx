/** Selector de piloto de una ficha visible, navegable por scroll o swipe. */

import { useState } from 'react';
import { CHARACTERS, type CharacterId } from '@candy-car/shared';
import { CabeceraPantalla } from './Submenus.js';
import { retratoDe } from './retratos.js';
import type { Settings } from '../util.js';

const ESTADISTICAS: { clave: keyof (typeof CHARACTERS)[0]['stats']; etiqueta: string }[] = [
  { clave: 'speed', etiqueta: 'Velocidad' },
  { clave: 'acceleration', etiqueta: 'Aceleración' },
  { clave: 'handling', etiqueta: 'Manejo' },
  { clave: 'drift', etiqueta: 'Derrape' },
  { clave: 'defense', etiqueta: 'Defensa' },
];

export interface PersonajesProps {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onBack: () => void;
  onConfirmar?: () => void;
}

export function Personajes({
  settings,
  onChange,
  onBack,
  onConfirmar,
}: PersonajesProps): JSX.Element {
  const selectedIndex = Math.max(0, CHARACTERS.findIndex((c) => c.id === settings.character));
  const [indice, setIndice] = useState(selectedIndex);
  const personaje = CHARACTERS[indice] ?? CHARACTERS[0]!;
  const seleccionado = personaje.id === settings.character;
  const colorKart = personaje.kartColors[
    seleccionado ? settings.kartColor % personaje.kartColors.length : 0
  ]!;
  const retrato = retratoDe(personaje.id);

  const mover = (delta: number): void => {
    setIndice((actual) => Math.max(0, Math.min(CHARACTERS.length - 1, actual + delta)));
  };

  const elegirPersonaje = (): void => {
    onChange({ character: personaje.id as CharacterId, kartColor: 0 });
  };

  return (
    <div className="pantalla pantalla-personajes">
      <div className="fondo-animado" />
      <div className="config config-personajes">
        <CabeceraPantalla
          titulo="Elige tu piloto"
          subtitulo={onConfirmar ? 'Paso 1 de 3 · Usa las flechas para ver cada personaje' : 'Usa las flechas para conocer a los seis pilotos'}
          onBack={onBack}
        />
        {onConfirmar && (
          <nav className="setup-pasos" aria-label="Pasos para configurar la carrera">
            <div className="setup-paso actual" aria-current="step"><span>01</span>Piloto</div>
            <div className="setup-paso"><span>02</span>Mundo</div>
            <div className="setup-paso"><span>03</span>Reglas</div>
          </nav>
        )}

        <div
          className="personajes-visor"
          aria-label={`Piloto ${indice + 1} de ${CHARACTERS.length}`}
        >
          <button
            className="personaje-carrusel-flecha izquierda"
            onClick={() => mover(-1)}
            disabled={indice === 0}
            aria-label="Ver personaje anterior"
          >
            ‹
          </button>
          <section
            className={`ficha-piloto${seleccionado ? ' ficha-piloto-activa' : ''}`}
            key={personaje.id}
            style={{ ['--color-piloto' as string]: colorKart }}
            aria-label={`${personaje.name}, piloto ${indice + 1} de ${CHARACTERS.length}`}
          >
            <div className="ficha-ilustracion">
              <span className="ficha-halo" />
              <picture>
                <source srcSet={retrato.webp} type="image/webp" />
                <img src={retrato.png} alt={`${personaje.name} y su kart`} decoding="async" />
              </picture>
              <span className="ficha-contador">
                {String(indice + 1).padStart(2, '0')} / {String(CHARACTERS.length).padStart(2, '0')}
              </span>
            </div>

            <div className="ficha-datos">
              <div className="ficha-titulo-fila">
                <div>
                  <h2 className="ficha-nombre">{personaje.name}</h2>
                  <p className="ficha-lema">{personaje.tagline}.</p>
                </div>
              </div>
              <p className="ficha-personalidad">{personaje.personality}.</p>

              <div className="ficha-habilidad">
                <span className="hud-etiqueta">Habilidad especial</span>
                <strong>{personaje.ability.name}</strong>
                <p>{personaje.ability.description}</p>
                <small>Dura {personaje.ability.duration}s · recarga de {personaje.ability.cooldown}s</small>
              </div>

              <div className="ficha-stats">
                {ESTADISTICAS.map(({ clave, etiqueta }) => (
                  <div className="stat" key={clave}>
                    <span>{etiqueta}</span>
                    <span className="stat-barra"><span className="stat-relleno" style={{ width: `${(personaje.stats[clave] / 10) * 100}%` }} /></span>
                    <span style={{ textAlign: 'right' }}>{personaje.stats[clave]}</span>
                  </div>
                ))}
              </div>

              <div className="ficha-colores">
                <span className="hud-etiqueta">Color del kart</span>
                {/*
                  El boton de elegir va aqui, al lado de los colores, y no al
                  final de la ficha.

                  Donde estaba antes quedaba el ultimo de una tarjeta larga:
                  en un movil en horizontal caia a 130 px por debajo del borde
                  de la pantalla y habia que desplazarse para encontrarlo, asi
                  que se podia recorrer los seis pilotos sin ver nunca como se
                  elige uno. Al lado de los colores entra en el mismo sitio en
                  el que ya se esta tocando para personalizar el kart.
                */}
                <div className="ficha-colores-fila">
                  <div className="opciones">
                    {personaje.kartColors.map((color, i) => (
                      <button
                        key={color}
                        className={`chip chip-color${seleccionado && i === settings.kartColor ? ' activo' : ''}`}
                        style={{ background: color }}
                        onClick={() => onChange({ character: personaje.id as CharacterId, kartColor: i })}
                        aria-label={`Elegir color ${i + 1} para ${personaje.name}`}
                        aria-pressed={seleccionado && i === settings.kartColor}
                      />
                    ))}
                  </div>

                  <button
                    className={`boton-elegir-piloto${seleccionado ? ' elegido' : ''}`}
                    onClick={() => {
                      if (seleccionado) return;
                      elegirPersonaje();
                    }}
                    aria-pressed={seleccionado}
                  >
                    {seleccionado ? 'Elegido' : 'Elegir'}
                  </button>
                </div>
              </div>
            </div>
          </section>
          <button
            className="personaje-carrusel-flecha derecha"
            onClick={() => mover(1)}
            disabled={indice === CHARACTERS.length - 1}
            aria-label="Ver siguiente personaje"
          >
            ›
          </button>
        </div>

        <div className="barra-acciones selector-acciones">
          <span className="personaje-conteo">{indice + 1} <small>de {CHARACTERS.length}</small></span>
          {onConfirmar ? (
            <button className="boton-grande" onClick={onConfirmar}>
              Elegir mundo <span aria-hidden="true">→</span>
            </button>
          ) : (
            <span className="selector-ayuda">Pulsa › para ver al siguiente</span>
          )}
        </div>
      </div>
    </div>
  );
}
