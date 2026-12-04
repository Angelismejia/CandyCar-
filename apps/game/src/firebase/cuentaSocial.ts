/**
 * Cuentas y amigos con Firebase.
 *
 * Sustituye al cliente que hablaba con el servidor de Socket.IO para el
 * registro, el acceso y las amistades. La ventaja: la sesión la guarda Firebase
 * Authentication en el navegador (y se refresca sola), y los perfiles y las
 * amistades viven en Firestore, así que no se pierden cuando Render reinicia
 * el servidor o borra su disco efímero.
 *
 * La interfaz pública imita a la anterior (`subscribe`, `searchUsers`,
 * `requestFriend`…) para no tener que reescribir la pantalla de perfil.
 */

import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  LIMITES,
  validarClave,
  type PerfilConRelacion,
  type PerfilPublico,
  type Presencia,
  type RelacionConPerfil,
  type RespuestaCuenta,
  type ResumenAmigo,
  type Sesion,
  type SolicitudAmistad,
} from '@candy-car/shared';
import { auth, db, firebaseActivo, MOTIVO_SIN_FIREBASE } from './config.js';
import {
  editarPerfil,
  entrar as entrarFirebase,
  registrar as registrarFirebase,
  salir as salirFirebase,
  type PerfilNube,
} from './cuenta.js';

type Listener = (session: Sesion | null, connected: boolean) => void;
export interface SocialSnapshot {
  amigos: ResumenAmigo[];
  solicitudes: SolicitudAmistad[];
}

/** Si no hay actividad en este tiempo, el amigo se pinta como desconectado. */
const VENTANA_PRESENCIA_MS = 3 * 60 * 1000;

function presenciaDe(perfil: PerfilNube): Presencia {
  const ultima = perfil.ultimaActividad ?? 0;
  return Date.now() - ultima < VENTANA_PRESENCIA_MS ? 'conectado' : 'desconectado';
}

function perfilPublico(perfil: PerfilNube): PerfilPublico {
  return {
    id: perfil.uid,
    usuario: perfil.usuario,
    nombre: perfil.nombre,
    avatar: perfil.avatar,
    personaje: perfil.personaje,
    bio: perfil.bio,
    creado: perfil.creado,
    stats: perfil.stats,
    seguidores: 0,
    siguiendo: 0,
    presencia: presenciaDe(perfil),
  };
}

function sesionDe(user: User, perfil: PerfilNube): Sesion {
  return {
    token: user.uid,
    perfil: perfilPublico(perfil),
    expira: Date.now() + 60 * 24 * 60 * 60 * 1000,
  };
}

function mensajeError(e: unknown): string {
  const codigo = (e as { code?: string })?.code ?? '';
  switch (codigo) {
    case 'permission-denied':
      return 'No tienes permiso para hacer eso.';
    case 'unavailable':
      return 'Sin conexión con Firebase. Inténtalo otra vez.';
    case 'not-found':
      return 'Ese perfil ya no existe.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'La contraseña actual no es correcta.';
    case 'auth/weak-password':
      return 'La nueva contraseña es demasiado débil.';
    case 'auth/requires-recent-login':
      return 'Por seguridad, vuelve a iniciar sesión y cámbiala otra vez.';
    default:
      return (e as Error)?.message || 'No se pudo completar la operación.';
  }
}

class CuentaSocial {
  private listeners = new Set<Listener>();
  private socialListeners = new Set<(snapshot: SocialSnapshot) => void>();
  private socialSnapshot: SocialSnapshot = { amigos: [], solicitudes: [] };
  private session: Sesion | null = null;
  private connected = false;
  private started = false;
  private socialUnsubs: Array<() => void> = [];
  private socialUid: string | null = null;
  private latido: number | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    this.arrancar();
    listener(this.session, this.connected);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeSocial(listener: (snapshot: SocialSnapshot) => void): () => void {
    this.socialListeners.add(listener);
    this.arrancar();
    listener(this.socialSnapshot);
    return () => {
      this.socialListeners.delete(listener);
    };
  }

  private arrancar(): void {
    if (this.started) return;
    this.started = true;
    if (!firebaseActivo) {
      this.connected = false;
      this.notify();
      return;
    }
    const a = auth();
    if (!a) {
      this.connected = false;
      this.notify();
      return;
    }
    onAuthStateChanged(a, (user) => {
      void this.cambiarUsuario(user);
    });
  }

