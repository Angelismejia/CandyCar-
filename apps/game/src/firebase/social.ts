/**
 * Amigos, seguidores y chat sobre Cloud Firestore.
 *
 * Dos relaciones distintas a propósito, porque sirven para cosas distintas:
 *
 * - **Seguir** es unilateral y no pide permiso. Sigues a alguien para ver qué
 *   tal le va; esa persona no tiene que hacer nada.
 * - **Amistad** es mutua y hay que aceptarla. Y **solo los amigos pueden
 *   escribirse**: eso no es una comprobación de la interfaz, está metido en
 *   las reglas de seguridad, así que no se puede saltar ni aunque alguien
 *   llame a Firestore por su cuenta.
 *
 * El chat usa `onSnapshot`, que mantiene una conexión viva con Firestore y
 * avisa en cuanto llega un mensaje. Eso tiene una ventaja concreta en este
 * proyecto: el chat funciona aunque el servidor de carreras esté dormido,
 * porque no pasa por él.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { LIMITES } from '@candy-car/shared';
import { db } from './config.js';
import { leerPerfil, type PerfilNube, type Resultado } from './cuenta.js';

export interface ResumenPerfil {
  uid: string;
  usuario: string;
  nombre: string;
  avatar: string | null;
  personaje: string;
}

export interface MensajeChat {
  id: string;
  autor: string;
  texto: string;
  enviado: number;
}

export type EstadoAmistad = 'ninguna' | 'pendiente-enviada' | 'pendiente-recibida' | 'amigos';

/** Identificador estable de una conversación entre dos personas. */
export function idChat(a: string, b: string): string {
  return [a, b].sort().join('_');
}

function resumen(p: PerfilNube): ResumenPerfil {
  return {
    uid: p.uid,
    usuario: p.usuario,
    nombre: p.nombre,
    avatar: p.avatar,
    personaje: p.personaje,
  };
}

// ---------------------------------------------------------------------------
// Buscar
// ---------------------------------------------------------------------------

/**
 * Busca por nombre de usuario.
 *
 * Firestore no sabe buscar «contiene», solo «empieza por». El truco del
 * `` es el estándar: es el último carácter del rango, así que el rango
 * [texto, texto+] abarca todo lo que empieza por ese texto.
 */
export async function buscarJugadores(texto: string, tope = 10): Promise<ResumenPerfil[]> {
  const base = db();
  const limpio = texto.trim().toLowerCase();
  if (!base || limpio.length < 2) return [];

  const consulta = query(
    collection(base, 'perfiles'),
    where('usuarioMinus', '>=', limpio),
    where('usuarioMinus', '<=', `${limpio}`),
    limit(tope),
  );
  const resultado = await getDocs(consulta);
  return resultado.docs.map((d) => resumen(d.data() as PerfilNube));
}

// ---------------------------------------------------------------------------
// Seguir
// ---------------------------------------------------------------------------

export async function seguir(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false, error: 'Sin conexión con las cuentas.' };
  if (yo === otro) return { ok: false, error: 'No puedes seguirte a ti mismo.' };

  try {
    // Las dos caras de la relación se escriben juntas: o constan las dos o
    // ninguna. Si solo se escribiera una, un perfil diría que te sigue y el
    // otro no, y no habría forma de saber cuál miente.
    const lote = writeBatch(base);
    lote.set(doc(base, 'perfiles', yo, 'siguiendo', otro), { desde: serverTimestamp() });
    lote.set(doc(base, 'perfiles', otro, 'seguidores', yo), { desde: serverTimestamp() });
    await lote.commit();
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo seguir a esa persona.' };
  }
}

export async function dejarDeSeguir(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false };
  try {
    const lote = writeBatch(base);
    lote.delete(doc(base, 'perfiles', yo, 'siguiendo', otro));
    lote.delete(doc(base, 'perfiles', otro, 'seguidores', yo));
    await lote.commit();
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo dejar de seguir.' };
  }
}

async function idsDe(uid: string, sub: 'siguiendo' | 'seguidores' | 'amigos'): Promise<string[]> {
  const base = db();
  if (!base) return [];
  const resultado = await getDocs(collection(base, 'perfiles', uid, sub));
  return resultado.docs.map((d) => d.id);
}

export const listaSiguiendo = (uid: string): Promise<string[]> => idsDe(uid, 'siguiendo');
export const listaSeguidores = (uid: string): Promise<string[]> => idsDe(uid, 'seguidores');
export const listaAmigos = (uid: string): Promise<string[]> => idsDe(uid, 'amigos');

/** Convierte una lista de uid en perfiles, saltándose los que ya no existan. */
export async function perfilesDe(uids: string[]): Promise<ResumenPerfil[]> {
  const perfiles = await Promise.all(uids.map((id) => leerPerfil(id)));
  return perfiles.filter((p): p is PerfilNube => p !== null).map(resumen);
}

// ---------------------------------------------------------------------------
// Amistad
// ---------------------------------------------------------------------------

export async function estadoAmistad(yo: string, otro: string): Promise<EstadoAmistad> {
  const base = db();
  if (!base) return 'ninguna';

  const [amigo, recibida, enviada] = await Promise.all([
    getDoc(doc(base, 'perfiles', yo, 'amigos', otro)),
    getDoc(doc(base, 'perfiles', yo, 'solicitudes', otro)),
    getDoc(doc(base, 'perfiles', otro, 'solicitudes', yo)),
  ]);

  if (amigo.exists()) return 'amigos';
  if (recibida.exists()) return 'pendiente-recibida';
  if (enviada.exists()) return 'pendiente-enviada';
  return 'ninguna';
}

