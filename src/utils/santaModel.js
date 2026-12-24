/**
 * Christmas easter egg: Santa, the sleigh and nine reindeer for the 3D globe.
 *
 * The globe prefers the owner's textured GLB (public/models/santa-nine.glb).
 * Rudolph faces +X in that file; prepareSantaTemplate rotates the team so the
 * nose sits along +Z, matching the Enterprise / procedural convention (up +Y,
 * overall length ~1). A procedural stand-in remains as a fallback if the GLB
 * cannot be fetched or decoded, so a missing model never takes the globe down.
 *
 * The GLB is meshopt-compressed with WebP textures. Loaders already used for
 * the ISS (GLTFLoader + MeshoptDecoder) decode it. Named nodes, including
 * Rudolph's red nose, are preserved.
 */

import * as THREE from 'three';

export const SANTA_MODEL_URL = '/models/santa-nine.glb';
/** Lights for the PBR sleigh live on this layer so they do not wash the satellites. */
export const SANTA_LIGHT_LAYER = 1;
/**
 * Sideways scale for the paired reindeer and harness. The approved team
 * keeps the pairs a little wider than the authored GLB so the bodies stay
 * apart.
 */
export const SANTA_TEAM_SPREAD = 1.65;
/** Keep the lowest runner, hoof and antler outside the globe. */
export const SANTA_GLOBE_CLEARANCE = 0.028;
/**
 * Longest the team may be in globe radii. Screen-constant sizing otherwise
 * grows without bound as the camera pulls back, and the team swallows the
 * continents and sinks through the limb.
 */
export const SANTA_MAX_WORLD_LENGTH = 0.36;
const SANTA_PAIR_REINDEER = ['Donner', 'Blitzen', 'Cupid', 'Comet', 'Vixen', 'Prancer', 'Dancer', 'Dasher'];

const _santaFwd = new THREE.Vector3();
const _santaRadial = new THREE.Vector3();
const _santaRight = new THREE.Vector3();
const _santaUp = new THREE.Vector3();
const _santaBasis = new THREE.Matrix4();
const _santaVertex = new THREE.Vector3();
const _santaLook = new THREE.Vector3();
const _santaScreenRight = new THREE.Vector3();
const _santaScreenUp = new THREE.Vector3();
const _santaCam = new THREE.Vector3();
const _santaNdc = new THREE.Vector3();
const _santaInv = new THREE.Matrix4();

function setSantaBasis(target, right, up, forward) {
  _santaBasis.makeBasis(right, up, forward);
  target.quaternion.setFromRotationMatrix(_santaBasis);
  return target;
}

/**
 * Surface-upright fallback: nose along the track, model up along the
 * surface normal. Used when no camera is available.
 */
function orientSantaUprightOnSurface(target, forward, radialUp) {
  _santaRadial.copy(radialUp);
  if (_santaRadial.lengthSq() < 1e-12) _santaRadial.set(0, 1, 0);
  _santaRadial.normalize();

  _santaFwd.copy(forward);
  if (_santaFwd.lengthSq() < 1e-12) _santaFwd.set(0, 0, 1);
  _santaFwd.addScaledVector(_santaRadial, -_santaFwd.dot(_santaRadial));
  if (_santaFwd.lengthSq() < 1e-12) {
    _santaFwd.set(0, 0, 1).addScaledVector(_santaRadial, -_santaRadial.z);
  }
  if (_santaFwd.lengthSq() < 1e-12) _santaFwd.set(1, 0, 0);
  _santaFwd.normalize();

  _santaRight.crossVectors(_santaRadial, _santaFwd);
  if (_santaRight.lengthSq() < 1e-8) _santaRight.set(1, 0, 0);
  _santaRight.normalize();
  _santaUp.crossVectors(_santaFwd, _santaRight).normalize();
  return setSantaBasis(target, _santaRight, _santaUp, _santaFwd);
}

/**
 * Show the approved side profile on the globe: Santa and the reindeer stay
 * upright in the camera frame, facing left or right with the direction of
 * travel. A north-up camera otherwise stands a northbound team on end and
 * shows only the backs. The same reading as the Flat and Azimuthal marker,
 * which stays horizontal and flips instead of rotating Santa upside down.
 */
