import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  compactSantaTeam,
  keepSantaClearAndVisible,
  liftSantaClearOfGlobe,
  orientSantaOnGlobe,
  santaOffscreenFraction,
  prepareSantaTemplate,
  SANTA_GLOBE_CLEARANCE,
  SANTA_LIGHT_LAYER,
  SANTA_MAX_WORLD_LENGTH,
  SANTA_MODEL_URL,
  SANTA_TEAM_SPREAD,
  santaHiddenVertexCount,
  santaMinGlobeRadius,
} from './santaModel.js';

function readGlbJson(filePath) {
  const buf = readFileSync(filePath);
  expect(buf.toString('utf8', 0, 4)).toBe('glTF');
  const jsonLen = buf.readUInt32LE(12);
  return { bytes: buf.length, json: JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) };
}

describe('santa globe model', () => {
  it('loads the owner GLB from the public models path', () => {
    expect(SANTA_MODEL_URL).toBe('/models/santa-nine.glb');
    expect(SANTA_LIGHT_LAYER).toBe(1);
    const asset = path.resolve('public/models/santa-nine.glb');
    expect(existsSync(asset)).toBe(true);
    expect(statSync(asset).size).toBeGreaterThan(500_000);
    expect(statSync(asset).size).toBeLessThan(6_000_000);
  });

  it('keeps named reindeer, Rudolph’s nose, and emissive strength after compression', () => {
    const { json } = readGlbJson(path.resolve('public/models/santa-nine.glb'));
    const names = (json.nodes || []).map((n) => n.name);
    for (const name of ['Donner', 'Blitzen', 'Cupid', 'Comet', 'Vixen', 'Prancer', 'Dancer', 'Dasher', 'Rudolph']) {
      expect(names).toContain(name);
    }
    expect(names).toContain('Rudolph | red nose');
    expect(json.extensionsUsed).toEqual(expect.arrayContaining(['KHR_materials_emissive_strength']));
    expect(json.extensionsRequired).toEqual(expect.arrayContaining(['EXT_meshopt_compression', 'EXT_texture_webp']));
    const nose = (json.materials || []).find((m) => /nose/i.test(m.name || ''));
    expect(nose?.emissiveFactor?.[0]).toBeGreaterThan(0.5);
    expect(nose?.extensions?.KHR_materials_emissive_strength?.emissiveStrength).toBeGreaterThan(1);
  });

  it('rotates a +X-facing team so Rudolph sits on +Z and the longest side is 1', () => {
    const root = new THREE.Group();
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    nose.name = 'Rudolph | red nose';
    nose.position.set(0.9, 0, 0);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    tail.position.set(-0.9, 0, 0);
    root.add(nose, tail);

    const template = prepareSantaTemplate(root);
    expect(template).toBeTruthy();
    template.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(template);
    const size = new THREE.Vector3();
    box.getSize(size);
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(1, 5);

    const world = new THREE.Vector3();
    template.getObjectByName('Rudolph | red nose').getWorldPosition(world);
    expect(world.z).toBeGreaterThan(0.3);
    expect(Math.abs(world.x)).toBeLessThan(0.15);
  });

  it('shows a top view with the nose on the track and the back toward the surface normal', () => {
    const sleigh = new THREE.Group();
    const position = new THREE.Vector3(0, 0, 1.08);
    const forward = new THREE.Vector3(0, 1, 0);
    const radialUp = new THREE.Vector3(0, 0, 1);

    orientSantaOnGlobe(sleigh, position, forward, radialUp);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(sleigh.quaternion);
    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(sleigh.quaternion);
    // Northbound on this patch of the globe: nose follows the track, and a
    // camera looking down the surface normal sees the top of the team.
    expect(nose.y).toBeGreaterThan(0.99);
    expect(modelUp.z).toBeGreaterThan(0.99);
    expect(Math.abs(nose.z)).toBeLessThan(0.05);
    expect(Math.abs(modelUp.x)).toBeLessThan(0.05);

    const west = new THREE.Vector3(-1, 0, 0);
    orientSantaOnGlobe(sleigh, position, west, radialUp);
    const westNose = new THREE.Vector3(0, 0, 1).applyQuaternion(sleigh.quaternion);
    const westUp = new THREE.Vector3(0, 1, 0).applyQuaternion(sleigh.quaternion);
    expect(westNose.x).toBeLessThan(-0.99);
    expect(westUp.z).toBeGreaterThan(0.99);

    expect(SANTA_TEAM_SPREAD).toBeCloseTo(0.4, 5);
    expect(SANTA_MAX_WORLD_LENGTH).toBeGreaterThan(0.2);
    expect(SANTA_MAX_WORLD_LENGTH).toBeLessThan(0.5);
  });

  it('keeps the cached sleigh vertices aligned after the team is scaled and turned', () => {
    const sleigh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.4), new THREE.MeshBasicMaterial());
    body.position.set(0, -0.08, 0);
    sleigh.add(body);
    sleigh.position.set(0, 0, 1.2);
    sleigh.scale.setScalar(1);
    const before = santaMinGlobeRadius(sleigh);

    sleigh.scale.setScalar(0.5);
    sleigh.rotation.y = Math.PI / 2;
    sleigh.position.set(0, 0, 1.05);
    const after = santaMinGlobeRadius(sleigh);
    expect(after).toBeLessThan(before);
    expect(after).toBeGreaterThan(1);
    expect(after).toBeLessThan(1.05);
  });

  it('lifts a team that dips through the globe until every vertex clears the surface', () => {
    const sleigh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.4), new THREE.MeshBasicMaterial());
    sleigh.add(body);
    const radialUp = new THREE.Vector3(0, 0, 1);
    sleigh.position.set(0, 0, 1.02);
    orientSantaOnGlobe(sleigh, sleigh.position, new THREE.Vector3(1, 0, 0), radialUp);
    expect(santaMinGlobeRadius(sleigh)).toBeLessThan(1);

    liftSantaClearOfGlobe(sleigh, radialUp, 1, SANTA_GLOBE_CLEARANCE);
    expect(santaMinGlobeRadius(sleigh)).toBeGreaterThanOrEqual(1 + SANTA_GLOBE_CLEARANCE - 1e-6);
  });

  it('lifts a limb-side team until the globe no longer hides the sleigh or reindeer', () => {
    const sleigh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.36), new THREE.MeshBasicMaterial());
    sleigh.add(body);
    const radialUp = new THREE.Vector3(1, 0, 0);
    // Outside the sphere, but the far end of the team sits behind the limb.
    sleigh.position.set(1.06, 0, -0.08);
    sleigh.quaternion.identity();

    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 3.2);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    expect(santaMinGlobeRadius(sleigh)).toBeGreaterThan(1);
    expect(santaHiddenVertexCount(sleigh, camera.position, 1)).toBeGreaterThan(0);

    liftSantaClearOfGlobe(sleigh, radialUp, 1, SANTA_GLOBE_CLEARANCE, camera);
    expect(santaHiddenVertexCount(sleigh, camera.position, 1)).toBe(0);
    expect(santaMinGlobeRadius(sleigh)).toBeGreaterThanOrEqual(1 + SANTA_GLOBE_CLEARANCE - 1e-6);
  });

  it('shrinks a limb-side team that a clearance lift would push out of frame', () => {
    const sleigh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1), new THREE.MeshBasicMaterial());
    sleigh.add(body);
    sleigh.scale.setScalar(0.5);
    const radialUp = new THREE.Vector3(1, 0, 0);
    const base = new THREE.Vector3(1.08, 0, 0);
    sleigh.position.copy(base);
    sleigh.quaternion.identity();

    const camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 40);
    camera.position.set(0, 0, 2.2);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    liftSantaClearOfGlobe(sleigh, radialUp, 1, SANTA_GLOBE_CLEARANCE, camera);
    const liftedOffscreen = santaOffscreenFraction(sleigh, camera);
    expect(liftedOffscreen).toBeGreaterThan(0.2);

    sleigh.scale.setScalar(0.5);
    sleigh.position.copy(base);
    keepSantaClearAndVisible(sleigh, base, radialUp, camera, 1, SANTA_GLOBE_CLEARANCE);
    expect(santaHiddenVertexCount(sleigh, camera.position, 1)).toBe(0);
    expect(santaOffscreenFraction(sleigh, camera)).toBeLessThan(liftedOffscreen);
    expect(santaMinGlobeRadius(sleigh)).toBeGreaterThanOrEqual(1 + SANTA_GLOBE_CLEARANCE - 1e-6);
  });

  it('leaves a team on the far side of the globe behind the limb', () => {
    const sleigh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.08), new THREE.MeshBasicMaterial());
    sleigh.add(body);
    const radialUp = new THREE.Vector3(0, 0, -1);
    sleigh.position.set(0, 0, -1.08);

    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 3.2);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    const before = sleigh.position.length();
    liftSantaClearOfGlobe(sleigh, radialUp, 1, SANTA_GLOBE_CLEARANCE, camera);
    expect(sleigh.position.length()).toBeCloseTo(before, 5);
    expect(santaHiddenVertexCount(sleigh, camera.position, 1)).toBeGreaterThan(0);
  });

  it('scales the paired reindeer and harness sideways without collapsing the pairs', () => {
    const root = new THREE.Group();
    const donner = new THREE.Object3D();
    donner.name = 'Donner';
    donner.position.set(0.08, 0, -0.2);
    const blitzen = new THREE.Object3D();
    blitzen.name = 'Blitzen';
    blitzen.position.set(0.08, 0, 0.2);
    const harness = new THREE.Object3D();
    harness.name = 'Harness_|_gold_traces,_brass_rivets_and_leather_reins';
    harness.scale.set(0.7, 0.7, 0.7);
    root.add(donner, blitzen, harness);

    compactSantaTeam(root, 0.5);
    expect(donner.position.z).toBeCloseTo(-0.1, 5);
    expect(blitzen.position.z).toBeCloseTo(0.1, 5);
    expect(harness.scale.z).toBeCloseTo(0.35, 5);
    expect(harness.scale.x).toBeCloseTo(0.7, 5);
    expect(SANTA_TEAM_SPREAD).toBeCloseTo(0.4, 5);
  });

  it('still finds Rudolph’s nose after GLTFLoader sanitizes the node name', () => {
    const root = new THREE.Group();
    const nose = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshStandardMaterial({ emissive: 0x000000 }),
    );
    nose.name = 'Rudolph_|_red_nose';
    nose.position.set(0.9, 0, 0);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    tail.position.set(-0.9, 0, 0);
    root.add(nose, tail);

    const template = prepareSantaTemplate(root);
    const found = template.getObjectByName('Rudolph_|_red_nose');
    expect(found).toBeTruthy();
    expect(found.children.some((child) => child.isPointLight)).toBe(true);
    expect(found.material.emissive.r).toBeGreaterThan(0.5);
  });
});
