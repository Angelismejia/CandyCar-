/**
 * Lo que se ve de las cajas, mentas de energía y obstáculos.
 *
 * Las cajas y las mentas son muchas (unas 24 cajas y 78 mentas por
 * circuito), así que se dibujan con `InstancedMesh`: una sola orden de dibujo
 * para todas. Con mallas sueltas serían más de cien órdenes por frame solo
 * para decoración, y eso se nota en un portátil.
 *
 * Para esconder una que ya se han llevado no se borra nada: se le pone escala
 * cero. Borrar y recrear instancias cada vez que alguien recoge una menta sería
 * mucho más caro que una multiplicación.
 */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { CajaObjeto, Moneda } from '@candy-car/physics';

const EJE_CARA_MENTA = new THREE.Vector3(0, 0, 1);
const MINT_MODEL_URL = '/models/menta_candy_car.glb';
let peppermintModel: Promise<GLTF> | null = null;

function loadPeppermintModel(): Promise<GLTF> {
  if (!peppermintModel) {
    peppermintModel = new GLTFLoader().loadAsync(MINT_MODEL_URL).catch((error: unknown) => {
      peppermintModel = null;
      throw error;
    });
  }
  return peppermintModel;
}

export class PickupsVisual {
  readonly group = new THREE.Group();

  private cajasMesh: THREE.InstancedMesh;
  private envolturasMenta: THREE.InstancedMesh[] = [];
  private monedasMesh: THREE.InstancedMesh;
  private mentaMesh: THREE.InstancedMesh | null = null;
  private destellosMenta: THREE.InstancedMesh;
  private mentaGeometry: THREE.BufferGeometry | null = null;
  private mentaMaterial: THREE.Material | null = null;
  private disposed = false;
  /** Obstáculos: son pocos y van y vienen, así que aquí sí van sueltos. */
  private peligrosGroup = new THREE.Group();
  private peligrosVivos = new Map<number, THREE.Mesh>();

  private recursos: { dispose: () => void }[] = [];
  private dummy = new THREE.Object3D();
  private geoMancha: THREE.CircleGeometry;
  private matMancha: THREE.MeshStandardMaterial;

  constructor(
    private cajas: CajaObjeto[],
    private monedas: Moneda[],
  ) {
    const guardar = <T extends { dispose: () => void }>(x: T): T => {
      this.recursos.push(x);
      return x;
    };

    // --- Cajas de objeto: cubo brillante con interrogación ---
    const geoMenta = guardar(new THREE.SphereGeometry(0.72, 24, 16));
    geoMenta.scale(1.08, 0.76, 0.76);
    const dibujoMenta = document.createElement('canvas');
    dibujoMenta.width = dibujoMenta.height = 256;
    const ctxMenta = dibujoMenta.getContext('2d')!;
    ctxMenta.fillStyle = '#fff9e9';
    ctxMenta.fillRect(0, 0, 256, 256);
    ctxMenta.save();
    ctxMenta.translate(128, 128);
    ctxMenta.rotate(-Math.PI / 4);
    for (let x = -320; x < 320; x += 64) {
      ctxMenta.fillStyle = '#a7e8b8';
      ctxMenta.fillRect(x, -260, 27, 520);
      ctxMenta.fillStyle = '#d4f5d9';
      ctxMenta.fillRect(x + 27, -260, 8, 520);
    }
    ctxMenta.restore();
    const texturaMenta = guardar(new THREE.CanvasTexture(dibujoMenta));
    texturaMenta.colorSpace = THREE.SRGBColorSpace;
    const matMenta = guardar(
      new THREE.MeshStandardMaterial({
        map: texturaMenta,
        color: '#ffffff',
        emissive: new THREE.Color('#a8e9ba'),
        emissiveIntensity: 0.08,
        roughness: 0.3,
      }),
    );
    this.cajasMesh = new THREE.InstancedMesh(geoMenta, matMenta, Math.max(cajas.length, 1));
    this.cajasMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cajasMesh.frustumCulled = false;
    this.group.add(this.cajasMesh);

    const matEnvoltura = guardar(
      new THREE.MeshStandardMaterial({
        color: '#b9f0c8',
        roughness: 0.28,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: true,
      }),
    );
    const cantidadMentas = Math.max(cajas.length, 1);
    const geosPuntas = [
      new THREE.ConeGeometry(0.48, 0.84, 8, 1).rotateZ(Math.PI / 2).translate(-0.92, 0, 0),
      new THREE.ConeGeometry(0.48, 0.84, 8, 1).rotateZ(-Math.PI / 2).translate(0.92, 0, 0),
    ];
    for (const geoPunta of geosPuntas) {
      guardar(geoPunta);
      const punta = new THREE.InstancedMesh(geoPunta, matEnvoltura, cantidadMentas);
      punta.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      punta.frustumCulled = false;
      this.envolturasMenta.push(punta);
      this.group.add(punta);
    }

    // --- Reserva sin textura: se oculta si carga el GLB de menta ---
    const geoMoneda = guardar(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 16));
    const matMoneda = guardar(
      new THREE.MeshStandardMaterial({
        color: '#ffd166',
        emissive: new THREE.Color('#ffb703'),
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.8,
      }),
    );
    this.monedasMesh = new THREE.InstancedMesh(
      geoMoneda,
      matMoneda,
      Math.max(monedas.length, 1),
    );
    this.monedasMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.monedasMesh.frustumCulled = false;
    this.group.add(this.monedasMesh);