export function orientSantaOnGlobe(target, position, forward, radialUp, camera, headingDeg) {
  if (!target || !position || !forward || !radialUp) return target;
  if (!camera) return orientSantaUprightOnSurface(target, forward, radialUp);

  camera.getWorldDirection(_santaLook);
  if (_santaLook.lengthSq() < 1e-12) return orientSantaUprightOnSurface(target, forward, radialUp);

  _santaScreenUp.copy(camera.up);
  if (_santaScreenUp.lengthSq() < 1e-12) _santaScreenUp.set(0, 1, 0);
  _santaScreenUp.normalize();
  _santaScreenRight.crossVectors(_santaLook, _santaScreenUp);
  if (_santaScreenRight.lengthSq() < 1e-8) {
    return orientSantaUprightOnSurface(target, forward, radialUp);
  }
  _santaScreenRight.normalize();
  // Re-orthogonalize screen up so a rolled camera still gets a level profile.
  _santaScreenUp.crossVectors(_santaScreenRight, _santaLook).normalize();

  // Same facing rule as the approved 2D marker: westbound legs face left,
  // every other heading faces right.
  const heading = Number.isFinite(headingDeg) ? headingDeg : 90;
  const faceLeft = Math.sin((heading * Math.PI) / 180) < 0;

  _santaFwd.copy(_santaScreenRight);
  if (faceLeft) _santaFwd.negate();
  _santaUp.copy(_santaScreenUp);
  _santaUp.addScaledVector(_santaFwd, -_santaUp.dot(_santaFwd));
  if (_santaUp.lengthSq() < 1e-8) _santaUp.copy(_santaScreenUp);
  _santaUp.normalize();

  // Local +X = up × forward keeps the nose on the facing direction and the
  // team upright. Either flank is a side profile; do not flip the nose.
  _santaRight.crossVectors(_santaUp, _santaFwd);
  if (_santaRight.lengthSq() < 1e-8) _santaRight.set(1, 0, 0);
  _santaRight.normalize();
  _santaUp.crossVectors(_santaFwd, _santaRight).normalize();

  return setSantaBasis(target, _santaRight, _santaUp, _santaFwd);
}

/**
 * Sleigh-local vertices, cached on the team. Scale, heading and lift change
 * every frame; the mesh itself does not, so clearance checks reuse this list.
 */
function santaLocalPoints(target) {
  const cached = target.userData?.santaLocalPoints;
  if (cached) return cached;
  target.updateMatrixWorld(true);
  _santaInv.copy(target.matrixWorld).invert();
  const pts = [];
  target.traverse((obj) => {
    if ((!obj.isMesh && !obj.isLine) || !obj.geometry?.attributes?.position) return;
    const pos = obj.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      _santaVertex.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld).applyMatrix4(_santaInv);
      pts.push(_santaVertex.x, _santaVertex.y, _santaVertex.z);
    }
  });
  const arr = new Float32Array(pts);
  if (target.userData) target.userData.santaLocalPoints = arr;
  return arr;
}

function forEachSantaVertex(target, visit) {
  target.updateMatrixWorld(true);
  const pts = santaLocalPoints(target);
  const e = target.matrixWorld.elements;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i];
    const y = pts[i + 1];
    const z = pts[i + 2];
    _santaVertex.set(
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
    );
    if (visit(_santaVertex) === false) return;
  }
}

/**
 * Smallest distance from the globe centre to any sleigh-team vertex.
 * Lights and empty groups are ignored.
 */
export function santaMinGlobeRadius(target) {
  if (!target) return Infinity;
  let minR = Infinity;
  forEachSantaVertex(target, (point) => {
    const r = point.length();
    if (r < minR) minR = r;
  });
  return minR;
}

/**
 * True when the globe sits between the camera and `point`.
 * A vertex can be outside the sphere and still disappear behind the limb.
 */