export async function pedirAmistad(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false, error: 'Sin conexión con las cuentas.' };
  if (yo === otro) return { ok: false, error: 'No puedes mandarte una solicitud a ti mismo.' };

  // Si esa persona ya te la había enviado, pedirla equivale a aceptarla: es
  // lo que espera cualquiera cuyas solicitudes se cruzan.
  if ((await estadoAmistad(yo, otro)) === 'pendiente-recibida') {
    return aceptarAmistad(yo, otro);
  }

  try {
    await setDoc(doc(base, 'perfiles', otro, 'solicitudes', yo), {
      enviada: serverTimestamp(),
    });
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo enviar la solicitud.' };
  }
}

export async function aceptarAmistad(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false };
  try {
    const lote = writeBatch(base);
    lote.set(doc(base, 'perfiles', yo, 'amigos', otro), { desde: serverTimestamp() });
    lote.set(doc(base, 'perfiles', otro, 'amigos', yo), { desde: serverTimestamp() });
    // La solicitud se borra en el mismo lote. Las reglas se evalúan contra el
    // estado anterior, así que la que autoriza el alta sigue viéndola.
    lote.delete(doc(base, 'perfiles', yo, 'solicitudes', otro));
    await lote.commit();
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo aceptar la solicitud.' };
  }
}

export async function rechazarAmistad(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false };
  try {
    await deleteDoc(doc(base, 'perfiles', yo, 'solicitudes', otro));
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo rechazar la solicitud.' };
  }
}

export async function quitarAmigo(yo: string, otro: string): Promise<Resultado> {
  const base = db();
  if (!base) return { ok: false };
  try {
    const lote = writeBatch(base);
    lote.delete(doc(base, 'perfiles', yo, 'amigos', otro));
    lote.delete(doc(base, 'perfiles', otro, 'amigos', yo));
    await lote.commit();
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo quitar de amigos.' };
  }
}

export async function solicitudesPendientes(yo: string): Promise<ResumenPerfil[]> {
  const base = db();
  if (!base) return [];
  const resultado = await getDocs(collection(base, 'perfiles', yo, 'solicitudes'));
  return perfilesDe(resultado.docs.map((d) => d.id));
}

/** Avisa en cuanto cambian las solicitudes, sin tener que preguntar. */
export function observarSolicitudes(yo: string, cb: (ids: string[]) => void): Unsubscribe {
  const base = db();
  if (!base) return () => undefined;
  return onSnapshot(collection(base, 'perfiles', yo, 'solicitudes'), (instantanea) => {
    cb(instantanea.docs.map((d) => d.id));
  });
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export async function enviarMensaje(
  yo: string,
  otro: string,
  texto: string,
): Promise<Resultado<MensajeChat>> {
  const base = db();
  if (!base) return { ok: false, error: 'Sin conexión con las cuentas.' };

  const limpio = limpiarTexto(texto);
  if (!limpio) return { ok: false, error: 'El mensaje está vacío.' };

  const chat = idChat(yo, otro);
  try {
    // El documento del chat guarda quiénes son los miembros; de ahí sacan las
    // reglas quién puede leer y escribir.
    // El documento de la conversacion guarda ademas un adelanto del ultimo
    // mensaje. Sin el, pintar la lista de amigos con «de que iba esto»
    // obligaria a leerse los mensajes de cada conversacion; asi es una
    // lectura por amigo y ya.
    await setDoc(
      doc(base, 'chats', chat),
      {
        miembros: [yo, otro].sort(),
        actualizado: serverTimestamp(),
        ultimoTexto: limpio.slice(0, 80),
        ultimoAutor: yo,
        ultimoEnviado: Date.now(),
      },
      { merge: true },
    );

    const ref = doc(collection(base, 'chats', chat, 'mensajes'));
    const mensaje = { autor: yo, texto: limpio, enviado: Date.now() };
    await setDoc(ref, { ...mensaje, creado: serverTimestamp() });
    return { ok: true, dato: { id: ref.id, ...mensaje } };
  } catch {
    return {
      ok: false,
      error: 'No se pudo enviar. Recuerda que solo puedes escribir a tus amigos.',
    };
  }
}

/**
 * Escucha una conversación en vivo.
 * Se piden los últimos mensajes en orden descendente y se les da la vuelta:
 * es la forma de quedarse con los últimos sin leerse el historial entero.
 */
export function observarChat(
  yo: string,
  otro: string,
  cb: (mensajes: MensajeChat[]) => void,
): Unsubscribe {
  const base = db();
  if (!base) return () => undefined;

  const consulta = query(
    collection(base, 'chats', idChat(yo, otro), 'mensajes'),
    orderBy('enviado', 'desc'),
    limit(80),
  );
  return onSnapshot(consulta, (instantanea) => {
    const mensajes = instantanea.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MensajeChat, 'id'>) }))
      .reverse();
    cb(mensajes);
  });
}

function limpiarTexto(texto: unknown): string {
  if (typeof texto !== 'string') return '';
  return texto
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, LIMITES.mensajeMax);
}
