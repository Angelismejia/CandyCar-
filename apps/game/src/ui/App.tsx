/**
 * Raíz de la aplicación: decide qué pantalla se ve.
 *
 * Es una máquina de estados deliberadamente simple. El estado de la carrera NO
 * vive aquí (vive en el motor); aquí solo está «en qué pantalla estoy» y los
 * ajustes del jugador.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { TRACKS, championshipPointsFor, type CharacterId, type RaceResultRow, type TrackId } from '@candy-car/shared';
import { MainMenu, type MenuAction } from './MainMenu.js';
import { PerfilScreen, SettingsScreen } from './Menu.js';
import { Personajes } from './Personajes.js';
import { SubmenuJugar, SubmenuMultijugador } from './Submenus.js';
import { SetupScreen } from './SetupScreen.js';
import { RaceScreen } from './RaceScreenCargada.js';
import type { JugadorLocal } from '../engine/RaceEngine.js';
import { ConnectPhone } from './ConnectPhone.js';
import { Online } from './Online.js';
import { Introduccion } from './Introduccion.js';
import { salaCliente } from '../net/salaCliente.js';
import { CarreraOnline } from '../net/carreraOnline.js';
import { loadSettings, saveSettings, type Settings } from '../util.js';
import { loadLapGhost, loadProgression, saveProgression } from '../util.js';
import { activarMusica, ajustarVolumenMusica } from '../audio/musicaFondo.js';
import { accountClient } from '../firebase/cuentaSocial.js';

interface CampeonatoState {
  round: number;
  tracks: TrackId[];
  points: Record<string, number>;
}

type Screen =
  | 'menu'
  | 'modos'
  | 'multijugador'
  | 'config-carrera'
  | 'config-libre'
  | 'config-contrarreloj'
  | 'config-entrenamiento'
  | 'config-campeonato'
  | 'carrera'
  | 'libre'
  | 'contrarreloj'
  | 'entrenamiento'
  | 'campeonato'
  | 'personajes'
  | 'perfil'
  | 'ajustes'
  | 'telefono'
  | 'online'
  | 'carrera-online'
  | 'fiesta'
  | 'carrera-fiesta';

/**
 * A donde lleva el boton de atras del telefono desde cada pantalla.
 *
 * Es el mismo destino que el boton de volver de cada pantalla, copiado a
 * mano porque el de volver vive dentro de cada componente y aqui hace falta
 * saberlo desde fuera.
 *
 * Las pantallas de carrera no estan en la lista a proposito: en mitad de una
 * carrera, un gesto de atras no puede tirar por la borda la partida. Alli el
 * boton no hace nada y se sale con el boton de pausa.
 */
const PANTALLA_ANTERIOR: Partial<Record<Screen, Screen>> = {
  modos: 'menu',
  multijugador: 'menu',
  personajes: 'menu',
  perfil: 'menu',
  ajustes: 'menu',
  'config-carrera': 'menu',
  'config-libre': 'menu',
  'config-contrarreloj': 'modos',
  'config-entrenamiento': 'modos',
  'config-campeonato': 'modos',
  telefono: 'multijugador',
  online: 'multijugador',
  'carrera-online': 'online',
  fiesta: 'multijugador',
  // `carrera-fiesta` no esta: en mitad de una carrera, atras no la tira.
};