export function santaPointHiddenByGlobe(point, cameraPosition, earthRadius = 1) {
  if (!point || !cameraPosition) return false;
  const dx = point.x - cameraPosition.x;
  const dy = point.y - cameraPosition.y;
  const dz = point.z - cameraPosition.z;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-12) return false;
  const b = 2 * (cameraPosition.x * dx + cameraPosition.y * dy + cameraPosition.z * dz);
  const c =
    cameraPosition.x * cameraPosition.x +
    cameraPosition.y * cameraPosition.y +
    cameraPosition.z * cameraPosition.z -
    earthRadius * earthRadius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const span = Math.sqrt(disc);
  const t0 = (-b - span) / (2 * a);
  const t1 = (-b + span) / (2 * a);
  return (t0 > 1e-4 && t0 < 1 - 1e-4) || (t1 > 1e-4 && t1 < 1 - 1e-4);
}

/**
 * How many sleigh-team vertices the globe currently hides from this camera.
 * Stops at the first hidden vertex: callers only need clear versus blocked.
 */
export function santaHiddenVertexCount(target, cameraPosition, earthRadius = 1) {
  if (!target || !cameraPosition) return 0;
  let hidden = 0;
  forEachSantaVertex(target, (point) => {
    if (!santaPointHiddenByGlobe(point, cameraPosition, earthRadius)) return;
    hidden += 1;
    return false;
  });
  return hidden;
}

/**
 * Push the team outward along the local vertical until every vertex sits
 * outside the globe and, when a camera is given, until the globe no longer
 * hides any of the team. A team on the far side stays hidden.
 */
export function liftSantaClearOfGlobe(
  target,
  radialUp,
  earthRadius = 1,
  clearance = SANTA_GLOBE_CLEARANCE,
  camera = null,
) {
  if (!target || !radialUp) return target;
  _santaRadial.copy(radialUp);
  if (_santaRadial.lengthSq() < 1e-12) return target;
  _santaRadial.normalize();
  const need = earthRadius + clearance;
  for (let i = 0; i < 3; i++) {
    const minR = santaMinGlobeRadius(target);
    if (!(minR < need)) break;
    target.position.addScaledVector(_santaRadial, need - minR + 1e-4);
  }
  if (!camera) return target;

  camera.getWorldPosition(_santaCam);
  const camLen = _santaCam.length();
  if (camLen < 1e-6) return target;
  // Well behind the globe: leave the team occluded instead of pulling it around the limb.
  const facing = (_santaCam.x * _santaRadial.x + _santaCam.y * _santaRadial.y + _santaCam.z * _santaRadial.z) / camLen;
  if (facing < -0.34) return target;

  const hideRadius = earthRadius + 0.008;
  for (let i = 0; i < 36; i++) {
    if (santaHiddenVertexCount(target, _santaCam, hideRadius) === 0) break;
    target.position.addScaledVector(_santaRadial, 0.012);
  }
  return target;
}

/** Fraction of sleigh-team vertices that fall outside the camera frame. */
export function santaOffscreenFraction(target, camera, margin = 0.98) {
  if (!target || !camera) return 0;
  camera.updateMatrixWorld(true);
  let total = 0;
  let off = 0;
  forEachSantaVertex(target, (point) => {
    total += 1;
    _santaNdc.copy(point).project(camera);
    if (_santaNdc.z > 1 || Math.abs(_santaNdc.x) > margin || Math.abs(_santaNdc.y) > margin) off += 1;
  });
  return total ? off / total : 0;
}

/**
 * Lift the team clear of the globe, then shrink it if that lift would push a
 * near-side team out of the camera frame. Close limb views otherwise lose the
 * reindeer off the edge of the globe.
 */