    // Destellos muy pequeños en una sola tanda de dibujo; se activan cuando
    // termina de cargar el modelo GLB. No añaden luces por objeto en móviles.
    const brilloGeo = guardar(new THREE.OctahedronGeometry(0.075, 0));
    const brilloMat = guardar(
      new THREE.MeshBasicMaterial({ color: '#f4fff7', toneMapped: false }),
    );
    this.destellosMenta = new THREE.InstancedMesh(
      brilloGeo,
      brilloMat,
      Math.max(monedas.length * 2, 1),
    );
    this.destellosMenta.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.destellosMenta.frustumCulled = false;
    this.destellosMenta.visible = false;
    this.group.add(this.destellosMenta);

    // --- Obstáculos ---
    this.geoMancha = guardar(new THREE.CircleGeometry(5.5, 24));
    this.matMancha = guardar(
      new THREE.MeshStandardMaterial({
        color: '#5a3020',
        roughness: 0.25,
        metalness: 0.05,
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.group.add(this.peligrosGroup);

    void this.installPeppermintModel();
  }

  private async installPeppermintModel(): Promise<void> {
    try {
      const gltf = await loadPeppermintModel();
      if (this.disposed) return;

      const source = new THREE.Box3().setFromObject(gltf.scene);
      const size = source.getSize(new THREE.Vector3());
      const center = source.getCenter(new THREE.Vector3());
      const largest = Math.max(size.x, size.y, size.z) || 1;
      const scale = 1.55 / largest;
      let meshSource: THREE.Mesh | null = null;
      gltf.scene.traverse((object) => {
        if (meshSource || !(object instanceof THREE.Mesh)) return;
        meshSource = object;
      });
      if (!meshSource) return;

      const sourceMesh = meshSource as THREE.Mesh;
      const geometry = sourceMesh.geometry.clone();
      gltf.scene.updateMatrixWorld(true);
      geometry.applyMatrix4(sourceMesh.matrixWorld);
      geometry.translate(-center.x, -center.y, -center.z);
      // El modelo es una menta plana en XZ. La ponemos vertical, mirando al
      // kart, para reconocer la espiral incluso a velocidad alta.
      geometry.rotateX(-Math.PI / 2);
      geometry.scale(scale, scale, scale);
      geometry.computeBoundingSphere();

      const original = Array.isArray(sourceMesh.material)
        ? sourceMesh.material[0]
        : sourceMesh.material;
      const material = original.clone();
      if (material instanceof THREE.MeshStandardMaterial) {
        material.roughness = 0.2;
        material.metalness = 0.015;
        material.envMapIntensity = 1.25;
        material.needsUpdate = true;
      }

      const batch = new THREE.InstancedMesh(
        geometry,
        material,
        Math.max(this.monedas.length, 1),
      );
      batch.name = 'mentas-de-energia-glb';
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.frustumCulled = false;
      batch.castShadow = true;
      batch.receiveShadow = true;
      this.mentaGeometry = geometry;
      this.mentaMaterial = material;
      this.mentaMesh = batch;
      this.group.add(batch);
      this.monedasMesh.visible = false;
      this.destellosMenta.visible = true;
    } catch (error) {
      console.warn('No se pudo cargar la menta GLB; se conserva el visual de reserva.', error);
    }
  }

  /**
   * Sincroniza lo que se ve con el estado de la simulación.
   * `tiempo` es el reloj de la simulación, el mismo que usan las recargas.
   */
  update(
    tiempo: number,
    peligros: {
      id: number;
      tipo: 'mancha';
      x: number;
      y: number;
      z: number;
      /** Solo en local: online el servidor los quita de la lista. */
      muereEn?: number;
    }[],
    ocultasPorRed?: { cajas: Set<number>; monedas: Set<number> },
  ): void {
    // --- Cajas: giran y flotan; las recogidas desaparecen ---
    for (let i = 0; i < this.cajas.length; i++) {
      const caja = this.cajas[i]!;
      // Online manda el servidor qué está recogido; en local, el reloj propio.
      const disponible = ocultasPorRed
        ? !ocultasPorRed.cajas.has(i)
        : caja.disponibleEn <= tiempo;
      this.dummy.position.set(caja.x, caja.y + 1.5, caja.z);
      this.dummy.rotation.set(
        Math.sin(tiempo * 1.7 + i) * 0.08,
        tiempo * 1.4 + i * 0.7,
        Math.cos(tiempo * 1.4 + i) * 0.08,
      );
      if (disponible) {
        const latido = 1 + Math.sin(tiempo * 3 + i) * 0.06;
        this.dummy.scale.setScalar(latido);
        this.dummy.position.y += Math.sin(tiempo * 2 + i) * 0.18;
      } else {
        this.dummy.scale.setScalar(0);
      }
      this.dummy.updateMatrix();
      this.cajasMesh.setMatrixAt(i, this.dummy.matrix);
      for (const punta of this.envolturasMenta) punta.setMatrixAt(i, this.dummy.matrix);
    }
    this.cajasMesh.instanceMatrix.needsUpdate = true;
    for (const punta of this.envolturasMenta) punta.instanceMatrix.needsUpdate = true;

    // --- Mentas de energía: flotan y giran sobre su cara ---
    for (let i = 0; i < this.monedas.length; i++) {
      const moneda = this.monedas[i]!;
      const disponible = ocultasPorRed
        ? !ocultasPorRed.monedas.has(i)
        : moneda.disponibleEn <= tiempo;
      const bob = Math.sin(tiempo * 2.4 + i * 0.8) * 0.13;
      this.dummy.position.set(moneda.x, moneda.y + 1.2 + bob, moneda.z);
      // La cara vertical gira sobre su normal; su movimiento sigue siendo
      // puramente visual y conserva intactas las posiciones de colisión.
      this.dummy.quaternion.setFromAxisAngle(EJE_CARA_MENTA, tiempo * 1.65 + i * 0.7);
      this.dummy.scale.setScalar(disponible ? 1 : 0);
      this.dummy.updateMatrix();
      this.monedasMesh.setMatrixAt(i, this.dummy.matrix);
      this.mentaMesh?.setMatrixAt(i, this.dummy.matrix);

      for (let sparkle = 0; sparkle < 2; sparkle++) {
        const phase = tiempo * (sparkle ? -1.4 : 1.8) + i * 2.17 + sparkle * Math.PI;
        const angle = phase;
        this.dummy.position.set(
          moneda.x + Math.cos(angle) * 0.72,
          moneda.y + 1.2 + bob + Math.sin(phase * 1.2) * 0.3,
          moneda.z + Math.sin(angle) * 0.38,
        );
        this.dummy.rotation.set(phase * 0.5, phase, phase * 0.7);
        const glint = disponible ? 0.7 + (Math.sin(phase * 2) + 1) * 0.35 : 0;
        this.dummy.scale.setScalar(glint);
        this.dummy.updateMatrix();
        this.destellosMenta.setMatrixAt(i * 2 + sparkle, this.dummy.matrix);
      }
    }
    this.monedasMesh.instanceMatrix.needsUpdate = true;
    if (this.mentaMesh) this.mentaMesh.instanceMatrix.needsUpdate = true;
    this.destellosMenta.instanceMatrix.needsUpdate = true;

    // --- Obstáculos: aparecen y desaparecen, así que se crean y se quitan ---
    const vistos = new Set<number>();
    for (const p of peligros) {
      vistos.add(p.id);
      let malla = this.peligrosVivos.get(p.id);
      if (!malla) {
        malla = new THREE.Mesh(this.geoMancha, this.matMancha);
        malla.rotation.x = -Math.PI / 2;
        malla.position.set(p.x, p.y + 0.07, p.z);
        this.peligrosGroup.add(malla);
        this.peligrosVivos.set(p.id, malla);
      }
      // Parpadea el último segundo: avisa de que se va a esfumar.
      // Online no sabemos cuándo caduca (el servidor lo quita de la lista),
      // así que simplemente se ve.
      const restante = p.muereEn === undefined ? Infinity : p.muereEn - tiempo;
      malla.visible = restante > 1 || Math.sin(tiempo * 18) > 0;
    }

    for (const [id, malla] of this.peligrosVivos) {
      if (!vistos.has(id)) {
        malla.removeFromParent();
        this.peligrosVivos.delete(id);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const malla of this.peligrosVivos.values()) malla.removeFromParent();
    this.peligrosVivos.clear();
    this.cajasMesh.dispose();
    this.monedasMesh.dispose();
    this.mentaMesh?.dispose();
    this.mentaGeometry?.dispose();
    this.mentaMaterial?.dispose();
    this.destellosMenta.dispose();
    for (const r of this.recursos) r.dispose();
    this.group.removeFromParent();
  }
}
