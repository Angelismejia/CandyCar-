/**
 * Enlace del PC con el servidor de emparejamiento.
 *
 * Es un singleton a proposito: la sesion de emparejamiento tiene que
 * sobrevivir a que el jugador salga de la pantalla del QR y entre en una
 * carrera. Si viviera dentro de un componente de React, al desmontarse se
 * cerraria la conexion y el telefono se quedaria colgado justo cuando empieza
 * lo bueno.
 */

import { io, type Socket } from 'socket.io-client';
import {
  JUEGO,
  NEUTRAL_INPUT,
  SERVIDOR,
  type ControllerSlot,
  type ControllerTelemetry,
  type InputState,
  type PairingSessionInfo,
} from '@candy-car/shared';

export interface EstadoEnlace {
  conectado: boolean;
  info: PairingSessionInfo | null;
  slots: ControllerSlot[];
  /** slotId -> nombre del jugador que lo controla. */
  mandos: Map<string, { nombre: string; fuente: string; personaje?: string | null }>;
  aviso: string | null;
  origen: string | null;
  error: string | null;
}

type Oyente = (estado: EstadoEnlace) => void;
type OyenteEntrada = (slotId: string, input: InputState, seq: number) => void;

function urlDelServidor(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  if (import.meta.env.DEV) return `${location.protocol}//${location.hostname}:8787`;
  return location.origin;
}

class PhoneLink {
  private socket: Socket | null = null;
  private oyentes = new Set<Oyente>();
  private oyentesEntrada = new Set<OyenteEntrada>();

  /** Ultima entrada recibida por hueco, con su marca de tiempo. */
  private ultimaEntrada = new Map<string, { input: InputState; at: number }>();

  private estado: EstadoEnlace = {
    conectado: false,
    info: null,
    slots: [],
    mandos: new Map(),
    aviso: null,
    origen: null,
    error: null,
  };

  get snapshot(): EstadoEnlace {
    return this.estado;
  }

  subscribe(cb: Oyente): () => void {
    this.oyentes.add(cb);
    cb(this.estado);
    return () => this.oyentes.delete(cb);
  }

  onInput(cb: OyenteEntrada): () => void {
    this.oyentesEntrada.add(cb);
    return () => this.oyentesEntrada.delete(cb);
  }

  /**
   * Entrada vigente de un hueco.
   * Si hace mas de medio segundo que no llega nada, devolvemos neutro: es la
   * red de seguridad por si el movil se queda sin bateria o sin cobertura a
   * mitad de recta. Mejor que el kart frene solo a que siga a fondo.
   */
  entradaDe(slotId: string, maxEdadMs = 500): InputState | null {
    const reg = this.ultimaEntrada.get(slotId);
    if (!reg) return null;
    if (Date.now() - reg.at > maxEdadMs) return { ...NEUTRAL_INPUT };
    return reg.input;
  }

  hayMando(slotId: string): boolean {
    return this.estado.mandos.has(slotId);
  }

  /** Abre la conexion si no existe y pide una sesion de emparejamiento. */
  crearSesion(slots: ControllerSlot[]): void {
    this.conectar();
    const emitir = (): void => {
      this.socket?.emit(JUEGO.crearSesion, { slots });
    };
    if (this.socket?.connected) emitir();
    else this.socket?.once('connect', emitir);
  }

  cerrarSesion(): void {
    this.socket?.emit(JUEGO.cerrarSesion);
    this.actualizar({ info: null, slots: [], mandos: new Map() });
  }

  enviarTelemetria(slotId: string, telemetry: ControllerTelemetry): void {
    if (!this.socket?.connected || !this.estado.info) return;
    this.socket.emit(JUEGO.telemetria, { slotId, telemetry });
  }

  private conectar(): void {
    if (this.socket) return;

    const socket = io(urlDelServidor(), {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 800,
      timeout: 8000,
    });
    this.socket = socket;

    socket.on('connect', () => this.actualizar({ conectado: true, error: null }));
    socket.on('disconnect', () => this.actualizar({ conectado: false }));
    socket.on('connect_error', (err: Error) =>
      this.actualizar({
        conectado: false,
        error:
          `No se puede contactar con el servidor de CANDY CAR (${err.message}). ` +
          'Comprueba que está arrancado con: npm run dev:server',
      }),
    );

    socket.on(
      SERVIDOR.sesionCreada,
      (payload: {
        info: PairingSessionInfo;
        slots: ControllerSlot[];
        aviso: string | null;
        origen: string;
      }) => {
        this.actualizar({
          info: payload.info,
          slots: payload.slots,
          aviso: payload.aviso,
          origen: payload.origen,
          error: null,
        });
      },
    );

    socket.on(
      SERVIDOR.mandoConectado,
      (p: {
        slotId: string;
        name: string;
        source: string;
        personaje?: string;
        pausa?: boolean;
      }) => {
        if (p.pausa) return; // el aviso de pausa se trata aparte
        const mandos = new Map(this.estado.mandos);
        mandos.set(p.slotId, {
          nombre: p.name,
          fuente: p.source,
          // Lo elige cada uno en su movil; sin eleccion, lo decide el juego.
          personaje: p.personaje || null,
        });
        this.actualizar({ mandos });
      },
    );

    socket.on(SERVIDOR.mandoDesconectado, (p: { slotId: string }) => {
      const mandos = new Map(this.estado.mandos);
      mandos.delete(p.slotId);
      // Soltamos el acelerador de inmediato al perder el mando.
      this.ultimaEntrada.set(p.slotId, { input: { ...NEUTRAL_INPUT }, at: Date.now() });
      this.actualizar({ mandos });
    });

    socket.on(
      SERVIDOR.entradaMando,
      (p: { slotId: string; seq: number; input: InputState }) => {
        this.ultimaEntrada.set(p.slotId, { input: p.input, at: Date.now() });
        for (const cb of this.oyentesEntrada) cb(p.slotId, p.input, p.seq);
      },
    );

    socket.on(SERVIDOR.error, (e: { mensaje?: string }) => {
      this.actualizar({ error: e?.mensaje ?? 'Error del servidor.' });
    });
  }

  private actualizar(patch: Partial<EstadoEnlace>): void {
    this.estado = { ...this.estado, ...patch };
    for (const cb of this.oyentes) cb(this.estado);
  }
}

/** Instancia unica compartida por toda la aplicacion. */
export const phoneLink = new PhoneLink();