export function keepSantaClearAndVisible(
  target,
  basePosition,
  radialUp,
  camera,
  earthRadius = 1,
  clearance = SANTA_GLOBE_CLEARANCE,
) {
  if (!target || !basePosition || !radialUp) return target;
  const startScale = target.scale.x || 1;
  target.position.copy(basePosition);
  liftSantaClearOfGlobe(target, radialUp, earthRadius, clearance, camera);
  if (!camera) return target;

  camera.updateMatrixWorld(true);
  camera.getWorldPosition(_santaCam);
  const camLen = _santaCam.length();
  if (camLen < 1e-6) return target;
  _santaRadial.copy(radialUp).normalize();
  const facing = (_santaCam.x * _santaRadial.x + _santaCam.y * _santaRadial.y + _santaCam.z * _santaRadial.z) / camLen;
  if (facing < -0.34) return target;

  _santaNdc.copy(basePosition).project(camera);
  const baseNearView = _santaNdc.z < 1 && Math.abs(_santaNdc.x) < 1.2 && Math.abs(_santaNdc.y) < 1.2;
  if (!baseNearView) return target;

  const hideRadius = earthRadius + 0.008;
  let bestScale = target.scale.x;
  let bestOffscreen = santaOffscreenFraction(target, camera);
  const lifted = target.position.clone();
  if (santaHiddenVertexCount(target, _santaCam, hideRadius) === 0 && bestOffscreen <= 0.02) return target;

  for (let i = 0; i < 12; i++) {
    if (target.scale.x <= Math.max(0.08, startScale * 0.22)) break;
    target.scale.multiplyScalar(0.82);
    target.position.copy(basePosition);
    liftSantaClearOfGlobe(target, radialUp, earthRadius, clearance, camera);
    const hidden = santaHiddenVertexCount(target, _santaCam, hideRadius);
    const offscreen = santaOffscreenFraction(target, camera);
    if (hidden === 0 && offscreen < bestOffscreen) {
      bestOffscreen = offscreen;
      bestScale = target.scale.x;
      lifted.copy(target.position);
    }
    if (hidden === 0 && offscreen <= 0.02) return target;
  }

  // Shrinking only helps when it brings more of the team back into the frame.
  target.scale.setScalar(bestScale);
  target.position.copy(bestOffscreen < 1 ? lifted : basePosition);
  if (bestOffscreen >= 1) {
    target.scale.setScalar(startScale);
    target.position.copy(basePosition);
  }
  liftSantaClearOfGlobe(target, radialUp, earthRadius, clearance, camera);
  return target;
}

let santa = null;
let santaGlbPromise = null;

