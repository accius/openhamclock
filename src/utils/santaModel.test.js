import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { prepareSantaTemplate, SANTA_LIGHT_LAYER, SANTA_MODEL_URL } from './santaModel.js';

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
});