export function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('menu');
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  /** Cambiar esta clave fuerza a React a montar una carrera nueva de cero. */
  const [raceKey, setRaceKey] = useState(0);
  /** Carrera online en curso, creada cuando el servidor da la salida. */
  const [online, setOnline] = useState<CarreraOnline | null>(null);
  const [campeonato, setCampeonato] = useState<CampeonatoState | null>(null);
  /** Modo fiesta: quien se ha sentado a jugar en esta pantalla. */
  const [fiesta, setFiesta] = useState<JugadorLocal[] | null>(null);
  const [mostrarIntroduccion, setMostrarIntroduccion] = useState(() => {
    try { return localStorage.getItem('candycar.introduccion.v1') !== 'vista'; }
    catch { return true; }
  });

  const cerrarIntroduccion = useCallback(() => {
    setMostrarIntroduccion(false);
    try { localStorage.setItem('candycar.introduccion.v1', 'vista'); } catch { /* El juego sigue disponible sin almacenamiento. */ }
  }, []);

  // El servidor es quien decide cuándo empieza: en cuanto lo dice, montamos
  // la carrera y saltamos a ella desde donde estemos.
  useEffect(() => {
    return salaCliente.onArranque((arranque) => {
      const miId = salaCliente.snapshot.miId;
      if (!miId) return;
      setOnline(new CarreraOnline(arranque, miId));
      setRaceKey((k) => k + 1);
      setScreen('carrera-online');
    });
  }, []);

  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  /**
   * La foto de perfil sigue a la cuenta, no al aparato.
   *
   * La foto se guardaba solo en este navegador. Entrar con la misma cuenta en
   * el movil y en el ordenador daba una foto distinta en cada uno, y los
   * amigos no veian ninguna, porque la lista de amigos lee el perfil de la
   * nube y alli el campo estaba siempre vacio.
   *
   * Al abrir sesion se reconcilian los dos lados:
   *
   * - Si la cuenta tiene foto, manda ella: es la que el jugador vera entre
   *   en el aparato en el que entre.
   * - Si la cuenta no tiene y este aparato si, se sube la de aqui. Al reves
   *   —dejar ganar siempre a la nube— borraria la foto que el jugador acaba
   *   de poner la primera vez que entrase en su cuenta.
   *
   * No entra en bucle: despues de subirla, la sesion ya trae esa misma foto y
   * la comparacion de abajo no cambia nada.
   */
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(
    () =>
      accountClient.subscribe((sesion) => {
        if (!sesion) return;
        const enLaNube = sesion.perfil.avatar;
        const enEsteAparato = settingsRef.current.avatar;
        if (enLaNube) {
          if (enLaNube !== enEsteAparato) patchSettings({ avatar: enLaNube });
        } else if (enEsteAparato) {
          void accountClient.guardarAvatar(enEsteAparato);
        }
      }),
    [patchSettings],
  );

  /**
   * El boton de atras del telefono.
   *
   * El juego navega con estado de React y nunca tocaba el historial del
   * navegador, asi que el boton de atras —o el gesto de deslizar desde el
   * borde— se salia del juego entero desde cualquier pantalla. Comprobado:
   * desde «Elige tu piloto» se iba a la pagina anterior. En la aplicacion
   * instalada es peor, porque alli ese gesto la cierra.
   *
   * Se arregla con una entrada de guardia: al arrancar se mete una en el
   * historial, y cada vez que se consume se repone. Asi el gesto siempre
   * llega aqui y lo atiende la aplicacion, que retrocede una pantalla igual
   * que el boton de volver.
   *
   * En el menu no se repone: alli no hay a donde volver dentro del juego, y
   * lo que la persona espera es salir.
   */
  const pantallaRef = useRef(screen);
  pantallaRef.current = screen;

  useEffect(() => {
    window.history.pushState({ candycar: true }, '');

    const alVolver = (): void => {
      const actual = pantallaRef.current;
      if (actual === 'menu') return;

      // Se repone la guardia antes de movernos, para que el siguiente gesto
      // de atras vuelva a llegar hasta aqui.
      window.history.pushState({ candycar: true }, '');

      const anterior = PANTALLA_ANTERIOR[actual];
      if (anterior) setScreen(anterior);
    };

    window.addEventListener('popstate', alVolver);
    return () => window.removeEventListener('popstate', alVolver);
  }, []);

  // Reproductor oculto: la canción suena en segundo plano, pero no se ve
  // ningún reproductor ni se reserva espacio en pantalla. En el móvil arranca
  // con el primer toque, porque el navegador no permite audio sin un gesto.
  useEffect(() => {
    activarMusica(settings.youtubeMusic);
  }, [settings.youtubeMusic]);

  useEffect(() => {
    ajustarVolumenMusica(settings.musicVolume);
  }, [settings.musicVolume]);

  const handleMenu = useCallback((action: MenuAction) => {
    switch (action) {
      case 'jugar':
        // El botón grande lleva directo a configurar una carrera rápida:
        // es el camino más corto entre abrir el juego y estar corriendo.
        setScreen('config-carrera');
        break;
      case 'modos':
        setScreen('modos');
        break;
      case 'multijugador':
        setScreen('multijugador');
        break;
      case 'personajes':
        setScreen('personajes');
        break;
      case 'perfil':
        setScreen('perfil');
        break;
      case 'ajustes':
        setScreen('ajustes');
        break;
      case 'campeonato':
        setScreen('config-campeonato');
        break;
      // Tienda, garage y recompensas aún no existen: sus botones están
      // deshabilitados en el menú, así que nunca llegan hasta aquí.
      default:
        break;
    }
  }, []);

  const startRace = useCallback((free: boolean) => {
    setRaceKey((k) => k + 1);
    setScreen(free ? 'libre' : 'carrera');
  }, []);

  const backToMenu = useCallback(() => setScreen('menu'), []);

  switch (screen) {
    case 'modos':
      return (
        <SubmenuJugar
          onBack={backToMenu}
          onCarreraRapida={() => setScreen('config-carrera')}
          onConduccionLibre={() => setScreen('config-libre')}
          onContrarreloj={() => setScreen('config-contrarreloj')}
          onEntrenamiento={() => setScreen('config-entrenamiento')}
          onCampeonato={() => setScreen('config-campeonato')}
        />
      );

    case 'multijugador':
      return (
        <SubmenuMultijugador
          onBack={backToMenu}
          onConectarTelefono={() => setScreen('telefono')}
          onOnline={() => setScreen('online')}
          onFiesta={() => setScreen('fiesta')}
        />
      );

    case 'personajes':
      return <Personajes settings={settings} onChange={patchSettings} onBack={backToMenu} />;

    case 'perfil':
      return <PerfilScreen settings={settings} onChange={patchSettings} onBack={backToMenu} />;

    case 'ajustes':
      return <SettingsScreen settings={settings} onChange={patchSettings} onBack={backToMenu} />;

    case 'telefono':
      return (
        <ConnectPhone
          onBack={() => setScreen('multijugador')}
          slots={[{ slotId: 'jugador-1', label: 'Jugador 1' }]}
        />
      );

    case 'online':
      return (
        <Online
          settings={settings}
          onChange={patchSettings}
          onBack={() => setScreen('multijugador')}
        />
      );

    case 'carrera-online': {
      if (!online) {
        setScreen('online');
        return <div className="pantalla" />;
      }
      const yo = online.local;
      return (
        <RaceScreen
          key={raceKey}
          showFps
          youtubeMusic={settings.youtubeMusic}
          online={online}
          options={{
            trackId: online.trackId,
            quality: settings.quality,
            sfxVolume: settings.sfxVolume,
            laps: online.laps,
            playerName: settings.playerName || 'Jugador',
            playerCharacter: (yo?.characterId ?? settings.character) as CharacterId,
            playerKartColor: yo?.kartColor ?? settings.kartColor,
            botCount: 0,
            difficulty: settings.difficulty,
          }}
          onExit={() => {
            setOnline(null);
            salaCliente.revancha();
            setScreen('online');
          }}
          onRestart={() => {
            setOnline(null);
            salaCliente.revancha();
            setScreen('online');
          }}
        />
      );
    }

    case 'config-carrera':
      return (
        <SetupScreen
          title="Carrera rápida"
          settings={settings}
          onChange={patchSettings}
          onStart={() => startRace(false)}
          onBack={backToMenu}
        />
      );

    case 'config-libre':
      return (
        <SetupScreen
          title="Conducción libre"
          settings={settings}
          onChange={patchSettings}
          onStart={() => startRace(true)}
          onBack={backToMenu}
          simple
          startLabel="CONDUCIR"
        />
      );

    case 'config-contrarreloj':
      return (
        <SetupScreen
          title="Contrarreloj"
          settings={{ ...settings, laps: 1, bots: 0 }}
          onChange={(patch) => patchSettings({ ...patch, laps: 1, bots: 0 })}
          onStart={() => { setRaceKey((k) => k + 1); setScreen('contrarreloj'); }}
          onBack={() => setScreen('modos')}
          simple
          mode="contrarreloj"
          startLabel="INICIAR CONTRARRELOJ"
        />
      );

    case 'config-entrenamiento':
      return (
        <SetupScreen
          title="Entrenamiento"
          settings={{ ...settings, laps: 99, bots: 0 }}
          onChange={(patch) => patchSettings({ ...patch, laps: 99, bots: 0 })}
          onStart={() => { setRaceKey((k) => k + 1); setScreen('entrenamiento'); }}
          onBack={() => setScreen('modos')}
          simple
          mode="entrenamiento"
          startLabel="EMPEZAR A PRACTICAR"
        />
      );

    case 'config-campeonato':
      return (
        <SetupScreen
          title="Campeonato"
          settings={settings}
          onChange={patchSettings}
          onStart={() => {
            const start = Math.max(0, TRACKS.findIndex((track) => track.id === settings.trackId));
            const tracks = [...TRACKS.slice(start), ...TRACKS.slice(0, start)].map((track) => track.id as TrackId);
            setCampeonato({ round: 0, tracks, points: {} });
            setRaceKey((k) => k + 1);
            setScreen('campeonato');
          }}
          onBack={() => setScreen('modos')}
          startLabel="EMPEZAR CAMPEONATO"
        />
      );

    /*
      Modo fiesta: la sala de espera.

      Reutiliza la pantalla de emparejar, que ya sabe abrir sesion, pintar el
      QR y listar los mandos que llegan. La diferencia es que aqui se piden
      cuatro huecos en vez de uno, y que al final hay un boton para arrancar.
    */
    case 'fiesta':
      return (
        <ConnectPhone
          onBack={() => setScreen('multijugador')}
          titulo="Modo fiesta"
          subtitulo="Varios móviles en esta misma pantalla"
          minimo={2}
          slots={[1, 2, 3, 4].map((n) => ({ slotId: `jugador-${n}`, label: `Jugador ${n}` }))}
          onEmpezar={(huecos) => {
            /*
              Cada uno corre con el piloto que eligio en SU movil. Antes se
              repartian por orden de llegada, asi que casi nadie acababa con
              el que queria.

              Si alguien se conecto con un mando viejo que no manda piloto,
              se le da uno de reserva distinto al de los demas, para que no
              salgan dos karts iguales y no se sepa cual es el tuyo.
            */
            const reserva: CharacterId[] = ['candy', 'mandy', 'andy', 'caily'];
            setFiesta(
              huecos.map((h, i) => ({
                id: h.slotId,
                name: h.nombre,
                characterId: (h.personaje ?? reserva[i % reserva.length]!) as CharacterId,
                kartColor: i % 4,
              })),
            );
            setRaceKey((k) => k + 1);
            setScreen('carrera-fiesta');
          }}
        />
      );

    case 'carrera-fiesta': {
      if (!fiesta || fiesta.length < 2) {
        setScreen('fiesta');
        return <div className="pantalla" />;
      }
      return (
        <RaceScreen
          key={raceKey}
          youtubeMusic={settings.youtubeMusic}
          options={{
            trackId: settings.trackId,
            quality: settings.quality,
            sfxVolume: settings.sfxVolume,
            laps: settings.laps,
            playerName: fiesta[0]!.name,
            playerCharacter: fiesta[0]!.characterId,
            playerKartColor: fiesta[0]!.kartColor,
            localPlayers: fiesta,
            // Los huecos que queden hasta ocho los llenan bots, como en una
            // carrera normal: cuatro karts en una pista de ocho se ve vacia.
            botCount: Math.max(0, Math.min(settings.bots, 8 - fiesta.length)),
            difficulty: settings.difficulty,
          }}
          onExit={() => setScreen('fiesta')}
          onRestart={() => setRaceKey((k) => k + 1)}
        />
      );
    }

    case 'carrera':
    case 'libre':
    case 'contrarreloj':
    case 'entrenamiento':
    case 'campeonato': {
      const free = screen === 'libre';
      const training = screen === 'entrenamiento';
      const timeTrial = screen === 'contrarreloj';
      const enCampeonato = screen === 'campeonato';
      const serie = enCampeonato ? campeonato : null;
      const pista = serie ? serie.tracks[serie.round]! : settings.trackId;
      if (enCampeonato && !serie) {
        setScreen('config-campeonato');
        return <div className="pantalla" />;
      }
      return (
        <RaceScreen
          key={raceKey}
          freeRoam={free || training}
          training={training}
          timeTrial={timeTrial}
          championship={serie ? { round: serie.round, total: serie.tracks.length, points: serie.points } : undefined}
          onRaceComplete={enCampeonato ? (rows: RaceResultRow[]) => {
            setCampeonato((prev) => {
              if (!prev) return prev;
              const points = { ...prev.points };
              for (const row of rows) points[row.name] = (points[row.name] ?? 0) + championshipPointsFor(row.position);
              return { ...prev, points };
            });
          } : undefined}
          showFps
          youtubeMusic={settings.youtubeMusic}
          options={{
            trackId: pista,
            quality: settings.quality,
            sfxVolume: settings.sfxVolume,
            laps: free || training ? 99 : timeTrial ? 1 : settings.laps,
            playerName: settings.playerName || 'Jugador',
            playerCharacter: settings.character as CharacterId,
            playerKartColor: settings.kartColor,
            botCount: free || training || timeTrial ? 0 : settings.bots,
            difficulty: settings.difficulty,
            skipCountdown: free || training,
            ghost: timeTrial ? loadLapGhost(settings.trackId) : null,
          }}
          onExit={backToMenu}
          onRestart={() => setRaceKey((k) => k + 1)}
          onAdvance={enCampeonato ? () => {
            if (!serie) return;
            if (serie.round + 1 < serie.tracks.length) {
              setCampeonato((prev) => prev ? { ...prev, round: prev.round + 1 } : prev);
              setRaceKey((k) => k + 1);
            } else {
              const yo = settings.playerName || 'Jugador';
              const ganador = Object.entries(serie.points).sort((a, b) => b[1] - a[1])[0]?.[0];
              if (ganador === yo) {
                const progreso = loadProgression();
                saveProgression({ ...progreso, trophies: progreso.trophies + 1 });
              }
              setCampeonato(null);
              setScreen('menu');
            }
          } : undefined}
        />
      );
    }

    default:
      return (
        <>
          <MainMenu settings={settings} onAction={handleMenu} />
          {mostrarIntroduccion && (
            <Introduccion
              onJugarEnCelular={() => { cerrarIntroduccion(); setScreen('config-carrera'); }}
              onUsarTelefonoComoVolante={() => { cerrarIntroduccion(); setScreen('telefono'); }}
              onCerrar={cerrarIntroduccion}
            />
          )}
        </>
      );
  }
}