export function getSantaTemplate() {
  if (santa) return santa;

  // Santa spends the whole night on the dark side of the planet, so every
  // material carries a strong emissive floor — otherwise the team vanishes
  // against the night texture.
  const red = new THREE.MeshLambertMaterial({ color: 0xe03030, emissive: 0x7a1414 });
  const gold = new THREE.MeshLambertMaterial({ color: 0xf6c94f, emissive: 0x9a7a1e });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf1c9a5, emissive: 0x7a6452 });
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9a9a9a });
  const brown = new THREE.MeshLambertMaterial({ color: 0xb07a45, emissive: 0x6a4626 });
  const darkBrown = new THREE.MeshLambertMaterial({ color: 0x6a4424, emissive: 0x3a2412 });
  const sack = new THREE.MeshLambertMaterial({ color: 0x8a6238, emissive: 0x4a3420 });
  const nose = new THREE.MeshLambertMaterial({ color: 0xff2020, emissive: 0xff2020 });
  const rein = new THREE.LineBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.8 });

  const g = new THREE.Group();

  // ── Sleigh ──
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.07, 0.26), red);
  body.position.set(0, 0.035, -0.02);
  g.add(body);
  // High curled front
  const front = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 12, 1, false, 0, Math.PI), red);
  front.rotation.z = Math.PI / 2;
  front.rotation.y = Math.PI / 2;
  front.position.set(0, 0.085, 0.11);
  g.add(front);
  // Back rest
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.02), red);
  back.position.set(0, 0.095, -0.14);
  g.add(back);
  // Gold trim along both sides
  for (const side of [-1, 1]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.27), gold);
    trim.position.set(side * 0.066, 0.07, -0.02);
    g.add(trim);
    // Runners
    const runner = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.34), gold);
    runner.position.set(side * 0.055, -0.01, 0.0);
    g.add(runner);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.02, 0.008), gold);
    strut.position.set(side * 0.055, 0.0, -0.08);
    g.add(strut);
    const strut2 = strut.clone();
    strut2.position.z = 0.06;
    g.add(strut2);
  }

  // ── Santa ──
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), red);
  torso.scale.set(1, 1.1, 0.9);
  torso.position.set(0, 0.085, -0.06);
  g.add(torso);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 6, 18), darkBrown);
  belt.rotation.x = Math.PI / 2;
  belt.position.set(0, 0.08, -0.06);
  g.add(belt);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 10), skin);
  head.position.set(0, 0.15, -0.06);
  g.add(head);
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), white);
  beard.scale.set(1, 1.1, 0.6);
  beard.position.set(0, 0.135, -0.04);
  g.add(beard);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 12), red);
  hat.position.set(0, 0.195, -0.065);
  hat.rotation.x = -0.35;
  g.add(hat);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 6, 16), white);
  brim.rotation.x = Math.PI / 2;
  brim.position.set(0, 0.168, -0.06);
  g.add(brim);
  const pompom = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), white);
  pompom.position.set(0, 0.225, -0.085);
  g.add(pompom);

  // Sack of presents behind him
  const bag = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), sack);
  bag.scale.set(1, 0.9, 1);
  bag.position.set(0, 0.09, -0.13);
  g.add(bag);
  for (const [x, y, z, m] of [
    [-0.02, 0.135, -0.12, gold],
    [0.02, 0.13, -0.14, white],
    [0.0, 0.14, -0.15, red],
  ]) {
    const gift = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), m);
    gift.position.set(x, y, z);
    gift.rotation.set(0.3, 0.5, 0.2);
    g.add(gift);
  }

  // ── Reindeer ──
  const makeReindeer = (rudolph) => {
    const r = new THREE.Group();
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.036, 0.085), brown);
    rBody.position.set(0, 0.03, 0);
    r.add(rBody);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.05, 0.022), brown);
    neck.rotation.x = -0.6;
    neck.position.set(0, 0.055, 0.045);
    r.add(neck);
    const rHead = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.04), brown);
    rHead.position.set(0, 0.078, 0.07);
    r.add(rHead);
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), rudolph ? nose : darkBrown);
    snout.position.set(0, 0.076, 0.092);
    r.add(snout);
    for (const side of [-1, 1]) {
      const antler = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.035, 0.005), darkBrown);
      antler.position.set(side * 0.01, 0.105, 0.06);
      antler.rotation.z = side * -0.5;
      r.add(antler);
      const tine = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.018, 0.005), darkBrown);
      tine.position.set(side * 0.02, 0.115, 0.06);
      tine.rotation.z = side * 0.6;
      r.add(tine);
      for (const zz of [-0.03, 0.03]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.04, 0.008), darkBrown);
        leg.position.set(side * 0.013, 0.0, zz);
        leg.rotation.x = zz > 0 ? 0.5 : -0.5; // mid-gallop
        r.add(leg);
      }
    }
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 5), white);
    tail.position.set(0, 0.04, -0.045);
    r.add(tail);
    return r;
  };

  const pairs = [0.24, 0.4, 0.56, 0.72];
  const reinPoints = [];
  const hitch = new THREE.Vector3(0, 0.05, 0.14);
  for (const z of pairs) {
    for (const side of [-1, 1]) {
      const deer = makeReindeer(false);
      deer.position.set(side * 0.05, 0.005, z);
      g.add(deer);
      reinPoints.push(hitch.clone(), new THREE.Vector3(side * 0.05, 0.045, z));
    }
  }
  const rudolph = makeReindeer(true);
  rudolph.position.set(0, 0.01, 0.9);
  g.add(rudolph);
  reinPoints.push(hitch.clone(), new THREE.Vector3(0, 0.05, 0.9));
  const reins = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(reinPoints), rein);
  g.add(reins);

  // Rudolph's glow: a small additive halo sprite-ish sphere
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.02, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  halo.position.set(0, 0.086, 0.992);
  g.add(halo);

  santa = g;
  return santa;
}

function enableSantaLightLayer(obj) {
  obj.layers.enable(SANTA_LIGHT_LAYER);
}

/**
 * Orient, centre and light a loaded sleigh-team graph so Globe3D can treat it
 * like the procedural template: nose +Z, up +Y, longest side ≈ 1.
 */
/**
 * Scale the paired reindeer and the harness sideways. File convention
 * before the globe rotation: sideways is Z. The default spread opens the
 * authored gap just enough that the bodies stay apart in the side view.
 */
