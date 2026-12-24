import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  compactSantaTeam,
  frameSantaProfileCamera,
  orientSantaOnGlobe,
  prepareSantaTemplate,
  SANTA_LIGHT_LAYER,
  SANTA_MODEL_URL,
  SANTA_TEAM_SPREAD,
  SANTA_THREE_QUARTER_PITCH,
  SANTA_THREE_QUARTER_ROLL,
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

  it('presents a three-quarter view toward the camera while keeping the nose on the track', () => {
    const sleigh = new THREE.Group();
    const position = new THREE.Vector3(0, 0, 1.05);
    const forward = new THREE.Vector3(1, 0, 0);
    const radialUp = new THREE.Vector3(0, 0, 1);
    const camera = new THREE.Vector3(0, 0, 3.2);
    const cameraUp = new THREE.Vector3(0, 1, 0);
    orientSantaOnGlobe(sleigh, position, forward, radialUp, camera, cameraUp);

    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(sleigh.quaternion);
    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(sleigh.quaternion);
    const toCam = camera.clone().sub(position).normalize();
    expect(nose.dot(forward)).toBeGreaterThan(0.99);
    // A straight-down camera must see the flank, not the reindeer's back.
    expect(Math.abs(modelUp.dot(toCam))).toBeLessThan(0.35);
    const modelRight = new THREE.Vector3(1, 0, 0).applyQuaternion(sleigh.quaternion);
    expect(Math.abs(modelRight.dot(toCam))).toBeGreaterThan(0.9);
    expect(SANTA_THREE_QUARTER_ROLL).toBeCloseTo((74 * Math.PI) / 180, 5);
    expect(SANTA_THREE_QUARTER_PITCH).toBe(0);
  });

  it('rolls the follow camera so the track runs across the screen', () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 3);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    const sleigh = new THREE.Vector3(0, 0, 1.05);
    const forward = new THREE.Vector3(0, 1, 0);
    expect(frameSantaProfileCamera(camera, null, sleigh, forward)).toBe(true);

    const nose = sleigh.clone().add(forward).project(camera);
    const tail = sleigh.clone().project(camera);
    // Screen-space heading is horizontal, and Santa stays in front of the camera.
    expect(Math.abs(nose.y - tail.y)).toBeLessThan(0.05);
    expect(Math.abs(nose.x - tail.x)).toBeGreaterThan(0.05);
    expect(camera.position.length()).toBeCloseTo(3, 5);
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
    expect(SANTA_TEAM_SPREAD).toBeCloseTo(1.65, 5);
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
