/**
 * Toda la logica del mando: conexion, sensores, calibracion y envio.
 *
 * Esta separada de la interfaz a proposito. El componente solo pinta botones
 * y un volante; aqui esta lo que de verdad tiene miga:
 *
 *  - Pedir permiso de sensores en iOS (solo funciona desde un gesto real).
 *  - Detectar que el navegador NO va a dar sensores y ofrecer la alternativa.
 *  - Calibrar el centro del volante.
 *  - Suavizar el ruido del acelerometro.
 *  - Mandar a 30 Hz con numero de secuencia y medir latencia.
 *  - Reconectar solo, soltando el acelerador mientras tanto.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  CONTROLLER_INPUT_HZ,
  DEFAULT_STEERING_SETTINGS,
  MANDO,
  NEUTRAL_INPUT,
  SERVIDOR,
  SteeringTracker,
  angleToSteer,
  type ControllerSource,
  type ControllerTelemetry,
  type InputState,
  type SteeringSettings,
} from '@candy-car/shared';

export type Fase = 'emparejar' | 'permiso' | 'conduciendo';

export type EstadoSensores =
  | 'desconocido'
  | 'no-soportado'
  | 'sin-https'
  | 'pendiente'
  | 'denegado'
  /** Permiso concedido; esperando la primera lectura real del sensor. */
  | 'comprobando'
  | 'activo'
  | 'sin-datos';

export interface Botones {
  acelerar: boolean;
  frenar: boolean;
  derrape: boolean;
  objeto: boolean;
  nitro: boolean;
}

const BOTONES_VACIOS: Botones = {
  acelerar: false,
  frenar: false,
  derrape: false,
  objeto: false,
  nitro: false,
};

const CLAVE_AJUSTES = 'candycar.mando.v1';
const CLAVE_TOKEN = 'candycar.mando.token';

function cargarAjustes(): SteeringSettings {
  try {
    const raw = localStorage.getItem(CLAVE_AJUSTES);
    if (!raw) return { ...DEFAULT_STEERING_SETTINGS };
    return { ...DEFAULT_STEERING_SETTINGS, ...(JSON.parse(raw) as Partial<SteeringSettings>) };
  } catch {
    return { ...DEFAULT_STEERING_SETTINGS };
  }
}

/** Direccion del servidor vista desde el telefono. */
function urlDelServidor(): string {
  const params = new URLSearchParams(location.search);
  const forzada = params.get('s');
  if (forzada) return forzada;
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  // En desarrollo el mando lo sirve Vite en su puerto y el servidor esta en el
  // 8787 de la misma maquina. En produccion todo cuelga del mismo origen.
  if (import.meta.env.DEV) return `${location.protocol}//${location.hostname}:8787`;
  return location.origin;
}

/**
 * Comprueba si este navegador puede dar datos de orientacion.
 *
 * Los dos motivos reales por los que falla:
 *  - La pagina no esta en contexto seguro (http). Ni iOS ni Android entregan
 *    sensores por http, aunque sea una IP de la red local.
 *  - El dispositivo no tiene sensores (un portatil, por ejemplo).
 */
function estadoInicialSensores(): EstadoSensores {
  if (typeof window === 'undefined') return 'desconocido';
  if (!('DeviceOrientationEvent' in window)) return 'no-soportado';
  if (!window.isSecureContext) return 'sin-https';
  return 'pendiente';
}