function findSantaNode(root, needle) {
  const want = String(needle)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  let found = null;
  root.traverse((obj) => {
    if (found || !obj.name) return;
    const have = obj.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (have === want || have.startsWith(want)) found = obj;
  });
  return found;
}

export function compactSantaTeam(root, spread = SANTA_TEAM_SPREAD) {
  if (!root || !Number.isFinite(spread) || spread <= 0) return root;
  for (const name of SANTA_PAIR_REINDEER) {
    const deer = findSantaNode(root, name);
    if (deer) deer.position.z *= spread;
  }
  const harness = findSantaNode(root, 'Harness');
  if (harness) harness.scale.z *= spread;
  root.updateMatrixWorld(true);
  return root;
}

export function prepareSantaTemplate(root) {
  if (!root) return null;

  compactSantaTeam(root);

  const oriented = new THREE.Group();
  oriented.name = 'santa-nine-oriented';
  // File convention: Rudolph at +X, Y up. Globe convention: nose along +Z.
  root.rotation.y = -Math.PI / 2;
  oriented.add(root);
  oriented.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(oriented);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  oriented.position.sub(center);
  oriented.scale.setScalar(1 / maxDim);

  const template = new THREE.Group();
  template.name = 'santa-nine';
  template.add(oriented);

  template.traverse((child) => {
    enableSantaLightLayer(child);
    if (child.isMesh) {
      child.castShadow = false;
      child.receiveShadow = false;
      child.frustumCulled = false;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
        if (mat.emissiveMap) mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        mat.needsUpdate = true;
      }
    }
  });
  enableSantaLightLayer(template);

  // Night-side fill: Santa flies Christmas Eve, so the team needs its own rig.
  const ambient = new THREE.AmbientLight(0xfff4e8, 1.15);
  const hemi = new THREE.HemisphereLight(0xfff1d0, 0x1b2433, 0.95);
  const key = new THREE.DirectionalLight(0xffffff, 1.85);
  key.position.set(0.6, 1.4, 1.1);
  const fill = new THREE.DirectionalLight(0xb9d4ff, 0.55);
  fill.position.set(-1.1, 0.4, -0.6);
  for (const light of [ambient, hemi, key, fill]) {
    light.layers.set(SANTA_LIGHT_LAYER);
    template.add(light);
  }

  const nose = findSantaNode(template, 'Rudolph | red nose') || findSantaNode(template, 'Rudolph | luminous red nose');
  if (nose) {
    nose.traverse((child) => {
      const mats = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
      for (const mat of mats) {
        if (mat.emissive) {
          mat.emissive.setRGB(1, 0.05, 0.02);
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 1, 2.4);
        }
      }
    });
    const glow = new THREE.PointLight(0xff2a1a, 1.6, 0.55, 2);
    glow.layers.set(SANTA_LIGHT_LAYER);
    nose.add(glow);
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0xff3030,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
    );
    halo.layers.enable(SANTA_LIGHT_LAYER);
    halo.position.set(0.02, 0, 0);
    nose.add(halo);
  }

  template.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(template);
  const fittedSize = new THREE.Vector3();
  fitted.getSize(fittedSize);
  const fittedMax = Math.max(fittedSize.x, fittedSize.y, fittedSize.z) || 1;
  if (Math.abs(fittedMax - 1) > 1e-4) {
    template.scale.multiplyScalar(1 / fittedMax);
  }

  return template;
}

/**
 * Resolves to a normalized GLB template, or null on any failure. Callers keep
 * the procedural stand-in when this returns null. The rejection is cached as
 * null for the rest of the session; a reload retries.
 */
export function loadSantaTemplate() {
  if (santaGlbPromise) return santaGlbPromise;
  santaGlbPromise = (async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
      ]);
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(SANTA_MODEL_URL);
      const root = gltf.scene || gltf.scenes?.[0];
      if (!root) return null;
      return prepareSantaTemplate(root);
    } catch (e) {
      console.warn('[Globe3D] Santa GLB unavailable, using procedural sleigh:', e?.message || e);
      return null;
    }
  })();
  return santaGlbPromise;
}

/** Test hook: forget a cached GLB load so a later test can retry. */
export function _resetSantaModelCache() {
  santaGlbPromise = null;
}