  private async cambiarUsuario(user: User | null): Promise<void> {
    if (!user) {
      this.session = null;
      this.connected = firebaseActivo;
      this.limpiarSocial();
      this.pararLatido();
      this.notify();
      return;
    }

    const base = db();
    if (!base) {
      this.session = null;
      this.connected = false;
      this.notify();
      return;
    }

    try {
      await updateDoc(doc(base, 'perfiles', user.uid), { ultimaActividad: Date.now() }).catch(
        () => undefined,
      );
      const instantanea = await getDoc(doc(base, 'perfiles', user.uid));
      if (!instantanea.exists()) {
        this.session = null;
        this.connected = true;
        this.notify();
        return;
      }
      this.session = sesionDe(user, instantanea.data() as PerfilNube);
      this.connected = true;
      this.notify();
      this.montarSocial(user.uid);
      this.arrancarLatido(user.uid);
    } catch {
      this.session = null;
      this.connected = false;
      this.notify();
    }
  }

  private montarSocial(uid: string): void {
    if (this.socialUid === uid) return;
    this.limpiarSocial();
    this.socialUid = uid;
    const base = db();
    if (!base) return;
    const amigosRef = collection(base, 'perfiles', uid, 'amigos');
    const solicitudesRef = collection(base, 'perfiles', uid, 'solicitudes');
    this.socialUnsubs.push(
      onSnapshot(amigosRef, () => void this.cargarComunidad(uid), () => undefined),
    );
    this.socialUnsubs.push(
      onSnapshot(solicitudesRef, () => void this.cargarComunidad(uid), () => undefined),
    );
    void this.cargarComunidad(uid);
  }

  private limpiarSocial(): void {
    for (const limpiar of this.socialUnsubs) limpiar();
    this.socialUnsubs = [];
    this.socialUid = null;
    this.socialSnapshot = { amigos: [], solicitudes: [] };
    this.notifySocial();
  }

  private async cargarComunidad(uid: string): Promise<void> {
    const base = db();
    if (!base) return;
    try {
      const [amigosSnap, solicitudesSnap] = await Promise.all([
        getDocs(collection(base, 'perfiles', uid, 'amigos')),
        getDocs(collection(base, 'perfiles', uid, 'solicitudes')),
      ]);

      const amigos = (
        await Promise.all(
          amigosSnap.docs.map(async (documento): Promise<ResumenAmigo | null> => {
            const perfilSnap = await getDoc(doc(base, 'perfiles', documento.id));
            if (!perfilSnap.exists()) return null;
            const perfil = perfilSnap.data() as PerfilNube;
            return {
              id: perfil.uid,
              usuario: perfil.usuario,
              nombre: perfil.nombre,
              avatar: perfil.avatar,
              presencia: presenciaDe(perfil),
              sinLeer: 0,
              ultimoMensaje: null,
              ultimaActividad: perfil.ultimaActividad ?? 0,
            };
          }),
        )
      ).filter((amigo): amigo is ResumenAmigo => amigo !== null);

      const solicitudes = (
        await Promise.all(
          solicitudesSnap.docs.map(async (documento): Promise<SolicitudAmistad | null> => {
            const perfilSnap = await getDoc(doc(base, 'perfiles', documento.id));
            if (!perfilSnap.exists()) return null;
            const enviada = (documento.data() as { enviada?: number }).enviada ?? 0;
            return { de: perfilPublico(perfilSnap.data() as PerfilNube), enviada };
          }),
        )
      ).filter((solicitud): solicitud is SolicitudAmistad => solicitud !== null);

      this.socialSnapshot = { amigos, solicitudes };
      this.notifySocial();
    } catch {
      // Una lectura puntual que falle no debe vaciar la lista que ya se ve.
    }
  }