type ConPermiso = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export function useController() {
  const [fase, setFase] = useState<Fase>('emparejar');
  const [conectado, setConectado] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sensores, setSensores] = useState<EstadoSensores>(() => estadoInicialSensores());
  const [ajustes, setAjustes] = useState<SteeringSettings>(() => cargarAjustes());
  const [botones, setBotones] = useState<Botones>(BOTONES_VACIOS);
  const [telemetria, setTelemetria] = useState<ControllerTelemetry | null>(null);
  const [ping, setPing] = useState<number | null>(null);
  const [calibrado, setCalibrado] = useState(false);
  /** Volante tactil: valor -1..1 fijado con el dedo. */
  const [volanteTactil, setVolanteTactil] = useState(0);
  /** Angulo crudo actual, solo para pintar. Se actualiza a 20 Hz. */
  const [anguloMostrado, setAnguloMostrado] = useState(0);
  const [steerMostrado, setSteerMostrado] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const trackerRef = useRef(new SteeringTracker());
  const botonesRef = useRef(BOTONES_VACIOS);
  const ajustesRef = useRef(ajustes);
  const tactilRef = useRef(0);
  const sensoresRef = useRef<EstadoSensores>(sensores);
  const anguloRef = useRef(0);
  const ultimaLecturaRef = useRef(0);
  const seqRef = useRef(0);
  const steerRef = useRef(0);

  botonesRef.current = botones;
  ajustesRef.current = ajustes;
  tactilRef.current = volanteTactil;
  sensoresRef.current = sensores;

  const codigoInicial = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return (params.get('c') ?? '').replace(/\D/g, '').slice(0, 6);
  }, []);

  // --- Guardar ajustes --------------------------------------------------
  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(ajustes));
    } catch {
      /* sin almacenamiento: seguimos igual */
    }
  }, [ajustes]);

  // --- Lectura de sensores ------------------------------------------------
  useEffect(() => {
    if (sensores !== 'activo' && sensores !== 'comprobando') return;

    const alOrientar = (e: DeviceOrientationEvent): void => {
      if (e.alpha === null && e.beta === null && e.gamma === null) {
        // Algunos navegadores entregan el evento vacio: eso es "no hay datos".
        setSensores('sin-datos');
        return;
      }
      const anguloPantalla =
        (typeof screen !== 'undefined' && screen.orientation?.angle) ||
        (window as unknown as { orientation?: number }).orientation ||
        0;
      anguloRef.current = trackerRef.current.read(
        e.alpha ?? 0,
        e.beta ?? 0,
        e.gamma ?? 0,
        anguloPantalla,
      );
      ultimaLecturaRef.current = performance.now();
      // Primera lectura buena: ya se puede confirmar que el volante funciona.
      if (sensoresRef.current === 'comprobando') setSensores('activo');
    };

    window.addEventListener('deviceorientation', alOrientar, true);

    // Si tras conceder el permiso no llega ninguna lectura, el problema no es
    // el permiso. Se espera 4 s —y no uno, como antes— porque algunos moviles
    // no emiten nada mientras estan completamente quietos, y marcar «sin
    // sensores» a un telefono que si los tiene manda al jugador a buscar un
    // problema que no existe.
    let aviso: number | undefined;
    if (sensores === 'comprobando') {
      aviso = window.setTimeout(() => {
        if (sensoresRef.current === 'comprobando') setSensores('sin-datos');
      }, 4000);
    }

    return () => {
      window.removeEventListener('deviceorientation', alOrientar, true);
      if (aviso !== undefined) window.clearTimeout(aviso);
    };
  }, [sensores]);

  // --- Conexion -----------------------------------------------------------
  const conectar = useCallback((codigo: string, nombre: string, personaje: string) => {
    setError(null);
    setMensaje('Conectando...');

    const socket = io(urlDelServidor(), {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
      timeout: 8000,
    });
    socketRef.current = socket;

    const fuente: ControllerSource =
      sensoresRef.current === 'activo' ? 'sensor' : 'tactil';

    const intentarUnirse = (): void => {
      // Si ya nos emparejamos antes, el token evita volver a escanear.
      let token: string | null = null;
      try {
        token = localStorage.getItem(CLAVE_TOKEN);
      } catch {
        token = null;
      }
      socket.emit(
        MANDO.unirse,
        { code: token ?? codigo, name: nombre, source: fuente, personaje },
        (respuesta: { ok: boolean; error?: string; token?: string }) => {
          if (!respuesta?.ok) {
            // Si fallo con el token guardado, probamos con el codigo escrito.
            if (token) {
              try {
                localStorage.removeItem(CLAVE_TOKEN);
              } catch {
                /* ignorado */
              }
              socket.emit(
                MANDO.unirse,
                { code: codigo, name: nombre, source: fuente, personaje },
                (segunda: { ok: boolean; error?: string; token?: string }) => {
                  if (segunda?.ok) {
                    guardarToken(segunda.token);
                    setMensaje(null);
                    setFase('conduciendo');
                  } else {
                    setError(segunda?.error ?? 'No se pudo conectar.');
                    setMensaje(null);
                  }
                },
              );
              return;
            }
            setError(respuesta?.error ?? 'No se pudo conectar.');
            setMensaje(null);
            return;
          }
          guardarToken(respuesta.token);
          setMensaje(null);
          setFase('conduciendo');
        },
      );
    };

    socket.on('connect', () => {
      setConectado(true);
      intentarUnirse();
    });

    socket.on('disconnect', () => {
      setConectado(false);
      // Seguridad: al perder la conexion soltamos todo. Si no, el kart se
      // quedaria acelerando con la ultima entrada que llego.
      setBotones(BOTONES_VACIOS);
      setMensaje('Conexión perdida. Reconectando...');
    });

    socket.on('connect_error', (err: Error) => {
      setError(`No se pudo alcanzar el servidor (${err.message}).`);
    });

    socket.on(SERVIDOR.telemetria, (t: ControllerTelemetry) => setTelemetria(t));

    socket.on(SERVIDOR.pong, (p: { t?: number }) => {
      if (typeof p?.t === 'number') setPing(Math.round(performance.now() - p.t));
    });

    socket.on(SERVIDOR.error, (e: { mensaje?: string; fatal?: boolean }) => {
      setError(e?.mensaje ?? 'Error del servidor.');
      if (e?.fatal) setFase('emparejar');
    });
  }, []);

  const desconectar = useCallback(() => {
    socketRef.current?.disconnect();
    socketRef.current = null;
    setConectado(false);
    setFase('emparejar');
  }, []);

  // --- Bucle de envio a 30 Hz ---------------------------------------------
  useEffect(() => {
    if (fase !== 'conduciendo') return;

    const intervalo = 1000 / CONTROLLER_INPUT_HZ;
    let ultimo = performance.now();
    let contadorPing = 0;

    const id = window.setInterval(() => {
      const ahora = performance.now();
      const dt = Math.min((ahora - ultimo) / 1000, 0.2);
      ultimo = ahora;

      const cfg = ajustesRef.current;
      const b = botonesRef.current;

      // De donde sale el volante: sensores si estan vivos, si no el tactil.
      const sensorVivo =
        sensoresRef.current === 'activo' && ahora - ultimaLecturaRef.current < 1000;

      let steerCrudo: number;
      if (sensorVivo) {
        steerCrudo = angleToSteer(anguloRef.current, cfg);
      } else {
        steerCrudo = tactilRef.current;
      }

      const steer = trackerRef.current.smooth(steerCrudo, cfg.smoothing, dt);
      steerRef.current = steer;

      const input: InputState = {
        ...NEUTRAL_INPUT,
        steer,
        throttle: cfg.autoThrottle ? 1 : b.acelerar ? 1 : 0,
        brake: b.frenar ? 1 : 0,
        drift: b.derrape,
        item: b.objeto,
        nitro: b.nitro,
        respawn: false,
      };

      const socket = socketRef.current;
      if (socket?.connected) {
        seqRef.current += 1;
        socket.emit(MANDO.entrada, { seq: seqRef.current, t: Date.now(), input });

        // Un ping por segundo: suficiente para mostrar la calidad del enlace
        // sin gastar bateria.
        contadorPing += 1;
        if (contadorPing >= CONTROLLER_INPUT_HZ) {
          contadorPing = 0;
          socket.emit(MANDO.ping, { t: performance.now() });
        }
      }
    }, intervalo);

    return () => window.clearInterval(id);
  }, [fase]);

  // --- Refresco de la aguja del volante, mas lento que el envio ------------
  useEffect(() => {
    if (fase !== 'conduciendo') return;
    const id = window.setInterval(() => {
      setAnguloMostrado(anguloRef.current);
      setSteerMostrado(steerRef.current);
    }, 50);
    return () => window.clearInterval(id);
  }, [fase]);

  // --- Activar sensores (debe venir de un gesto del usuario) ---------------
  //
  // Dar el permiso y recibir datos son dos cosas distintas, y en iPhone se
  // separan a menudo: Safari concede el permiso y despues no manda ni un
  // evento, porque «Movimiento y orientacion» esta apagado en los ajustes del
  // sistema. Por eso, conceder el permiso no se da por bueno: se espera a que
  // llegue una lectura de verdad antes de decir que el volante funciona.
  const activarSensores = useCallback(async (): Promise<void> => {
    if (!('DeviceOrientationEvent' in window)) {
      setSensores('no-soportado');
      return;
    }
    if (!window.isSecureContext) {
      setSensores('sin-https');
      return;
    }

    const DOE = DeviceOrientationEvent as ConPermiso;

    // iOS 13+ exige pedir permiso explicitamente, y solo acepta la peticion si
    // viene de un gesto real del usuario (por eso esto cuelga de un boton).
    // Importante: no puede haber ningun `await` ANTES de esta llamada, porque
    // iOS considera que el gesto ya ha terminado y la rechaza sin preguntar.
    if (typeof DOE.requestPermission === 'function') {
      let respuesta: 'granted' | 'denied';
      try {
        respuesta = await DOE.requestPermission();
      } catch {
        setSensores('denegado');
        return;
      }
      if (respuesta !== 'granted') {
        setSensores('denegado');
        return;
      }
    }

    // A partir de aqui el permiso esta dado (o no hacia falta). Ahora toca
    // comprobar que de verdad llegan datos.
    setSensores('comprobando');
  }, []);

  const calibrar = useCallback(() => {
    const lecturaReciente =
      ultimaLecturaRef.current > 0 && performance.now() - ultimaLecturaRef.current < 1000;
    if (sensoresRef.current === 'activo' && !lecturaReciente) {
      const aviso = 'Aún no llegan datos del sensor. Mueve el teléfono e inténtalo de nuevo.';
      setMensaje(aviso);
      window.setTimeout(() => setMensaje((actual) => (actual === aviso ? null : actual)), 2200);
      return;
    }
    trackerRef.current.calibrate();
    trackerRef.current.reset();
    setCalibrado(true);
    setMensaje('Volante centrado');
    window.setTimeout(() => setMensaje(null), 1200);
  }, []);

  const pulsar = useCallback((boton: keyof Botones, activo: boolean) => {
    setBotones((prev) => (prev[boton] === activo ? prev : { ...prev, [boton]: activo }));
  }, []);

  const soltarTodo = useCallback(() => setBotones(BOTONES_VACIOS), []);

  const enviarPausa = useCallback(() => {
    socketRef.current?.emit(MANDO.pausa);
  }, []);

  return {
    fase,
    setFase,
    conectado,
    mensaje,
    error,
    setError,
    sensores,
    ajustes,
    setAjustes,
    botones,
    telemetria,
    ping,
    calibrado,
    anguloMostrado,
    steerMostrado,
    volanteTactil,
    setVolanteTactil,
    codigoInicial,
    conectar,
    desconectar,
    activarSensores,
    calibrar,
    pulsar,
    soltarTodo,
    enviarPausa,
    usandoSensores: sensores === 'activo',
  };
}

function guardarToken(token: string | undefined): void {
  if (!token) return;
  try {
    localStorage.setItem(CLAVE_TOKEN, token);
  } catch {
    /* ignorado */
  }
}
