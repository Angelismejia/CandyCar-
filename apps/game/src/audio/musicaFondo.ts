/**
 * Música de fondo con el reproductor de YouTube, sin mostrar vídeo ni
 * controles.
 *
 * Los navegadores móviles no dejan sonar audio sin un gesto real del usuario,
 * así que el reproductor queda oculto y se arranca con el primer toque o tecla.
 * En el PC intenta sonar directamente al cargar.
 */

const VIDEO_ID = '39mbBe7Nv7I';
const SCRIPT_ID = 'candy-youtube-iframe-api';

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  setVolume(volumen: number): void;
  seekTo(segundos: number, permitirSalto: boolean): void;
}

interface YTPlayerEvent {
  target: YTPlayer;
  /** 0 = terminado, 1 = reproduciendo, 2 = pausado. */
  data?: number;
}

interface YTNamespace {
  Player: new (
    elemento: HTMLElement,
    opciones: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (evento: YTPlayerEvent) => void;
        onStateChange?: (evento: YTPlayerEvent) => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let player: YTPlayer | null = null;
let contenedor: HTMLDivElement | null = null;
let apiPromesa: Promise<YTNamespace> | null = null;
let volumen = 0.5;
let activa = false;
let gestoInstalado = false;
let creando = false;

function cargarApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromesa) return apiPromesa;

  apiPromesa = new Promise<YTNamespace>((resolve) => {
    const listo = (): boolean => {
      if (!window.YT?.Player) return false;
      resolve(window.YT);
      return true;
    };
    if (listo()) return;

    const anterior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      anterior?.();
      listo();
    };

    if (!document.getElementById(SCRIPT_ID)) {
      const script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.append(script);
    }

    // Red de seguridad: si la API ya estaba cargada y el callback no vuelve a
    // dispararse, se sondea hasta que exista.
    const sondeo = window.setInterval(() => {
      if (listo()) window.clearInterval(sondeo);
    }, 200);
  });

  return apiPromesa;
}

function reproducir(): void {
  if (!activa || !player) return;
  try {
    player.playVideo();
  } catch {
    /* El navegador puede rechazarlo hasta que llegue un gesto real. */
  }
}

/**
 * Qué hacer con el primer toque (y con los siguientes).
 *
 * El reproductor no se crea hasta aquí, y esa es la diferencia que importa:
 * crearlo descarga la API de YouTube, que son 1,8 MB —más que todo el juego
 * junto— y se estaba bajando nada más abrir la web, antes de ver el menú.
 *
 * No se perdía nada esperando: ningún navegador deja sonar audio sin un
 * gesto del usuario, así que esos 1,8 MB se bajaban para quedarse quietos.
 * Ahora llegan cuando ya hay con qué sonar.
 */
function alGesto(): void {
  if (!activa) return;
  if (player) {
    reproducir();
    return;
  }
  void crearReproductor();
}

function instalarGesto(): void {
  if (gestoInstalado || typeof window === 'undefined') return;
  gestoInstalado = true;
  // En el móvil el audio solo se desbloquea con un gesto del usuario.
  // Cualquier toque o tecla sirve: así arranca al pulsar JUGAR o al conducir.
  window.addEventListener('pointerdown', alGesto, { capture: true });
  window.addEventListener('keydown', alGesto, { capture: true });
}

async function crearReproductor(): Promise<void> {
  if (player || creando || typeof document === 'undefined') return;
  creando = true;
  try {
    const YT = await cargarApi();
    if (player || !activa) return;

    contenedor = document.createElement('div');
    contenedor.className = 'youtube-musica-global';
    contenedor.setAttribute('aria-hidden', 'true');
    const destino = document.createElement('div');
    contenedor.append(destino);
    document.body.append(contenedor);

    player = new YT.Player(destino, {
      videoId: VIDEO_ID,
      playerVars: {
        autoplay: 0,
        controls: 0,
        rel: 0,
        loop: 1,
        playlist: VIDEO_ID,
        playsinline: 1,
        origin: location.origin,
      },
      events: {
        onReady: (evento) => {
          try {
            evento.target.setVolume(Math.round(volumen * 100));
          } catch {
            /* El volumen se corrige en el siguiente ajuste. */
          }
          reproducir();
        },
        onStateChange: (evento) => {
          // Cuando la canción termina (estado 0) se vuelve a poner al principio
          // y se reproduce otra vez: así no se queda en silencio nunca.
          if (evento.data !== 0) return;
          try {
            evento.target.seekTo(0, true);
          } catch {
            /* Si no deja saltar, playVideo suele reiniciarla igualmente. */
          }
          reproducir();
        },
      },
    });
    instalarGesto();
  } finally {
    creando = false;
  }
}

/** Enciende o apaga la música (el reproductor sigue oculto). */
export function activarMusica(si: boolean): void {
  activa = si;
  if (!si) {
    if (player) {
      try {
        player.pauseVideo();
      } catch {
        /* Nada que pausar. */
      }
    }
    return;
  }
  instalarGesto();
  // Si ya existe, se reanuda. Si no, se crea con el primer gesto: ver
  // `alGesto`. Crearlo aquí descargaba la API de YouTube al abrir la web.
  if (player) reproducir();
}

/** Volumen entre 0 y 1. */
export function ajustarVolumenMusica(valor: number): void {
  volumen = Math.max(0, Math.min(1, valor));
  if (player) {
    try {
      player.setVolume(Math.round(volumen * 100));
    } catch {
      /* Se aplicará cuando el reproductor esté listo. */
    }
  }
}

/** Quita el reproductor y detiene la música. */
export function detenerMusica(): void {
  activa = false;
  player = null;
  contenedor?.remove();
  contenedor = null;
}