  private arrancarLatido(uid: string): void {
    this.pararLatido();
    this.latido = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const base = db();
      if (base) {
        void updateDoc(doc(base, 'perfiles', uid), { ultimaActividad: Date.now() }).catch(
          () => undefined,
        );
      }
    }, 60_000);
  }

  private pararLatido(): void {
    if (this.latido !== null) {
      window.clearInterval(this.latido);
      this.latido = null;
    }
  }

  async enter(usuario: string, clave: string): Promise<RespuestaCuenta> {
    if (!firebaseActivo) return { ok: false, error: MOTIVO_SIN_FIREBASE };
    try {
      const respuesta = await entrarFirebase(usuario, clave);
      if (!respuesta.ok || !respuesta.dato) return { ok: false, error: respuesta.error };
      const user = auth()?.currentUser;
      const sesion = user ? sesionDe(user, respuesta.dato) : undefined;
      if (sesion) {
        this.session = sesion;
        this.connected = true;
        this.notify();
        this.montarSocial(sesion.perfil.id);
        this.arrancarLatido(sesion.perfil.id);
      }
      return { ok: true, sesion };
    } catch (e) {
      return { ok: false, error: mensajeError(e) };
    }
  }

  async register(datos: {
    usuario: string;
    clave: string;
    nombre: string;
    personaje: string;
  }): Promise<RespuestaCuenta> {
    if (!firebaseActivo) return { ok: false, error: MOTIVO_SIN_FIREBASE };
    try {
      const respuesta = await registrarFirebase(datos);
      if (!respuesta.ok || !respuesta.dato) return { ok: false, error: respuesta.error };
      const user = auth()?.currentUser;
      const sesion = user ? sesionDe(user, respuesta.dato) : undefined;
      if (sesion) {
        this.session = sesion;
        this.connected = true;
        this.notify();
        this.montarSocial(sesion.perfil.id);
        this.arrancarLatido(sesion.perfil.id);
      }
      return { ok: true, sesion };
    } catch (e) {
      return { ok: false, error: mensajeError(e) };
    }
  }

  async changePassword(
    claveActual: string,
    claveNueva: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const a = auth();
    const user = a?.currentUser;
    if (!a || !user || !user.email) {
      return { ok: false, error: 'Inicia sesión para cambiar la contraseña.' };
    }
    const error = validarClave(claveNueva);
    if (error) return { ok: false, error };
    try {
      const credencial = EmailAuthProvider.credential(user.email, claveActual);
      await reauthenticateWithCredential(user, credencial);
      await updatePassword(user, claveNueva);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: mensajeError(e) };
    }
  }

  /**
   * Guarda la foto de perfil en la cuenta, y no solo en este aparato.
   *
   * La foto se guardaba unicamente en el `localStorage` del navegador que la
   * elegia. Quien entraba con la misma cuenta en el movil y en el ordenador
   * veia una foto distinta en cada uno —o ninguna—, y los amigos nunca veian
   * la suya, porque la lista de amigos lee el perfil de la nube. El hueco
   * estaba en la nube desde el principio y las reglas de Firestore ya
   * aceptaban el campo: faltaba escribirlo.
   */
  async guardarAvatar(avatar: string | null): Promise<RespuestaCuenta> {
    const actual = this.session;
    if (!actual) return { ok: false, error: 'Entra en tu cuenta para guardar la foto.' };

    // `editarPerfil` descarta en silencio una foto que no cumpla el formato o
    // se pase de tamano. Aqui se comprueba antes para poder decir por que, en
    // vez de dejar al jugador mirando una foto que no se ha guardado.
    if (typeof avatar === 'string' && avatar.length > LIMITES.avatarMax) {
      return { ok: false, error: 'La foto pesa demasiado para guardarla en tu cuenta.' };
    }

    const resultado = await editarPerfil(actual.perfil.id, { avatar });
    if (!resultado.ok) {
      return { ok: false, error: resultado.error ?? 'No se pudo guardar la foto.' };
    }

    // Se refleja en la sesion que ya esta en memoria para que la pantalla de
    // perfil y la lista de amigos se enteren sin releer el perfil entero.
    this.session = { ...actual, perfil: { ...actual.perfil, avatar } };
    this.notify();
    return { ok: true };
  }

  /**
   * Perfil publico de otra persona, para abrir su ficha desde la lista de
   * amigos.
   *
   * La lista de amigos solo guarda lo justo para pintar la fila —nombre, foto
   * y si esta conectado—, asi que para ensenar las estadisticas y la bio hay
   * que ir a buscar el perfil entero. Se lee al abrirlo y no antes: son seis
   * lecturas de Firestore que casi nunca se miran.
   */
  async perfilDe(id: string): Promise<PerfilPublico | null> {
    const base = db();
    if (!base) return null;
    try {
      const instantanea = await getDoc(doc(base, 'perfiles', id));
      return instantanea.exists() ? perfilPublico(instantanea.data() as PerfilNube) : null;
    } catch {
      return null;
    }
  }

  async logout(): Promise<void> {
    try {
      await salirFirebase();
    } catch {
      // Aunque falle la llamada, la interfaz se cierra igualmente.
    }
    this.session = null;
    this.limpiarSocial();
    this.pararLatido();
    this.notify();
  }

  async searchUsers(texto: string): Promise<PerfilConRelacion[]> {
    const base = db();
    const user = auth()?.currentUser;
    if (!base || !user) throw new Error('Inicia sesión para buscar jugadores.');

    const buscado = texto.trim().toLowerCase();
    if (buscado.length < 2) return [];

    const perfiles = collection(base, 'perfiles');
    const encontrados = new Map<string, PerfilNube>();

    const porUsuario = await getDocs(
      query(
        perfiles,
        where('usuarioMinus', '>=', buscado),
        where('usuarioMinus', '<=', `${buscado}\uf8ff`),
        limit(12),
      ),
    );
    for (const documento of porUsuario.docs) {
      encontrados.set(documento.id, documento.data() as PerfilNube);
    }

    try {
      const porNombre = await getDocs(
        query(
          perfiles,
          where('nombreMinus', '>=', buscado),
          where('nombreMinus', '<=', `${buscado}\uf8ff`),
          limit(12),
        ),
      );
      for (const documento of porNombre.docs) {
        encontrados.set(documento.id, documento.data() as PerfilNube);
      }
    } catch {
      // Los perfiles antiguos no tienen nombreMinus; la búsqueda por usuario sigue.
    }

    const [amigosSnap, solicitudesSnap, enviadasSnap] = await Promise.all([
      getDocs(collection(base, 'perfiles', user.uid, 'amigos')),
      getDocs(collection(base, 'perfiles', user.uid, 'solicitudes')),
      getDocs(collection(base, 'perfiles', user.uid, 'enviadas')),
    ]);
    const amigos = new Set(amigosSnap.docs.map((documento) => documento.id));
    const recibidas = new Set(solicitudesSnap.docs.map((documento) => documento.id));
    const enviadas = new Set(enviadasSnap.docs.map((documento) => documento.id));

    const resultado: PerfilConRelacion[] = [];
    for (const [id, perfil] of encontrados) {
      if (id === user.uid) continue;
      let amistad: RelacionConPerfil['amistad'] = 'ninguna';
      if (amigos.has(id)) amistad = 'amigos';
      else if (recibidas.has(id)) amistad = 'pendiente-recibida';
      else if (enviadas.has(id)) amistad = 'pendiente-enviada';
      resultado.push({
        ...perfilPublico(perfil),
        relacion: { loSigo: false, meSigue: false, amistad },
      });
    }
    return resultado;
  }

  async requestFriend(id: string): Promise<{ ok: boolean; error?: string; aceptada?: boolean }> {
    const base = db();
    const user = auth()?.currentUser;
    if (!base || !user) return { ok: false, error: 'Inicia sesión para añadir amigos.' };
    if (id === user.uid) return { ok: false, error: 'No puedes añadirte a ti mismo.' };

    try {
      const yaAmigo = await getDoc(doc(base, 'perfiles', user.uid, 'amigos', id));
      if (yaAmigo.exists()) return { ok: true, aceptada: true };
      const yaEnviada = await getDoc(doc(base, 'perfiles', user.uid, 'enviadas', id));
      if (yaEnviada.exists()) return { ok: true };

      const lote = writeBatch(base);
      lote.set(doc(base, 'perfiles', id, 'solicitudes', user.uid), { enviada: Date.now() });
      lote.set(doc(base, 'perfiles', user.uid, 'enviadas', id), { enviada: Date.now() });
      await lote.commit();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: mensajeError(e) };
    }
  }

  async respondFriendRequest(
    id: string,
    aceptar: boolean,
  ): Promise<{ ok: boolean; error?: string }> {
    const base = db();
    const user = auth()?.currentUser;
    if (!base || !user) return { ok: false, error: 'Inicia sesión para responder.' };

    try {
      const lote = writeBatch(base);
      if (aceptar) {
        const ahora = Date.now();
        // El orden importa: la regla deja escribir en la lista del otro solo
        // mientras exista la solicitud. Se borra al final, en el mismo lote.
        lote.set(doc(base, 'perfiles', id, 'amigos', user.uid), { desde: ahora });
        lote.set(doc(base, 'perfiles', user.uid, 'amigos', id), { desde: ahora });
        lote.delete(doc(base, 'perfiles', user.uid, 'solicitudes', id));
        lote.delete(doc(base, 'perfiles', id, 'enviadas', user.uid));
      } else {
        lote.delete(doc(base, 'perfiles', user.uid, 'solicitudes', id));
        lote.delete(doc(base, 'perfiles', id, 'enviadas', user.uid));
      }
      await lote.commit();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: mensajeError(e) };
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.session, this.connected);
  }

  private notifySocial(): void {
    for (const listener of this.socialListeners) listener(this.socialSnapshot);
  }
}

export const accountClient = new CuentaSocial();
