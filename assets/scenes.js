/* ==========================================================
   Une scène 3D plein écran par panneau, rendue dans un seul canevas.
   Chaque scène défile avec son panneau, comme une photographie.
   ========================================================== */
import * as THREE from 'three';
import { RoundedBoxGeometry } from './three/RoundedBoxGeometry.js';

const L = window.BelldonnLoader;
const isMobile = matchMedia('(max-width: 820px), (pointer: coarse)').matches;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = () => new Promise(r => setTimeout(r, 0));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rand = rng(41);
const OUT = `\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n`;

function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function glow(size, color, power = 2.4) { // halo doux, sans post-traitement
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, a: { value: 1 } },
    vertexShader: `varying vec2 v; void main(){ v = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 v; uniform vec3 c; uniform float a; void main(){ gl_FragColor = vec4(c, pow(max(1.-length(v),0.), ${power.toFixed(1)})*a); ${OUT} }` }));
  return m;
}

/* Éclairage de studio : de longs néons sur fond noir, pour les reflets */
function studio(renderer) {
  const s = new THREE.Scene(), box = (w, h, d, x, y, z, v) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v * 1.02, v * 1.07) })); m.position.set(x, y, z); s.add(m); };
  box(14, 0.2, 2.2, 0, 9, -3, 9); box(0.3, 12, 3, -9, 2, -1, 7); box(0.3, 9, 0.8, 9, 1, 3, 10); box(5, 0.2, 5, 4, 8, 6, 2.5); box(18, 5, 0.2, 0, 0, -11, 0.35); box(30, 0.2, 30, 0, -9, 0, 0.02);
  s.background = new THREE.Color(0x020203);
  const g = new THREE.PMREMGenerator(renderer), t = g.fromScene(s, 0.02).texture; g.dispose(); return t;
}

/* ==========================================================  La Terre de nuit
   Chaque point est une vraie ville (GeoNames) ; côtes et frontières Natural Earth.  */
const R0 = 10, RAD = Math.PI / 180, HOME = [45.169, 5.989]; // Grand Pic de Belledonne
const onGlobe = (lat, lon, r = R0) => V(Math.cos(lat * RAD) * Math.sin(lon * RAD) * r, Math.sin(lat * RAD) * r, Math.cos(lat * RAD) * Math.cos(lon * RAD) * r);
const CAPITALS = [[48.86, 2.35], [52.52, 13.4], [40.42, -3.7], [41.9, 12.5], [50.85, 4.35], [52.37, 4.9], [49.61, 6.13], [48.21, 16.37], [38.72, -9.14], [53.35, -6.26], [55.68, 12.57], [59.33, 18.07], [60.17, 24.94], [59.44, 24.75], [56.95, 24.11], [54.69, 25.28], [52.23, 21.01], [50.08, 14.44], [48.15, 17.11], [47.5, 19.04], [46.06, 14.51], [45.81, 15.98], [44.43, 26.1], [42.7, 23.32], [37.98, 23.73], [35.17, 33.36], [35.9, 14.51]];
async function earthModel(range) {
  const map = await import('./carte.js'), read = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
  const cb = read(map.villes), lb = read(map.cotes), scene = new THREE.Scene(), dv = new DataView(cb), n = dv.getUint32(0, true);
  const lonAt = v => v / 65535 * 360 - 180, latAt = v => v / 65535 * 180 - 90, pos = new Float32Array(n * 3), inf = new Float32Array(n * 4), home = onGlobe(...HOME, 1), v = V();
  for (let i = 0; i < n; i++) { const lon = lonAt(dv.getUint16(4 + i * 2, true)), lat = latAt(dv.getUint16(4 + n * 2 + i * 2, true)), b = dv.getUint8(4 + n * 4 + i);
    v.copy(onGlobe(lat, lon, 1)); pos.set([v.x * R0, v.y * R0, v.z * R0], i * 3); inf.set([(b & 63) / 63, (b & 64 ? 1 : 0) + (b & 128 ? 1 : 0), lon, Math.acos(clamp(v.dot(home), -1, 1))], i * 4); }
  const U = { t: { value: 0 }, px: { value: 1 }, eu: { value: 0 }, fr: { value: 0 }, wave: { value: 0 }, cur: { value: V(0, 0, 0) }, sun: { value: V(0, 0, 1) }, gain: { value: 1 }, zoom: { value: 1 } };
  const COMMON = `uniform float t, px, eu, fr, wave, gain, zoom; uniform vec3 cur, sun;`;
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); cg.setAttribute('i', new THREE.BufferAttribute(inf, 4));
  const cities = new THREE.Points(cg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${COMMON} attribute vec4 i; varying vec3 c; varying float a;
      void main(){ float isEu = step(.5, i.y), isFr = step(1.5, i.y); vec3 d = position - cur; float near = exp(-dot(d,d)*mix(7., 22., fr));
        float ring = exp(-pow((i.w - wave)*26., 2.))*isEu*exp(-wave*2.2), tw = .86 + .14*sin(t*1.7 + i.z*37. + i.w*900.);
        vec3 p = position*(1. + near*.012 + isFr*fr*.0045 + ring*.006); vec4 w = modelMatrix*vec4(p, 1.), m = viewMatrix*w;
        // Bleu, blanc, rouge d'ouest en est, uniquement sur le plan de la France
        float x = i.z; vec3 tri = mix(vec3(.05,.17,1.), vec3(1.,.98,.96), smoothstep(.55, 1.15, x)); tri = mix(tri, vec3(1.,.035,.06), smoothstep(3.75, 4.35, x));
        vec3 night = mix(vec3(.62,.72,.95), vec3(1.,.93,.82), .35 + .65*i.x); c = mix(night, vec3(.66,.8,1.12), isEu*eu*.55); c = mix(c, tri*1.25, isFr*fr);
        float base = (.2 + 1.9*i.x*i.x)*mix(1., mix(.16, 1.35, isEu), eu); base = mix(base, mix(.13, .5 + 1.5*i.x, isFr), fr);
        a = base*tw*gain + near*.55 + ring*1.3; gl_PointSize = clamp(px*(.012 + .06*i.x*i.x)*zoom*(1. + near*.7 + ring*.8)/-m.z, 1.15, 60.); gl_Position = projectionMatrix*m; }`,
    fragmentShader: `varying vec3 c; varying float a; void main(){ float d = max(1. - length(gl_PointCoord - .5)*2., 0.); gl_FragColor = vec4(c*(.9 + .4*d), min(d*(.45 + d*1.1)*a, 1.)); ${OUT} }` })); cities.frustumCulled = false;
  // Côtes, frontières, contour de la France
  const ld = new DataView(lb), lp = [], lk = []; let o = 4; const count = ld.getUint32(0, true);
  for (let k = 0; k < count; k++) { const type = ld.getUint8(o), m = ld.getUint16(o + 1, true); o += 3; let q = null; for (let j = 0; j < m; j++, o += 4) { const u = onGlobe(latAt(ld.getUint16(o + 2, true)), lonAt(ld.getUint16(o, true)), type === 2 ? R0 * 1.0045 : R0 * 1.0005); if (q) { lp.push(q.x, q.y, q.z, u.x, u.y, u.z); lk.push(type, type); } q = u; } }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('k', new THREE.Float32BufferAttribute(lk, 1));
  const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${COMMON} attribute float k; varying float a; void main(){ vec3 d = position - cur; float near = exp(-dot(d,d)*2.); a = k < .5 ? .3 : k < 1.5 ? .13 : fr*.8; a = a*mix(1., k > 1.5 ? 1. : .55, fr) + near*.25*step(k, 1.5); gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`,
    fragmentShader: `varying float a; void main(){ gl_FragColor = vec4(vec3(.66,.79,1.), a); ${OUT} }` })); lines.frustumCulled = false;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(R0 * 0.9985, 160, 100), new THREE.ShaderMaterial({ uniforms: U,
    vertexShader: `varying vec3 n, p; void main(){ n = normalize(mat3(modelMatrix)*normal); p = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `${COMMON} varying vec3 n, p; void main(){ vec3 v = normalize(cameraPosition - p); float f = pow(1. - max(dot(n,v),0.), 4.), l = max(dot(normalize(n), sun) + .22, 0.); vec3 d = p - cur; gl_FragColor = vec4(vec3(.004,.006,.011) + vec3(.2,.36,.72)*f*(.12 + 1.5*l) + vec3(.014,.024,.05)*exp(-dot(d,d)*2.5), 1.); ${OUT} }` }));
  const air = new THREE.Mesh(new THREE.SphereGeometry(R0 * 1.035, 160, 100), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `varying vec3 n, p; void main(){ n = normalize(mat3(modelMatrix)*normal); p = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `${COMMON} varying vec3 n, p; void main(){ vec3 v = normalize(p - cameraPosition); float f = clamp(dot(n, v), 0., 1.), l = pow(clamp(dot(n, sun)*.5 + .62, 0., 1.), 3.); float a = pow(f*3.6, 2.6); gl_FragColor = vec4(mix(vec3(.2,.42,1.), vec3(.85,.93,1.), clamp(a*.35*l, 0., 1.)), min(a, 1.4)*(.05 + l)); ${OUT} }` }));
  // Liaisons entre capitales de l'Union
  const links = new THREE.Group(), pairs = new Set(); CAPITALS.forEach((c, i) => { CAPITALS.map((d, j) => [j, Math.hypot((c[1] - d[1]) * 0.65, c[0] - d[0])]).filter(d => d[0] !== i).sort((a, b) => a[1] - b[1]).slice(0, 3).forEach(([j]) => pairs.add(Math.min(i, j) + '-' + Math.max(i, j))); }); [4, 1, 2, 3, 8, 16].forEach(j => pairs.add('0-' + j)); pairs.add('1-22'); pairs.add('3-24');
  const ap = [], au = [], ad = []; let z = 0; for (const k of pairs) { const [i, j] = k.split('-').map(Number), A = onGlobe(...CAPITALS[i], 1), B = onGlobe(...CAPITALS[j], 1), w = A.angleTo(B), off = (z++ * 0.618) % 1, M = 40; let q = null;
    for (let s = 0; s <= M; s++) { const u = s / M, c = A.clone().multiplyScalar(Math.sin((1 - u) * w)).addScaledVector(B, Math.sin(u * w)).divideScalar(Math.sin(w)).multiplyScalar(R0 * (1.004 + Math.sin(Math.PI * u) * w * 0.2)); if (q) { ap.push(...q[0].toArray(), ...c.toArray()); au.push(q[1], u); ad.push(off, off); } q = [c, u]; } }
  const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)); ag.setAttribute('u', new THREE.Float32BufferAttribute(au, 1)); ag.setAttribute('s', new THREE.Float32BufferAttribute(ad, 1));
  const arcs = new THREE.LineSegments(ag, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, on: { value: 0 } },
    vertexShader: `${COMMON} uniform float on; attribute float u, s; varying float a; void main(){ float h = fract(t*.16 + s)*1.5 - .25, x = h - u; a = on*(.3 + 1.5*(x > 0. ? exp(-x*9.) : exp(-x*x*900.))); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying float a; void main(){ gl_FragColor = vec4(vec3(.86,.93,1.)*1.3, min(a, 1.)); ${OUT} }` })); arcs.frustumCulled = false;
  // Le massif de Belledonne, posé à sa vraie place (agrandi deux fois pour rester visible)
  const hp = [], up = onGlobe(...HOME, 1), east = V(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east), S = R0 / 6371 * 2.2, axis = 35 * RAD, HR = rng(9);
  for (let i = 0; i < (isMobile ? 1500 : 2600); i++) { const a = -13 + HR() * 45, b = -9 + HR() * 15, h = range.height(a, b); if (HR() > smooth(0.9, 2.3, h)) continue; v.copy(up).multiplyScalar(R0 * 1.004 + (h - 0.9) * S * 2.4).addScaledVector(north, (a * Math.cos(axis) - b * Math.sin(axis)) * S).addScaledVector(east, (a * Math.sin(axis) + b * Math.cos(axis)) * S); hp.push(v.x, v.y, v.z, h); }
  const hb = new THREE.InterleavedBuffer(new Float32Array(hp), 4), hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.InterleavedBufferAttribute(hb, 3, 0)); hg.setAttribute('h', new THREE.InterleavedBufferAttribute(hb, 1, 3));
  const massif = new THREE.Points(hg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U, vertexShader: `${COMMON} attribute float h; varying float a; void main(){ float k = smoothstep(1., 2.7, h); a = fr*(.05 + .5*k*k*k); vec4 m = modelViewMatrix*vec4(position, 1.); gl_PointSize = clamp(px*.0065/-m.z, 1.1, 5.); gl_Position = projectionMatrix*m; }`,
    fragmentShader: `varying float a; void main(){ float d = max(1. - length(gl_PointCoord - .5)*2., 0.); gl_FragColor = vec4(vec3(1.), min(d*1.6, 1.)*a); ${OUT} }` })); massif.frustumCulled = false;
  const mark = new THREE.Group(), at = onGlobe(...HOME, R0 * 1.0075), ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: U, vertexShader: `varying vec2 v; void main(){ v = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${COMMON} varying vec2 v; void main(){ float r = length(v), k = fract(t*.45), w = fwidth(r)*1.3; float a = (1. - smoothstep(w, w*2., abs(r - .35 - .6*k)))*(1. - k)*.8; gl_FragColor = vec4(1., 1., 1., a*fr); }` }));
  ring.scale.setScalar(0.42); ring.position.copy(at); ring.lookAt(at.clone().multiplyScalar(2)); const label = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, map: canvasTexture(640, 128, g => { g.font = '600 72px "Barlow", Arial'; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.shadowColor = '#000'; g.shadowBlur = 16; g.textAlign = isMobile ? 'right' : 'left'; const x = isMobile ? 600 : 8; g.fillText('BELLEDONNE', x, 66); g.fillText('BELLEDONNE', x, 66); }) }));
  label.center.set(isMobile ? 1.12 : -0.22, 0.5); label.scale.set(0.7, 0.14, 1); label.position.copy(at); mark.add(massif, ring, label);
  const dawn = glow(1, 0xffffff, 3), haze = glow(1, 0xa9c4f2, 2.4); dawn.material.depthTest = haze.material.depthTest = true; const sky = new THREE.Group(); sky.add(haze, dawn);
  scene.add(ball, air, lines, cities, arcs, mark, sky); return { scene, U, arcs, mark, sky, dawn, haze };
}
/* Quatre plans sur la même Terre */
function sceneEarth(model, shot) {
  const { scene, U, arcs, mark, sky, dawn, haze } = model, camera = new THREE.PerspectiveCamera(36, 1, 0.02, 200), n = V(), nn = V(), e = V(), T = V(), ray = V(), Y = V(0, 1, 0);
  const aim = (lat, lon, dist, pitch, turn) => { n.copy(onGlobe(lat, lon, 1)); T.copy(n).multiplyScalar(R0); e.crossVectors(Y, n).normalize(); nn.crossVectors(n, e).normalize().applyAxisAngle(n, turn * RAD);
    camera.position.copy(T).addScaledVector(nn, -Math.cos(pitch * RAD) * dist).addScaledVector(n, Math.sin(pitch * RAD) * dist); camera.up.copy(pitch > 80 ? nn : n); camera.lookAt(T); };
  return { scene, camera, update({ t, q, px, py, tall, unit, over }) {
    U.t.value = t; U.px.value = unit; U.wave.value = (t * 0.13) % 1.1; U.eu.value = shot === 'europe' || shot === 'world' ? 1 : shot === 'dawn' ? 0.35 : 0.6; U.fr.value = shot === 'france' ? smooth(0.12, 0.42, q) : 0; U.zoom.value = shot === 'france' ? 0.8 : shot === 'dawn' ? 1.05 : shot === 'world' ? 2 : 1.3; U.gain.value = shot === 'france' ? 1.3 : 1;
    arcs.material.uniforms.on.value = shot === 'europe' ? smooth(0.15, 0.45, q) : shot === 'world' ? 0.5 : 0; mark.visible = shot === 'france'; sky.visible = shot === 'dawn' || shot === 'world';
    if (shot === 'dawn') { camera.fov = tall ? 52 : 36; aim(45.5 + q * 3, 9 + px * 1.5, tall ? 9 : 7.6 + q * 2, 21 + q * 14 + py * 2, -8 + px * 3); }
    else if (shot === 'europe') { camera.fov = 34; aim(tall ? 50 : 50.5, 11, (tall ? 15.5 : 10.4) - q * 0.9, 72 - q * 9 + py * 3, -4 + q * 8 + px * 4); }
    else if (shot === 'france') { camera.fov = 30; aim(46.5, 2.6, (tall ? 6.3 : 4.1) - q * 0.5, 66 - q * 16 + py * 4, 10 - q * 22 + px * 6); }
    else { camera.fov = 30; aim(38 - q * 8, 14 + t * 0.6 % 360 * 0 + Math.sin(t * 0.05) * 12 + px * 8, tall ? 44 : 34, 89, 0); }
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    if (shot === 'dawn') { const d = V(0, 0, -1).applyQuaternion(camera.quaternion), rt = V(1, 0, 0).applyQuaternion(camera.quaternion); // l'aube se lève au bord de l'horizon
      const c = camera.position, L2 = c.length(), dip = c.clone().normalize(), f = d.clone().addScaledVector(dip, -d.dot(dip)).normalize(), th = Math.acos(R0 / L2); T.copy(dip).multiplyScalar(R0 * Math.cos(th)).addScaledVector(f, R0 * Math.sin(th)); const at = T.clone().sub(c).multiplyScalar(1.12).add(c).addScaledVector(rt, 1.1 + px * 0.6);
      sky.position.copy(at); sky.quaternion.copy(camera.quaternion); haze.scale.set(17, 2.6, 1); dawn.scale.set(5.5, 0.85, 1); U.sun.value.copy(f).addScaledVector(rt, 0.25).normalize();
    } else if (shot === 'world') { U.sun.value.set(-0.5, 0.75, -0.1).applyQuaternion(camera.quaternion).normalize(); sky.visible = false; } else U.sun.value.copy(nn).negate().addScaledVector(n, -0.4).normalize();
    // Point de la Terre sous le curseur
    U.cur.value.set(99, 0, 0); if (over.on) { ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize(); const b = ray.dot(camera.position), c = camera.position.lengthSq() - R0 * R0, h = b * b - c; if (h > 0) U.cur.value.copy(camera.position).addScaledVector(ray, -b - Math.sqrt(h)); }
  }, shift: tall => shot === 'dawn' ? (tall ? [0, 0.1] : [0, -0.04]) : tall ? [0, shot === 'world' ? 0.2 : 0.17] : shot === 'france' ? [-0.2, 0.02] : [0.18, 0.02] };
}

/* ==========================================================  Réseaux sociaux : des bulles qui se rapprochent  */
function sceneSocial(env) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80); scene.environment = env; scene.environmentIntensity = 1; scene.fog = new THREE.Fog(0x000000, 14, 27);
  const s = new THREE.Shape(), w = 0.62, h = 0.42, r = 0.2; s.moveTo(-w + r, -h); s.lineTo(-0.3, -h); s.lineTo(-0.42, -h - 0.26); s.quadraticCurveTo(-0.16, -h - 0.16, 0.02, -h); s.lineTo(w - r, -h); s.absarc(w - r, -h + r, r, -Math.PI / 2, 0); s.lineTo(w, h - r); s.absarc(w - r, h - r, r, 0, Math.PI / 2); s.lineTo(-w + r, h); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -h + r); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 6, curveSegments: 14 }); geo.translate(0, 0, -0.08);
  const R = rng(17), hubs = [V(0, 0, 0.6), V(-3.1, 1.5, -1.2), V(3, 1.35, -1), V(-2.3, -1.9, -0.6), V(2.2, -0.7, -3), V(0.3, 2.9, -2.6)], items = [];
  hubs.forEach((c, k) => { const n = k ? 4 : 6; for (let i = 0; i < n; i++) { let p, bad = 0; do { p = V((R() - 0.5) * 3.6, (R() - 0.5) * 3.1, (R() - 0.5) * 2.4).add(c); } while (items.some(q => q.p.distanceTo(p) < 1.5) && bad++ < 200); items.push({ p, k, s: 0.62 + R() * 0.5 + (i ? 0 : 0.35), r: [(R() - 0.5) * 0.5, (R() - 0.5) * 0.9, (R() - 0.5) * 0.34], f: R() * 6, far: V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(13), now: V(), push: V() }); } });
  const dark = new THREE.InstancedMesh(geo, new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 }), items.length), col = new THREE.Color(); items.forEach((m, i) => dark.setColorAt(i, col.set(i % 5 === 0 || i % 7 === 2 ? 0xe9edf5 : i % 5 === 3 ? 0x2456d6 : 0x232833))); dark.frustumCulled = false; scene.add(dark);
  const pairs = []; items.forEach((a, i) => { items.map((b, j) => [j, a.p.distanceTo(b.p)]).filter(b => b[0] !== i).sort((x, y) => x[1] - y[1]).slice(0, 2).forEach(([j]) => { if (!pairs.some(q => (q[0] === i && q[1] === j) || (q[0] === j && q[1] === i))) pairs.push([i, j]); }); }); const first = k => items.findIndex(m => m.k === k); for (let k = 1; k < hubs.length; k++) pairs.push([first(0), first(k)]); pairs.push([first(1), first(5)], [first(2), first(5)], [first(3), first(1)], [first(4), first(2)]);
  const lp = new Float32Array(pairs.length * 6), lu = new Float32Array(pairs.length * 4); pairs.forEach((p, i) => { lu.set([0, i * 0.37 % 1, 1, i * 0.37 % 1], i * 4); }); const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('u', new THREE.BufferAttribute(lu, 2));
  const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, on: { value: 0 } }, vertexShader: `attribute vec2 u; varying vec2 v; varying float z; void main(){ v = u; vec4 p = modelViewMatrix*vec4(position,1.); z = smoothstep(26., 12., -p.z); gl_Position = projectionMatrix*p; }`, fragmentShader: `uniform float t, on; varying vec2 v; varying float z; void main(){ float d = fract(t*.22 + v.y)*1.4 - .2 - v.x; gl_FragColor = vec4(vec3(.8,.89,1.), on*z*(.3 + 1.2*exp(-d*d*160.))); ${OUT} }` }); const wires = new THREE.LineSegments(lg, lm); wires.frustumCulled = false; scene.add(wires);
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(-4, 6, 7); key.intensity = 2.6; scene.add(key, new THREE.HemisphereLight(0xdfe8ff, 0x10141c, 1.1)); const o = new THREE.Object3D(), ray = V(), a = V(), b = V();
  return { scene, camera, update({ t, dt, q, px, py, tall, over }) {
    const k = smooth(0.1, 0.46, q), yaw = (q - 0.5) * 0.7 + px * 0.22; camera.position.set(Math.sin(yaw) * (tall ? 24 : 17), 0.6 + py * 0.8, Math.cos(yaw) * (tall ? 24 : 17)); camera.lookAt(0, 0.2, -0.6); camera.updateMatrixWorld(); lm.uniforms.t.value = t; lm.uniforms.on.value = smooth(0.7, 1, k); scene.fog.near = tall ? 20 : 13; scene.fog.far = tall ? 34 : 26;
    if (over.on) ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize();
    items.forEach((m, i) => { m.now.copy(m.p).addScaledVector(m.far, 1 - k); m.now.y += Math.sin(t * 0.6 + m.f) * 0.09; let near = 0;
      a.set(0, 0, 0); if (over.on) { b.copy(m.now).sub(camera.position); const d = b.dot(ray); b.addScaledVector(ray, -d); const l = b.length(); near = Math.exp(-l * l * 0.9); a.copy(b).normalize().multiplyScalar(near * 0.75); } m.push.lerp(a, 1 - Math.exp(-dt * 5)); m.now.add(m.push);
      o.position.copy(m.now); o.rotation.set(m.r[0] * (1 - near), m.r[1] * (1 - near) + yaw * near + (1 - k) * m.f, m.r[2] + Math.sin(t * 0.4 + m.f) * 0.05); o.scale.setScalar(m.s * (1 + near * 0.16)); o.updateMatrix(); dark.setMatrixAt(i, o.matrix); }); dark.instanceMatrix.needsUpdate = true;
    pairs.forEach(([x, y], i) => { items[x].now.toArray(lp, i * 6); items[y].now.toArray(lp, i * 6 + 3); }); lg.attributes.position.needsUpdate = true;
  }, shift: tall => tall ? [0, 0.19] : [-0.2, 0.05] };
}

/* ==========================================================  IA : du bruit à la forme  */
function sceneMind() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80), N = isMobile ? 16000 : 46000, ball = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + 0.5) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963; ball.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); seed.set([rand(), rand(), rand()], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(ball, 3)); g.setAttribute('s', new THREE.BufferAttribute(seed, 3));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, k: { value: 0 }, px: { value: 1 }, cur: { value: V(9, 9, 9) } },
    vertexShader: `attribute vec3 s; uniform float t, k, px; uniform vec3 cur; varying float v;
      vec3 swirl(vec3 p){ return vec3(sin(p.y*1.7 + t*.21) + cos(p.z*1.3 - t*.17), sin(p.z*1.5 - t*.19) + cos(p.x*1.6 + t*.13), sin(p.x*1.4 + t*.16) + cos(p.y*1.8 - t*.2)); }
      void main(){ vec3 c = (s - .5)*vec3(15., 9., 11.); c += swirl(c*.5)*1.3; c += swirl(c.zxy)*.35;
        float own = clamp(k*1.7 - s.x*.7, 0., 1.); own = own*own*(3. - 2.*own);
        vec3 n = position; float wave = sin(n.x*4. + t*.7)*sin(n.y*5. - t*.5)*sin(n.z*4.5 + t*.6), ring = sin(n.y*26. - t*1.2);
        vec3 b = n*(2.55 + .3*wave + .02*ring), p = mix(c, b, own); p += swirl(p*.8)*.55*own*(1. - own)*2.;
        vec4 w = modelMatrix*vec4(p, 1.); vec3 d = w.xyz - cur; float f = exp(-dot(d,d)*1.1); w.xyz += normalize(d + 1e-4)*f*.75;
        vec3 wn = normalize(mat3(modelMatrix)*n), ey = normalize(cameraPosition - w.xyz); float face = dot(wn, ey);
        float lit = smoothstep(-.15, .3, face)*(.2 + 1.15*pow(max(dot(wn, normalize(vec3(-.55,.6,.5))), 0.), 1.5) + .75*pow(1. - abs(face), 3.))*(.7 + .5*wave + .25*ring);
        v = mix(.16 + .3*s.y*s.y, lit, own) + f*.6; vec4 q = viewMatrix*w; gl_PointSize = clamp(px*mix(.034, .03, own)/-q.z, 1.2, 9.); gl_Position = projectionMatrix*q; }`,
    fragmentShader: `varying float v; void main(){ float d = 1. - smoothstep(.25, .5, length(gl_PointCoord - .5)); gl_FragColor = vec4(vec3(.84,.92,1.05), d*clamp(v, 0., 1.)); ${OUT} }` });
  const cloud = new THREE.Points(g, m); cloud.frustumCulled = false; scene.add(cloud); const ray = V();
  return { scene, camera, update({ t, q, px, py, tall, unit, over }) {
    m.uniforms.t.value = t; m.uniforms.k.value = smooth(0.14, 0.5, q); m.uniforms.px.value = unit; cloud.rotation.y = t * 0.07; cloud.rotation.z = 0.2;
    camera.position.set(px * 0.5, py * 0.35, tall ? 18 : 12); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize(); m.uniforms.cur.value.copy(camera.position).addScaledVector(ray, (camera.position.z - 1.6) / -ray.z); if (!over.on) m.uniforms.cur.value.set(99, 0, 0);
  }, shift: tall => [0, tall ? 0.04 : 0.07] };
}

/* ==========================================================  Sites web : vue éclatée  */
function sceneLayers(env) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80); scene.environment = env; const W = 1600, H = 1000, F = '"Barlow", Arial, sans-serif';
  const clip = g => { g.beginPath(); g.roundRect(3, 3, W - 6, H - 6, 34); g.clip(); };
  const picture = (g, x, y, w, h) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); const s = g.createLinearGradient(x, y, x, y + h); s.addColorStop(0, '#05070b'); s.addColorStop(0.62, '#8fa3c4'); s.addColorStop(0.64, '#e9eef8'); s.addColorStop(0.67, '#1b212c'); s.addColorStop(1, '#030406'); g.fillStyle = s; g.fillRect(x, y, w, h); g.fillStyle = '#04060a'; g.beginPath(); g.ellipse(x + w / 2, y + h * 1.42, w * 0.95, h * 0.78, 0, 0, 7); g.fill(); g.restore(); };
  const draw = [
    g => { clip(g); g.fillStyle = 'rgba(12,14,18,.94)'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; for (let i = 1; i < 12; i++) { g.beginPath(); g.moveTo(i * W / 12, 0); g.lineTo(i * W / 12, H); g.stroke(); } for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(0, i * H / 8); g.lineTo(W, i * H / 8); g.stroke(); } },
    g => { g.strokeStyle = 'rgba(255,255,255,.85)'; g.fillStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 3; for (const [x, y, w, h] of [[80, 60, 1440, 70], [80, 180, 1440, 420], [80, 660, 440, 260], [580, 660, 440, 260], [1080, 660, 440, 260]]) { g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.globalAlpha = 0.28; g.stroke(); g.globalAlpha = 1; } },
    g => { picture(g, 80, 180, 1440, 420); for (const x of [80, 580, 1080]) picture(g, x, 660, 440, 190); },
    g => { g.fillStyle = '#fff'; g.font = `600 34px ${F}`; g.fillText('BELLDONN', 100, 108); g.font = `500 24px ${F}`; ['IDÉES', 'SITES', 'APPLIS', 'PROJETS'].forEach((s, i) => g.fillText(s, 960 + i * 142, 105)); g.font = `600 118px ${F}`; g.fillText('ON RÉALISE', 130, 420); g.fillText('NOS IDÉES', 130, 535); g.font = `600 28px ${F}`; ['CONCEVOIR', 'DÉVELOPPER', 'PUBLIER'].forEach((s, i) => g.fillText(s, 80 + i * 500, 900)); }
  ];
  const group = new THREE.Group(), edge = new THREE.Shape(), a = 3.2, b = 2, r = 0.07; edge.moveTo(-a + r, -b); edge.lineTo(a - r, -b); edge.quadraticCurveTo(a, -b, a, -b + r); edge.lineTo(a, b - r); edge.quadraticCurveTo(a, b, a - r, b); edge.lineTo(-a + r, b); edge.quadraticCurveTo(-a, b, -a, b - r); edge.lineTo(-a, -b + r); edge.quadraticCurveTo(-a, -b, -a + r, -b);
  const outline = new THREE.BufferGeometry().setFromPoints(edge.getPoints(8));
  const sheets = draw.map((d, i) => { const s = new THREE.Group(); const glass = new THREE.Mesh(new THREE.ShapeGeometry(edge), new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, metalness: 0, roughness: 0.16, transparent: true, opacity: i ? 0.12 : 0.5, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4), new THREE.MeshBasicMaterial({ map: canvasTexture(W, H, d), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); face.position.z = 0.01;
    const rim = new THREE.LineLoop(outline, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })); s.add(glass, face, rim); s.children.forEach((c, k) => { c.renderOrder = i * 3 + k; }); s.rim = rim; group.add(s); return s; });
  scene.add(group);
  return { scene, camera, update({ t, q, px, py, tall }) {
    const join = smooth(0.53, 0.76, q), open = smooth(0.05, 0.36, q) * (1 - join); sheets.forEach((s, i) => { s.position.z = (i - 1.5) * mix(0.03, 1.35, open) + Math.sin(t * 0.7 + i) * 0.03 * open; s.rim.material.opacity = i ? 0.75 * open : 0.75; });
    group.rotation.set(mix(-0.12, -0.5, open) - py * 0.07, mix(0.28, 0.72, open) + px * 0.14, mix(0, 0.12, open)); camera.position.set(0, 0, tall ? 29 : 19.5); camera.lookAt(0, 0, 0);
  }, shift: tall => tall ? [0, 0.18] : [0.19, 0.05] };
}

/* ==========================================================  Téléphone  */
function phoneModel(env) {
  const w = 1.46, h = 3.06, rr = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s; };
  const g = new THREE.Group(), metal = new THREE.MeshStandardMaterial({ color: 0x8f949c, metalness: 1, roughness: 0.3 }), black = new THREE.MeshPhysicalMaterial({ color: 0x030304, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 }), matte = new THREE.MeshPhysicalMaterial({ color: 0x15171b, metalness: 0.3, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  const body = new THREE.ExtrudeGeometry(rr(w - 0.05, h - 0.05, 0.215), { depth: 0.11, bevelThickness: 0.028, bevelSize: 0.025, bevelSegments: 6, curveSegments: 28 }); body.translate(0, 0, -0.055); g.add(new THREE.Mesh(body, metal));
  const front = new THREE.Mesh(new THREE.ShapeGeometry(rr(w - 0.055, h - 0.055, 0.212), 28), black); front.position.z = 0.0845; g.add(front);
  const back = new THREE.Mesh(new THREE.ShapeGeometry(rr(w - 0.055, h - 0.055, 0.212), 28).rotateY(Math.PI), matte); back.position.z = -0.0845; g.add(back);
  const sg = new THREE.ShapeGeometry(rr(w - 0.13, h - 0.13, 0.178), 28), sp = sg.attributes.position, su = sg.attributes.uv; for (let i = 0; i < sp.count; i++) su.setXY(i, sp.getX(i) / (w - 0.13) + 0.5, sp.getY(i) / (h - 0.13) + 0.5);
  const screen = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ toneMapped: false })); screen.position.z = 0.086; g.add(screen);
  const isle = new THREE.Mesh(new THREE.ExtrudeGeometry(rr(0.66, 0.68, 0.17), { depth: 0.035, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 20 }), matte); isle.rotation.y = Math.PI; isle.position.set(0.33, 1.1, -0.085); g.add(isle);
  for (const [x, y] of [[0.49, 1.26], [0.49, 0.94], [0.19, 1.1]]) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.05, 48).rotateX(Math.PI / 2), metal); ring.position.set(x, y, -0.15); const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.054, 48).rotateX(Math.PI / 2), black); lens.position.copy(ring.position); const iris = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), new THREE.MeshPhysicalMaterial({ color: 0x10182c, roughness: 0.02, clearcoat: 1 })); iris.position.set(x, y, -0.15); iris.scale.z = 0.62; g.add(ring, lens, iris); }
  for (const [x, y, l] of [[w / 2, 0.55, 0.36], [-w / 2, 0.72, 0.2], [-w / 2, 0.4, 0.2]]) { const k = new THREE.Mesh(new RoundedBoxGeometry(0.024, l, 0.05, 3, 0.011), metal); k.position.set(x, y, 0); g.add(k); }
  const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 1.15; scene.add(g);
  return { scene, g, screen };
}
const SW = 780, SH = Math.round(780 * 2.93 / 1.33);
function status(g, ink = '#fff') { g.fillStyle = ink; g.font = '600 34px "Barlow", Arial'; g.textAlign = 'left'; g.fillText('9:41', 78, 74); g.fillRect(SW - 138, 50, 52, 24); g.fillStyle = '#000'; g.beginPath(); g.roundRect(SW / 2 - 108, 30, 216, 60, 30); g.fill(); }
function homeScreen(g) {
  const s = g.createLinearGradient(0, 0, 0, SH); s.addColorStop(0, '#020306'); s.addColorStop(0.5, '#27344c'); s.addColorStop(0.605, '#a9bbd8'); s.addColorStop(0.625, '#f3f6fc'); s.addColorStop(0.64, '#0b0e14'); s.addColorStop(1, '#020203'); g.fillStyle = s; g.fillRect(0, 0, SW, SH);
  g.fillStyle = '#030407'; g.beginPath(); g.ellipse(SW / 2, SH * 1.13, SW * 1.25, SH * 0.52, 0, 0, 7); g.fill(); status(g);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '500 176px "Barlow", Arial'; g.fillText('9:41', SW / 2, 350); g.font = '500 38px "Barlow", Arial'; g.fillText(new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()), SW / 2, 190);
  g.beginPath(); g.roundRect(SW / 2 - 130, SH - 34, 260, 9, 5); g.fill();
}
/* Stickers : petites formes à visage, contour blanc */
function sticker(g, x, y, s, kind, turn) {
  g.save(); g.translate(x, y); g.rotate(turn); g.scale(s, s); const p = new Path2D();
  if (kind === 0) p.arc(0, 0, 1, 0, 7); else if (kind === 1) { for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283 - 1.571, r = i % 2 ? 0.62 : 1.12; p.lineTo(Math.cos(a) * r, Math.sin(a) * r); } p.closePath(); } else if (kind === 2) { p.moveTo(0, 0.98); p.bezierCurveTo(-1.7, -0.1, -0.85, -1.25, 0, -0.5); p.bezierCurveTo(0.85, -1.25, 1.7, -0.1, 0, 0.98); } else { p.moveTo(0, -1.15); p.bezierCurveTo(0.3, -0.6, 0.95, -0.1, 0.8, 0.45); p.bezierCurveTo(0.65, 1.1, -0.65, 1.1, -0.8, 0.45); p.bezierCurveTo(-0.95, -0.1, -0.3, -0.6, 0, -1.15); }
  g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 24; g.strokeStyle = '#fff'; g.lineWidth = 0.34; g.stroke(p); g.shadowBlur = 0; g.fillStyle = ['#ffd34d', '#ff8a5c', '#ff6f91', '#62b6ff'][kind]; g.fill(p);
  g.fillStyle = '#15161a'; for (const e of [-0.28, 0.28]) { g.beginPath(); g.ellipse(e, 0.02, 0.09, 0.13, 0, 0, 7); g.fill(); } g.strokeStyle = '#15161a'; g.lineWidth = 0.075; g.lineCap = 'round'; g.beginPath(); g.arc(0, 0.14, 0.24, 0.35, 2.8); g.stroke(); g.restore();
}
function plopScreen(g) {
  g.fillStyle = '#f4f5f8'; g.fillRect(0, 0, SW, SH); status(g, '#101114'); g.fillStyle = '#101114'; g.textAlign = 'center'; g.font = '600 52px "Barlow", Arial'; g.fillText('Plop', SW / 2, 190); g.fillStyle = '#dfe1e7'; g.fillRect(0, 232, SW, 2);
  sticker(g, 205, 420, 104, 0, -0.12); sticker(g, 560, 650, 112, 2, 0.12); sticker(g, 220, 890, 108, 3, 0.06); sticker(g, 545, 1120, 116, 1, -0.1);
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(30, SH - 350, SW - 60, 270, 56); g.fill(); [0, 1, 2, 3].forEach(k => sticker(g, 138 + k * 168, SH - 215, 54, (k + 1) % 4, 0)); g.fillStyle = '#101114'; g.beginPath(); g.roundRect(SW / 2 - 130, SH - 34, 260, 9, 5); g.fill();
}
function scenePhone(model, chat) {
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50), map = canvasTexture(SW, SH, chat ? plopScreen : homeScreen), { scene, g, screen } = model;
  return { scene, camera, update({ t, q, px, py, tall }) {
    screen.material.map = map; screen.material.needsUpdate = screen.map !== map && (screen.map = map, true);
    const k = smooth(0.08, 0.6, q);
    if (chat) g.rotation.set(-0.06 - py * 0.1, mix(0.75, -0.26, k) + px * 0.2, mix(-0.12, 0.06, k)); else g.rotation.set(mix(-0.5, -0.16, k) - py * 0.1, mix(3.75, 6.75, smooth(0.05, 0.85, q)) + px * 0.2, mix(0.5, 0.16, k));
    g.position.y = Math.sin(t * 0.6) * 0.025; camera.position.set(0, 0, tall ? (chat ? 18.5 : 14) : chat ? 7.6 : 8.4); camera.lookAt(0, 0, 0);
  }, shift: tall => tall ? [0, chat ? 0.295 : 0.2] : [chat ? 0.22 : -0.2, 0] };
}

/* ==========================================================  Rendu  */
/* ==========================================================  La skyline de Belledonne
   Relief réel (Terrain Tiles), vu depuis le Grésivaudan : nord-est à gauche, Chamrousse à droite.
   Axes : a le long de la chaîne (km depuis le Grand Pic), b en travers (positif vers l'Oisans).  */
async function rangeModel() {
  const d = await import('./belledonne.js'), GW = 500, GH = 160, raw = new Uint16Array(Uint8Array.from(atob(d.relief), c => c.charCodeAt(0)).buffer);
  const height = (a, b) => { const x = clamp((a + 15) / 50 * (GW - 1), 0, GW - 1.001), y = clamp((b + 13) / 21 * (GH - 1), 0, GH - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * GW + i; return mix(mix(raw[k], raw[k + 1], u), mix(raw[k + GW], raw[k + GW + 1], u), v) / 8000; };
  return { height, towns: d.lumieres };
}
const PEAKS = [['GRAND PIC DE BELLEDONNE', '2 977 m', 0, 0, 1], ['ROCHER BLANC', '2 927 m', 11.94, 2.94, 0], ['PIC DU FRÊNE', '2 807 m', 26.04, 1.63, 0], ['CROIX DE CHAMROUSSE', '2 253 m', -7.81, -2.75, 0]];
function sceneRidge(range) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 1, 300), { height } = range, R = rng(77), Z = 2.7, N = isMobile ? 90000 : 260000;
  const pos = new Float32Array(N * 3), inf = new Float32Array(N * 4), U = { t: { value: 0 }, px: { value: 1 }, k: { value: 0 }, cur: { value: V(0, 0, 999) } };
  for (let i = 0; i < N;) { const a = -15 + R() * 50, b = -13 + R() * 21, h = height(a, b), e = 0.35, tpi = h - (height(a - e, b) + height(a + e, b) + height(a, b - e) + height(a, b + e)) / 4; // les points se serrent sur les arêtes
    if (R() > 0.2 + 0.3 * smooth(0.6, 2.4, h) + smooth(0, 0.11, tpi)) continue;
    const s = 0.12, dx = (height(a + s, b) - height(a - s, b)) / (2 * s), dz = (height(a, b + s) - height(a, b - s)) / (2 * s), light = clamp((dx * 0.75 + dz * 0.45 + 0.35) / Math.hypot(1, dx, dz)); // lumière rasante venue du sud-ouest
    pos.set([-a, h, -b], i * 3); inf.set([smooth(0.01, 0.1, tpi), light, R(), smooth(-15, -11, a) * smooth(35, 29, a) * smooth(-13, -9.5, b)], i * 4); i++; }
  const COMMON = `uniform float t, px, k; uniform vec3 cur; float rise(vec3 p){ float g = clamp(k*1.6 - abs(p.x)*.018, 0., 1.); return ${Z.toFixed(1)}*g*g*(3. - 2.*g); }`;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('i', new THREE.BufferAttribute(inf, 4));
  const dots = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${COMMON} attribute vec4 i; varying vec3 c; varying float a;
      void main(){ vec3 p = position; vec3 d = p - cur; d.y = 0.; float near = exp(-dot(d,d)*.16), sweep = .2 + fract(t*.055)*3.6, iso = exp(-pow((p.y - sweep)*30., 2.)); p.y = p.y*rise(p) + near*.12;
        float high = smoothstep(.5, 2.7, position.y), snow = smoothstep(1.7, 2.3, position.y); vec4 m = modelViewMatrix*vec4(p, 1.);
        c = mix(vec3(.16,.34,1.), vec3(.72,.85,1.15), snow); c = mix(c, vec3(1.), i.x*snow*.75);
        a = (.09 + .62*i.y*i.y*(.3 + high) + .5*i.x*(.25 + high*high))*(.88 + .12*sin(t*1.6 + i.z*60.)) + near*.4 + iso*.22; a *= ${isMobile ? "1.7" : "1.15"}*i.w*(.25 + .75*k);
        gl_PointSize = clamp(px*(${isMobile ? ".075" : ".052"} + .026*i.x*high + .035*i.z*i.z*i.z)*(1. + near*.35)/-m.z, 1.15, 14.); gl_Position = projectionMatrix*m; }`,
    fragmentShader: `varying vec3 c; varying float a; void main(){ float d = max(1. - length(gl_PointCoord - .5)*2., 0.); gl_FragColor = vec4(c*(.9 + .4*d), min(d*(.5 + d*1.2)*a, 1.)); ${OUT} }` })); dots.frustumCulled = false; dots.renderOrder = 1;
  // Terrain noir : il cache les versants situés derrière les crêtes
  const land = new THREE.PlaneGeometry(50, 21, isMobile ? 330 : 499, isMobile ? 106 : 159); land.rotateX(-Math.PI / 2); land.translate(-10, 0, 2.5); const lp = land.attributes.position; for (let i = 0; i < lp.count; i++) lp.setY(i, height(-lp.getX(i), -lp.getZ(i)));
  const mask = new THREE.Mesh(land, new THREE.ShaderMaterial({ uniforms: U, side: THREE.DoubleSide, vertexShader: `${COMMON} void main(){ vec3 p = position; p.y = p.y*rise(p) - .07; gl_Position = projectionMatrix*modelViewMatrix*vec4(p, 1.); }`, fragmentShader: `void main(){ gl_FragColor = vec4(0., 0., 0., 1.); }` })); mask.frustumCulled = false;
  // Lumières de la vallée, autour des vraies communes
  const tp = [], ti = []; for (let i = 0; i < range.towns.length; i += 3) { const [a, b, s] = range.towns.slice(i, i + 3), n = 30 + 110 * s; for (let j = 0; j < n; j++) { const r = Math.pow(R(), 1.7) * (0.7 + s * 1.1), w = R() * 6.283, x = a + Math.cos(w) * r * 1.5, y = b + Math.sin(w) * r; if (y < -13 || y > 8 || height(x, y) > 1) continue; tp.push(-x, height(x, y) + 0.01, -y); ti.push(R() * smooth(-13, -11.5, y) * smooth(-15, -12, x)); } }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tg.setAttribute('i', new THREE.Float32BufferAttribute(ti, 1));
  const towns = new THREE.Points(tg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U, vertexShader: `${COMMON} attribute float i; varying float a; void main(){ vec3 p = position; p.y *= rise(p); vec4 m = modelViewMatrix*vec4(p, 1.); a = i*(.8 + .2*sin(t*2. + i*90.)); gl_PointSize = clamp(px*(.07 + .16*i*i)/-m.z, 1.2, 18.); gl_Position = projectionMatrix*m; }`,
    fragmentShader: `varying float a; void main(){ float d = max(1. - length(gl_PointCoord - .5)*2., 0.); gl_FragColor = vec4(vec3(1.,.9,.74)*(.9 + .4*d), min(d*(.45 + d*1.3)*a, 1.)); ${OUT} }` })); towns.frustumCulled = false; towns.renderOrder = 1;
  scene.add(mask, dots, towns);
  // Sommets
  const tags = PEAKS.filter(p => !isMobile || p[4]).map(([name, alt, a, b]) => { let top = [0, a, b]; for (let x = -0.6; x <= 0.6; x += 0.05) for (let y = -0.6; y <= 0.6; y += 0.05) { const h = height(a + x, b + y); if (h > top[0]) top = [h, a + x, b + y]; }
    const m = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, map: canvasTexture(640, 256, c => { c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '600 40px "Barlow", Arial'; c.fillText(name, 320, 50); c.globalAlpha = 0.72; c.font = '500 36px "Barlow", Arial'; c.fillText(alt, 320, 98); const l = c.createLinearGradient(0, 120, 0, 250); l.addColorStop(0, 'rgba(255,255,255,.9)'); l.addColorStop(1, 'rgba(255,255,255,.15)'); c.globalAlpha = 1; c.fillStyle = l; c.fillRect(318.5, 120, 3, 130); }) });
    const s = new THREE.Sprite(m); s.center.set(0.5, 0); s.renderOrder = 3; s.at = V(-top[1], top[0], -top[2]); scene.add(s); return s; });
  const ray = V(), T = V();
  return { scene, camera, update({ t, q, px, py, tall, unit, over }) {
    const k = smooth(0.08, 0.46, q), go = q - 0.5; U.t.value = t; U.px.value = unit; U.k.value = k; camera.fov = tall ? 34 : 24;
    const a = tall ? 1.6 : 8.8, d = tall ? 46 : 60, yaw = go * 0.5 + px * 0.1; T.set(-a - go * 5, 3.4, 0); camera.position.set(T.x + Math.sin(yaw) * d, T.y + (tall ? 6.5 : 6) + go * 6 + py * 1.6, Math.cos(yaw) * d); camera.lookAt(T); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    U.cur.value.set(0, 0, 999); if (over.on) { ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize(); for (let s = 35; s < 95; s += 0.25) { const x = camera.position.x + ray.x * s, y = camera.position.y + ray.y * s, z = camera.position.z + ray.z * s; if (z < 13 && z > -8 && x < 15 && x > -35 && y < height(-x, -z) * Z) { U.cur.value.set(x, 0, z); break; } } } // relief sous le curseur
    const size = Math.tan(camera.fov * RAD / 2) * 2 * (tall ? 0.096 : 0.118); tags.forEach((s, i) => { s.position.copy(s.at); s.position.y = s.at.y * Z + 0.15; const w = size * s.position.distanceTo(camera.position); s.scale.set(w * 2.5, w, 1); s.material.opacity = smooth(0.8 + i * 0.03, 0.97, k); });
  }, shift: tall => tall ? [0, 0.16] : [0, 0.12] };
}

/* ==========================================================  Idée, créativité, innovation
   Un seul nuage de points : une ampoule, puis un crayon qui trace Belledonne, puis un lanceur.  */
function sceneSpark(range, track) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80), N = isMobile ? 20000 : 52000, R = rng(23), GA = 2.399963;
  const cloud = () => ({ p: new Float32Array(N * 4), n: new Float32Array(N * 3), i: 0 }), put = (c, x, y, z, w, nx = 0, ny = 0, nz = 0) => { if (c.i < N) { c.p.set([x, y, z, w], c.i * 4); c.n.set([nx, ny, nz], c.i * 3); c.i++; } };
  // Surface de révolution : prof = [[rayon, hauteur], …], points répartis selon l'aire
  const turn = (c, n, prof, w, { hex = false, at = null } = {}) => { const cum = [0]; for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]) * (prof[i][0] + prof[i - 1][0] + 0.002)); let j = 1; const P = V(), M = V();
    for (let k = 0; k < n; k++) { const m = (k + 0.5) / n * cum[cum.length - 1]; while (cum[j] < m) j++; const [r0, y0] = prof[j - 1], [r1, y1] = prof[j], u = (m - cum[j - 1]) / (cum[j] - cum[j - 1]), a = k * GA, L = Math.hypot(r1 - r0, y1 - y0) || 1;
      const f = hex ? Math.floor(a / (Math.PI / 3)) * Math.PI / 3 + Math.PI / 6 : a, rr = mix(r0, r1, u) * (hex ? 0.88 / Math.cos(a - f) : 1); P.set(Math.cos(a) * rr, mix(y0, y1, u), Math.sin(a) * rr); M.set(Math.cos(f) * (y0 - y1) / L, (r1 - r0) / L, Math.sin(f) * (y0 - y1) / L); if (at) at(P, M); put(c, P.x, P.y, P.z, w, M.x, M.y, M.z); } };
  // w : 0 à 1 = surface, 2 = lumineux, 3 = flamme

  // 1. L'ampoule
  const bulb = cloud(), glass = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * 2.3; glass.push([Math.sin(a) * 1.5, 0.85 + Math.cos(a) * 1.5]); } const [gr, gy] = glass[40]; for (let i = 1; i <= 16; i++) { const u = i / 16, v = 1 - u; glass.push([v * v * gr + 2 * u * v * 0.64 + u * u * 0.6, v * v * gy + 2 * u * v * -0.62 + u * u * -1.12]); }
  turn(bulb, N * 0.56 | 0, glass, 0.55); const cap = []; for (let i = 0; i <= 60; i++) { const u = i / 60; cap.push([0.6 + 0.045 * Math.sin(u * 31.4), -1.14 - u * 0.86]); } cap.push([0.42, -2.12], [0.2, -2.24], [0.001, -2.26]); turn(bulb, N * 0.27 | 0, cap, 0.9);
  for (let k = 0, n = N * 0.03 | 0; k < n; k++) { const u = k / n, side = k % 2 ? 1 : -1; put(bulb, side * mix(0.2, 0.56, u * u), mix(-1.1, 0.72, u), 0, 0.4, 0, 0, 1); }
  while (bulb.i < N) { const u = R(), a = u * Math.PI * 22, q = R() * 6.283; put(bulb, mix(-0.56, 0.56, u) + Math.cos(q) * 0.018, 0.72 + Math.sin(u * Math.PI) * 0.26 + Math.cos(a) * 0.1 + Math.sin(q) * 0.018, Math.sin(a) * 0.1, 2); }

  // 2. Le crayon et son trait : la vraie silhouette de Belledonne
  const pen = cloud(), X0 = -3.5, X1 = 1.15, sky = x => { const a = mix(17, -9, (x - X0) / (X1 - X0)); let h = 0; for (let b = -4; b < 6; b += 0.25) h = Math.max(h, range.height(a, b)); return (h - 2.3) * 1.15 - 1.15; }, line = Array.from({ length: 600 }, (_, i) => sky(mix(X0, X1, i / 599)));
  const tip = V(X1, line[599], 0), tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, 0, -0.72)), lay = (P, M) => { P.applyQuaternion(tilt).add(tip); M.applyQuaternion(tilt); };
  turn(pen, N * 0.012 | 0, [[0.001, 0], [0.085, 0.24]], 1.0, { at: lay }); turn(pen, N * 0.1 | 0, [[0.085, 0.24], [0.33, 0.95]], 0.45, { at: lay }); turn(pen, N * 0.46 | 0, [[0.33, 0.95], [0.33, 3.7]], 0.85, { hex: true, at: lay });
  const band = []; for (let i = 0; i <= 40; i++) band.push([0.315 + 0.02 * Math.sin(i / 40 * 25), 3.7 + i / 40 * 0.34]); turn(pen, N * 0.08 | 0, band, 1, { at: lay }); turn(pen, N * 0.06 | 0, [[0.3, 4.04], [0.3, 4.3], [0.24, 4.4], [0.12, 4.44], [0.001, 4.45]], 0.5, { at: lay });
  while (pen.i < N) { const u = R(), g = u * 599, i = Math.min(g | 0, 598), y = mix(line[i], line[i + 1], g - i), body = R() < 0.45, d = body ? Math.pow(R(), 1.6) * 0.9 : 0; put(pen, mix(X0, X1, u), y - d + (R() - 0.5) * 0.022, (R() - 0.5) * 0.04, body ? 0.3 * (1 - d) * smooth(0, 0.12, u) : 2 * (0.5 + 0.5 * smooth(0, 0.15, u)), 0, 0, 1); }

  // 3. Le lanceur
  const ship = cloud(), nose = (r, y, h) => Array.from({ length: 17 }, (_, i) => { const u = i / 16; return [Math.max(r * Math.sqrt(1 - u * u) * (1 - 0.12 * u), 0.001), y + h * u]; }).reverse();
  turn(ship, N * 0.12 | 0, nose(0.4, 1.75, 0.95), 1); turn(ship, N * 0.08 | 0, [[0.4, 1.75], [0.4, 1.1], [0.36, 1.02]], 0.9); turn(ship, N * 0.28 | 0, [[0.36, 1.0], [0.36, 0.52], [0.33, 0.5], [0.33, 0.47], [0.36, 0.45], [0.36, -1.5]], 0.7); turn(ship, N * 0.03 | 0, [[0.14, -1.5], [0.17, -1.62], [0.25, -1.8]], 0.9);
  for (let b = 0; b < 4; b++) { const a = b * Math.PI / 2 + 0.6, bx = Math.cos(a) * 0.59, bz = Math.sin(a) * 0.59, at = P => { P.x += bx; P.z += bz; }; turn(ship, N * 0.022 | 0, nose(0.2, 0.05, 0.42), 1, { at }); turn(ship, N * 0.055 | 0, [[0.2, 0.05], [0.2, -1.62], [0.13, -1.66], [0.19, -1.82]], 0.8, { at }); }
  while (ship.i < N) { const b = R() * 5 | 0, a = b * Math.PI / 2 + 0.6, o = b < 4 ? 0.59 : 0, q = R() * 6.283, d = Math.sqrt(R()) * 0.13; put(ship, Math.cos(a) * o + Math.cos(q) * d, R(), Math.sin(a) * o + Math.sin(q) * d, 3, Math.cos(q) * d, 0, Math.sin(q) * d); }

  const g = new THREE.BufferGeometry(), seed = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) seed[i] = R(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('s', new THREE.BufferAttribute(seed, 3));
  [bulb, pen, ship].forEach((c, k) => { g.setAttribute('p' + k, new THREE.BufferAttribute(c.p, 4)); g.setAttribute('n' + k, new THREE.BufferAttribute(c.n, 3)); });
  const U = { t: { value: 0 }, px: { value: 1 }, on: { value: 0 }, k: { value: 0 }, size: { value: 1 }, off: { value: 0 }, fade: { value: 1 }, dir: { value: 1 }, cur: { value: V(99, 0, 0) }, yaw: { value: V() } };
  // Trajet d'un point pour un instant donné (on : arrivée, k : 0 ampoule, 1 crayon, 2 lanceur). Les traînées relisent le même trajet un peu plus tôt.
  const PATH = `attribute vec4 p0, p1, p2; attribute vec3 n0, n1, n2, s; uniform float t, px, on, k, size, off, fade, dir; uniform vec3 cur, yaw; varying vec3 c; varying float a;
      vec3 spin(vec3 v, float r){ float q = cos(r), w = sin(r); return vec3(v.x*q + v.z*w, v.y, v.z*q - v.x*w); }
      float ease(float x){ x = clamp(x, 0., 1.); return x*x*(3. - 2.*x); }
      vec3 h3(float n){ return fract(sin(vec3(n*12.99 + 1.3, n*78.23 + 4.1, n*37.72 + 2.7))*437.585); }
      vec3 ball(){ float z = s.z*2. - 1., q = s.x*251.3, r = sqrt(max(1. - z*z, 0.)); return vec3(r*cos(q), r*sin(q), z); }
      vec3 comet(float u){ float r = mix(8.5, 1., pow(u, .62)), q = u*8.2; float th = floor(s.y*26.)*.2417 + q*1.6 + s.z*.25, w = (.05 + .5*fract(floor(s.y*26.)*.618))*(.55 + .9*(1. - u)) + .25*s.z*s.z*s.z; return vec3(-cos(q)*r, sin(q*1.1 - .25)*r*.34 + .2, sin(q)*r*.3) + vec3(cos(th)*.6, sin(th), cos(th)*.8)*w; }
      vec3 strand(float u){ float h = floor(s.y*34.); vec3 m = h3(h), o = h3(h + 51.), x = normalize(m - .5), y = normalize(cross(x, vec3(.31, .9, .2))), z = cross(x, y); float q = 6.283*(u*(.75 + .6*o.x) + m.y), r = 1.5 + 2.1*o.y, w = q*13. + step(.5, s.z)*3.1416;
        return (o - .5)*vec3(3., 1.8, 1.6) + (y*cos(q) + z*sin(q)*.8)*r + x*sin(q*2. + h)*.5 + (y*cos(w) + x*sin(w))*.075 + (s.zxy - .5)*.05; }
      vec3 place(float K, float On, out vec3 mixer, out float g){
        vec3 q0 = spin(p0.xyz, yaw.x), q1 = spin(p1.xyz, yaw.y)*.85 - vec3(.6,.35,0.), q2 = p2.xyz;
        float lift = ease((K - 1.74)*4.), f = fract(q2.y + t*(.55 + .35*s.z)); if(p2.w > 2.5){ q2.y = -1.82 - f*2.9*(.6 + .4*s.x)*lift; q2.xz += n2.xz*f*(1.5 + 9.*f) + (s.xy - .5)*f*f*.7; }
        q2 = spin(q2, yaw.z); q2.y += lift*.32 - .1; q2 *= .95; q2.y += off;
        float x0 = clamp(On*1.4 - s.x*.4, 0., 1.), x1 = clamp(K*1.22 - s.x*.22, 0., 1.), x2 = clamp((K - 1.)*1.08 - s.z*.08, 0., 1.), g0, g1, g2; vec3 p;
        // 1. Une comète entre par la gauche, s'enroule et devient l'ampoule
        float e = ease((x0 - .52)/.48); p = mix(comet(x0), q0, e); g0 = 1. - e;
        // 2. L'ampoule se défait en filaments torsadés, qui se resserrent en crayon
        float w = ease(x1/.42)*(1. - ease((x1 - .56)/.44)); p = mix(mix(p, q1, ease((x1 - .3)/.4)), strand(s.x*.5 + x1*.95), w); g1 = w;
        // 3. Tout tombe en spirale dans un seul point, qui éclate et laisse le lanceur
        if(x2 > 0.){ float d = ease(x2/.36), v = clamp((x2 - .44)/.56, 0., 1.), q = d*d*(5. + 3.*s.x), r = 1. - d; vec3 m = vec3(p.x*cos(q) - p.y*sin(q), p.x*sin(q) + p.y*cos(q), p.z)*r + ball()*.05*d*s.y;
          float far = (1. - pow(1. - min(v*1.55, 1.), 3.))*(.9 + 4.6*s.y*s.y); m += ball()*far*step(.0001, v); m.y -= v*v*1.5*s.y; float z = ease((v - .3 - .16*s.y)/.5); p = mix(m, q2, z); g2 = d*(1. - z); } else g2 = 0.;
        g = max(max(g0, g1), g2); mixer = vec3(x0, ease((x1 - .35)/.3), ease((x2 - .44)/.3)); return p; }`;
  const dots = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${PATH}
      float shade(vec3 n, vec3 e, float w){ float f = dot(n, e); return smoothstep(-.05, .3, f)*w*(.1 + 1.0*pow(max(dot(n, normalize(vec3(-.6,.45,.55))), 0.), 1.6) + .16*max(f, 0.)) + w*.8*pow(1. - min(abs(f), 1.), 4.); }
      void main(){
        vec3 m; float go; vec3 p = place(k, on, m, go); float A = m.y, B = m.z, O = smoothstep(0., .1, m.x), flame = step(2.5, p2.w), lift = ease((k - 1.74)*4.), f = fract(p2.y + t*(.55 + .35*s.z)), plume = flame*pow(1. - f, 1.7)*lift;
        vec3 far = (s - .5)*vec3(15., 9., 10.); far += sin(far.yzx*1.6 + t*.25)*.4; p = mix(far, p, O); vec4 w = modelMatrix*vec4(p*mix(1., size, O), 1.);
        vec3 d = w.xyz - cur; float near = exp(-dot(d,d)*2.2); w.xyz += normalize(d + 1e-4)*near*.42*(1. - B); vec3 e = normalize(cameraPosition - w.xyz);
        float pulse = .82 + .18*sin(t*2.3), run = exp(-pow((p1.x + 3.6 - fract(t*.16)*6.)*3., 2.));
        float a0 = p0.w > 1.5 ? 1.5*pulse : shade(spin(n0, yaw.x), e, p0.w) + .22*exp(-length(p0.xyz - vec3(0.,.8,0.))*.9)*pulse;
        float a1 = p1.w > .99 && n1.z > .99 ? .62*p1.w*.5 + .9*run : n1.z > .99 ? p1.w*.5 + run*.12 : shade(spin(n1, yaw.y), e, p1.w); float a2 = flame > .5 ? plume*.85 : shade(spin(n2, yaw.z), e, p2.w);
        a = mix(mix(a0, a1, A), a2, B); a = mix(a, (.2 + .5*s.z*s.z)*mix(.2, 1., ease(on*4. - 3.))*(1. - .72*smoothstep(1.05, 1.3, k)*(1. - smoothstep(1.4, 1.55, k))), go); a = mix(.1 + .25*s.y*s.y, a, O) + near*.4; a *= fade;
        vec3 cool = vec3(.84,.92,1.08), warm = vec3(1.,.6,.24); float hot = mix(mix(step(1.5, p0.w), 0., A), flame*(1. - f*.8), B)*(1. - go); c = mix(cool, warm, hot*O); c = mix(c, vec3(.42,.6,1.1), flame*B*smoothstep(.35, .9, f)*(1. - go));
        vec4 v = viewMatrix*w; gl_PointSize = clamp(px*(.028 + .012*hot + .02*flame*B*f*(1. - go))/-v.z, 1.2, 9.); gl_Position = projectionMatrix*v; }`,
    fragmentShader: `varying vec3 c; varying float a; void main(){ float d = 1. - smoothstep(.22, .5, length(gl_PointCoord - .5)); gl_FragColor = vec4(c, d*clamp(a, 0., 1.)); ${OUT} }` })); dots.frustumCulled = false;
  // Les traînées : un fil de lumière derrière une partie des points, visible seulement quand ils voyagent
  const NT = isMobile ? 3200 : 9000, SEG = isMobile ? 7 : 10, tg = new THREE.InstancedBufferGeometry(), lag = [], skip = N / NT; for (let i = 0; i < SEG; i++) lag.push(i / SEG, 0, 0, (i + 1) / SEG, 0, 0);
  tg.setAttribute('position', new THREE.Float32BufferAttribute(lag, 3)); tg.instanceCount = NT;
  for (const key of ['p0', 'p1', 'p2', 'n0', 'n1', 'n2', 's']) { const src = g.attributes[key], z = src.itemSize, out = new Float32Array(NT * z); for (let i = 0; i < NT; i++) { const j = Math.floor(i * skip) * z; for (let m = 0; m < z; m++) out[i * z + m] = src.array[j + m]; } tg.setAttribute(key, new THREE.InstancedBufferAttribute(out, z)); }
  const trails = new THREE.LineSegments(tg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: `${PATH} void main(){ float l = position.x*(.035 + .05*s.z)*dir; vec3 m; float g, h; vec3 p = place(k, on, m, h); float live = smoothstep(.03, .14, m.x), K = k - (on < 1. ? 0. : l), On = on < 1. ? clamp(on - l, .0, 1.) : 1.; p = place(K, On, m, g); p.y -= off*position.x*.3*step(1.9, k);
        vec4 w = modelMatrix*vec4(p*size, 1.); a = max(h*live, min(off*.5, .7))*pow(1. - position.x, 1.5)*(.16 + .5*s.z*s.z)*mix(.3, 1., step(1., on))*(1. - .6*smoothstep(1.1, 1.3, k)*(1. - smoothstep(1.4, 1.5, k)))*fade*${isMobile ? '1.3' : '1.'}; c = mix(vec3(.72,.84,1.1), vec3(1.), s.y); gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 c; varying float a; void main(){ gl_FragColor = vec4(c, clamp(a, 0., 1.)); ${OUT} }` })); trails.frustumCulled = false;
  const NL = isMobile ? 26 : 64, pick = (geo, inst, rep) => { for (const key of ['p0', 'p1', 'p2', 'n0', 'n1', 'n2', 's']) { const src = g.attributes[key], z = src.itemSize, out = new Float32Array(NL * rep * z); for (let i = 0; i < NL * rep; i++) { const j = Math.floor(((i / rep | 0) * 0.618034 % 1) * N * 0.96) * z; for (let m = 0; m < z; m++) out[i * z + m] = src.array[j + m]; } geo.setAttribute(key, new THREE.BufferAttribute(out, z)); } return geo; };
  const ends = (rep, vals) => { const q = new Float32Array(NL * rep * 3); for (let i = 0; i < NL * rep; i++) q.set([vals[i % rep], (i / rep | 0), 0], i * 3); const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(q, 3)); return pick(b, 0, rep); };
  const names = canvasTexture(1024, 1024, c => { c.fillStyle = '#fff'; c.font = '500 34px ui-monospace, Consolas, Menlo, monospace'; c.textBaseline = 'middle'; for (let i = 0; i < 16; i++) c.fillText(`${['comete', 'trait', 'eclat', 'point'][i % 4]}(${(i * 37 + 11) % 97})`, (i % 4) * 256 + 4, (i >> 2) * 256 + 128); });
  U.hub = { value: new THREE.Vector2(0, 0) }; U.link = { value: 0 }; U.vw = { value: 1200 }; U.names = { value: names };
  const LINK = `${PATH} uniform vec2 hub; uniform float link, vw; varying vec2 cell;
      void main(){ vec3 m; float h; vec3 p = place(k, on, m, h); float id = position.y, w = pow(max(sin(t*.55 + id*2.399), 0.), 3.), show = mix(step(.86, fract(id*.618))*.75, w, .75); vec4 v = projectionMatrix*viewMatrix*modelMatrix*vec4(p*size, 1.);
        a = link*fade*smoothstep(.15, .4, m.x)*show*(1. - smoothstep(.2, 2., off))*(.55 + .45*h)*(1. - .8*smoothstep(1.2, 1.36, k)*(1. - smoothstep(1.42, 1.5, k))); c = vec3(.9,.95,1.05); cell = vec2(mod(id, 4.), floor(mod(id, 16.)/4.));`;
  const wire = (geo, kind, tail, frag) => { const m = new THREE[kind](geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: U, vertexShader: LINK + tail, fragmentShader: `uniform sampler2D names; varying vec3 c; varying vec2 cell; varying float a; void main(){ ${frag} ${OUT} }` })); m.frustumCulled = false; m.renderOrder = 4; return m; };
  const wires = wire(ends(2, [0, 1]), 'LineSegments', ` a *= .34; gl_Position = position.x > .5 ? vec4(hub, 0., 1.) : v; }`, `gl_FragColor = vec4(c, a);`);
  const marks = wire(ends(1, [0]), 'Points', ` gl_PointSize = px*${isMobile ? '.062' : '.085'}; v.x += .43*gl_PointSize*2./vw*v.w; gl_Position = v; }`, // un petit carré, et le nom de l'appel à sa droite
    `vec2 q = gl_PointCoord - .5; float e = max(abs(q.x + .43), abs(q.y)), box = step(e, .05)*step(.034, e); vec2 uv = (cell + vec2(clamp(q.x + .35, 0., 1.)*1.17, .5 + clamp(q.y, -.2, .2)*1.17))/4.; float name = q.x > -.35 ? texture2D(names, vec2(uv.x, 1. - uv.y)).a : 0.; gl_FragColor = vec4(c, a*max(box, name*.85));`);
  const solid = new THREE.Group(), hide = new THREE.MeshBasicMaterial({ colorWrite: false }), tube = (r, h, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), hide); m.position.set(x, y, z); m.renderOrder = -2; solid.add(m); }; // masque l'arrière du lanceur
  tube(0.32, 3.4, 0, 0.2, 0); for (let b = 0; b < 4; b++) { const a = b * Math.PI / 2 + 0.6; tube(0.16, 1.6, Math.cos(a) * 0.59, -0.8, Math.sin(a) * 0.59); } scene.add(solid);
  const halo = glow(1, 0xffb060, 2.6); halo.renderOrder = -1; const flash = glow(1, 0xdfeaff, 3.2); scene.add(halo, flash, trails, dots, wires, marks); const ray = V(); let kk = 0, arrive = 0, seen = -9e9;
  return { scene, camera, N, clouds: [bulb, pen, ship], U, state: () => ({ k: kk, arrive, goal: kk }), update({ t, dt, q, px, py, tall, unit, over }) {
    const b = track.getBoundingClientRect(), pin = Math.max(b.height - innerHeight, 1), all = clamp(-b.top / pin), go = clamp(all / 0.76), goal = all < 0.25 ? 0 : all < 0.52 ? 1 : 2, here = b.top < innerHeight * 0.55 ? 1 : 0, now = performance.now();
    // Le défilement choisit la forme ; la transition, elle, se joue seule et jusqu'au bout
    if (still || now - seen > 500) { kk = goal; arrive = still || b.top < -innerHeight * 0.3 ? 1 : 0; } seen = now;
    const gap = goal - kk, rush = Math.max(1, Math.abs(gap)) * (all > 0.69 ? 2.2 : 1), step = dt / 2.9 * rush; if (arrive >= 1 || gap < 0) kk = Math.abs(gap) <= step ? goal : kk + Math.sign(gap) * step; arrive = clamp(arrive + (here ? 1 : -1) * dt / (goal > 0 ? 1.2 : 2.6));
    const k = kk, off = Math.pow(clamp((all - 0.7) / 0.12), 2) * 9 * smooth(1.8, 2, k); U.dir.value = gap < 0 || !here ? -1 : 1; U.fade.value = 1 - smooth(0.795, 0.82, all);
    U.t.value = t; U.px.value = unit; U.k.value = k; U.off.value = off; U.on.value = arrive; U.size.value = tall ? 0.72 : 1;
    U.yaw.value.set(t * 0.12 + px * 0.5, Math.sin(t * 0.25) * 0.1 + px * 0.25, t * 0.16 + px * 0.5); camera.position.set(px * 0.4, py * 0.35, tall ? 14.5 : 11.2); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const lit = smooth(0.7, 1, arrive) * (1 - smooth(0, 0.3, k)), fire = smooth(1.82, 2, k) * U.fade.value, boom = smooth(1.2, 1.4, k) * (1 - smooth(1.43, 1.75, k)); flash.quaternion.copy(camera.quaternion); flash.material.uniforms.a.value = boom * 0.9; flash.scale.setScalar((1.2 + 7 * smooth(1.4, 1.52, k)) * U.size.value); halo.quaternion.copy(camera.quaternion); halo.material.uniforms.a.value = Math.max(lit * (0.26 + 0.05 * Math.sin(t * 2.3)), fire * 0.3); halo.position.set(0, (fire > 0 ? off - 1.9 : 0.8) * U.size.value, 0); halo.scale.setScalar((fire > 0 ? 3 : 5.4) * U.size.value);
    solid.visible = k > 1.97; const rise = smooth(0, 1, (k - 1.74) * 4); solid.rotation.y = U.yaw.value.z; solid.scale.setScalar(0.95 * U.size.value); solid.position.y = ((rise * 0.32 - 0.1) * 0.95 + off) * U.size.value;
    ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize(); U.cur.value.copy(camera.position).addScaledVector(ray, (camera.position.z - 0.8) / -ray.z); if (!over.on) U.cur.value.set(99, 0, 0);
  }, shift: tall => tall ? [0, 0.1] : [0.17, 0.02] };
}

/* ==========================================================  Qui ne tente rien n'a rien
   Des essais qui retombent, chacun un peu plus loin, et un dernier qui ne retombe pas.  */
function sceneTry() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120), R = rng(58), M = 11, PER = isMobile ? 420 : 900, LAST = isMobile ? 2600 : 6000, DUR = 12;
  const start = V(-4.6, 0, 0), hits = Array.from({ length: M }, () => V(99, 0, -9)), U = { t: { value: 0 }, px: { value: 1 }, k: { value: 0 }, now: { value: 0 }, hits: { value: hits }, cur: { value: V(99, 0, 0) } };
  const tries = Array.from({ length: M }, (_, i) => { const d = 1.1 + i * 0.62 + R() * 0.35, a = (i % 2 ? 1 : -1) * (0.12 + R() * 0.42); return { x: Math.cos(a) * d, z: Math.sin(a) * d, h: 0.7 + i * 0.2 + R() * 0.5, at: i / (M + 3.4) }; });
  const at = (i, u, o) => { if (i < M) { const q = tries[i]; return o.set(start.x + q.x * u, 4 * q.h * u * (1 - u), q.z * u); } return o.set(start.x + 9.4 * u - 0.6 * u * u, 0.9 * u + 5.7 * Math.pow(u, 2.3), -1.8 * u); };
  // Le sol, une nappe de points
  const GX = isMobile ? 150 : 270, GZ = isMobile ? 80 : 130, gp = new Float32Array(GX * GZ * 3); for (let j = 0, n = 0; j < GZ; j++) for (let i = 0; i < GX; i++, n += 3) { const v = j / (GZ - 1); gp.set([mix(-17, 17, (i + (j % 2) * 0.5) / (GX - 1)), 0, mix(7, -20, Math.pow(v, 1.15))], n); }
  const HEAD = `uniform float t, px, k, now; uniform vec3 cur; uniform vec3 hits[${M}];`, gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const dot = `varying vec3 c; varying float a; void main(){ float d = max(1. - length(gl_PointCoord - .5)*2., 0.); gl_FragColor = vec4(c*(.9 + .4*d), min(d*(.5 + d*1.2)*a, 1.)); ${OUT} }`, mat = v => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U, vertexShader: HEAD + v, fragmentShader: dot });
  const ground = new THREE.Points(gg, mat(`varying vec3 c; varying float a; void main(){ vec3 p = position; float ring = 0., spot = 0.;
      for(int i = 0; i < ${M}; i++){ vec3 h = hits[i]; float age = h.z, d = distance(p.xz, h.xy); if(age > 0.){ ring += exp(-pow((d - age*1.5)*3.4, 2.))*exp(-age*1.1); spot += exp(-d*d*16.)*.55; } }
      float near = exp(-dot(p.xz - cur.xz, p.xz - cur.xz)*.55), wave = sin(p.x*.8 + t*.5)*sin(p.z*.7 - t*.4); p.y = wave*.06 + ring*.26 + near*.16; vec4 m = modelViewMatrix*vec4(p, 1.);
      a = (.34 + .2*wave + ring*.9 + spot + near*.45)*smoothstep(-20., -8., p.z)*smoothstep(17., 9., abs(p.x))*smoothstep(7., 3., p.z)*k; c = mix(vec3(.36,.52,1.), vec3(1.), clamp(ring + spot + near*.6, 0., 1.));
      gl_PointSize = clamp(px*(.042 + .03*ring)/-m.z, 1.2, 9.); gl_Position = projectionMatrix*m; }`));
  // Les trajectoires : u = position sur la courbe, départ dans le cycle, durée du vol, dernier essai
  const n = M * PER + LAST, tp = new Float32Array(n * 3), ti = new Float32Array(n * 4), P = V(); let c = 0;
  for (let i = 0; i <= M; i++) { const N = i < M ? PER : LAST, w = i < M ? 0.012 : 0.05; for (let j = 0; j < N; j++, c++) { const u = (j + R()) / N; at(i, u, P); const f = Math.sqrt(-2 * Math.log(1 - R() * 0.98)) * w * (i < M ? 1 : 0.5 + u), q = R() * 6.283; tp.set([P.x + Math.cos(q) * f * 0.6, P.y + Math.sin(q) * f, P.z + Math.cos(q) * f], c * 3); ti.set([u, i < M ? tries[i].at : (M + 0.4) / (M + 3.4), i < M ? 0.09 + i * 0.004 : 0.17, i < M ? 0 : 1], c * 4); } }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(tp, 3)); tg.setAttribute('i', new THREE.BufferAttribute(ti, 4));
  const trails = new THREE.Points(tg, mat(`attribute vec4 i; varying vec3 c; varying float a; void main(){ float age = (now - i.y)/i.z, last = i.w, d = age - i.x, on = step(0., d), head = on*exp(-d*mix(9., 6., last));
      float keep = mix(.2 + .1*sin(i.x*60.), .3 + .22*i.x, last); a = (on*keep + head*1.2)*k*(1. - smoothstep(.965, 1., now)); a *= mix(1., smoothstep(0., .1, i.x)*.6 + .4, last);
      vec4 m = modelViewMatrix*vec4(position, 1.); c = mix(mix(vec3(.5,.66,1.05), vec3(1.), last), vec3(1.,.66,.3), head*mix(.75, .55, last)); gl_PointSize = clamp(px*(.026 + .002*last + .05*head)/-m.z, 1.2, 13.); gl_Position = projectionMatrix*m; }`));
  // Le ciel
  const S = isMobile ? 260 : 600, sp = [], ss = []; for (let i = 0; i < S; i++) { sp.push((R() - 0.5) * 70, 1 + R() * 24, -26 - R() * 8); ss.push(R()); } const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('s', new THREE.Float32BufferAttribute(ss, 1));
  const stars = new THREE.Points(sg, mat(`attribute float s; varying vec3 c; varying float a; void main(){ vec4 m = modelViewMatrix*vec4(position, 1.); a = k*(.12 + .75*s*s*s)*(.75 + .25*sin(t*(1. + s*2.) + s*90.)); c = vec3(.85,.92,1.1); gl_PointSize = clamp(px*(.05 + .13*s*s*s*s)/-m.z, 1.2, 9.); gl_Position = projectionMatrix*m; }`));
  [ground, trails, stars].forEach(m => { m.frustumCulled = false; }); const spark = glow(1, 0xffc27a, 2.2), core = glow(1, 0xffffff, 3); scene.add(ground, trails, stars, spark, core); const ray = V(); let t0 = 0;
  const WU = { head: { value: V() }, hub: { value: new THREE.Vector2() }, a: { value: 0 } }, wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
  const wire = new THREE.LineSegments(wg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: WU, vertexShader: `uniform vec3 head; uniform vec2 hub; void main(){ gl_Position = position.x > .5 ? vec4(hub, 0., 1.) : projectionMatrix*viewMatrix*vec4(head, 1.); }`, fragmentShader: `uniform float a; void main(){ gl_FragColor = vec4(vec3(.9,.95,1.05), a); ${OUT} }` })); wire.frustumCulled = false; scene.add(wire);
  const info = { i: 0, u: 0 };
  return { scene, camera, WU, info, update({ t, q, px, py, tall, unit, over }) {
    if (q < 0.12 || q > 0.94) t0 = t; const now = still ? 0.93 : (Math.max(t - t0 - 0.6, 0) / DUR) % 1; U.t.value = t; U.px.value = unit; U.now.value = now; U.k.value = smooth(0.08, 0.4, q); // mouvement réduit : tous les essais sont déjà tracés
    tries.forEach((w, i) => { const age = (now - w.at - 0.09 - i * 0.004) * DUR; hits[i].set(start.x + w.x, w.z, age > 0 ? age : -9); });
    camera.fov = tall ? 50 : 34; camera.position.set((q - 0.5) * 3 + px * 0.7 - (tall ? 0.2 : 0), 2.5 + (q - 0.5) * 1.6 + py * 0.5, tall ? 22 : 13.5); camera.lookAt(tall ? -0.2 : 0, 2, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    let i = M, u = (now - (M + 0.4) / (M + 3.4)) / 0.17; for (let j = 0; j < M; j++) { const v = (now - tries[j].at) / (0.09 + j * 0.004); if (v >= 0 && v < 1) { i = j; u = v; } }
    const live = u >= 0 && (i === M || u < 1), f = i === M ? 1 : 0.42; at(i, clamp(u), P); const end = i === M ? 1 + 0.12 * Math.sin(t * 3) : 1; [spark, core].forEach((g, z) => { g.position.copy(P); g.quaternion.copy(camera.quaternion); g.scale.setScalar((z ? 0.55 : 2.3) * f * end); g.material.uniforms.a.value = live ? U.k.value * (z ? 1 : 0.5) * (1 - smooth(0.965, 1, now)) : 0; });
    WU.head.value.copy(P); WU.a.value = live ? U.k.value * 0.5 * (1 - smooth(0.9, 0.96, now)) : 0; info.i = i; info.u = clamp(u);
    U.cur.value.set(99, 0, 0); if (over.on) { ray.set(over.x, over.y, 0.5).unproject(camera).sub(camera.position).normalize(); if (ray.y < -0.02) U.cur.value.copy(camera.position).addScaledVector(ray, -camera.position.y / ray.y); }
  }, shift: tall => tall ? [0, 0.14] : [0.13, 0.17] };
}

/* ==========================================================  Le code qui défile
   Une ligne = [retrait, texte]. « # » devient un nombre qui change, « ! » en tête marque un appel relié aux particules.  */
const CODE = [
  [[0, 'def idee(u, t):'], [1, 'r = mix(8.5, 1.0, u ** 0.62)'], [1, '!q[@] = comete(u, $, $)'], [1, '!q[@] = comete(v, $, $)'], [1, 'p += spirale(r, #)'], [0, 'for i, p in enumerate(points):'], [1, 'p = mix(p, verre[i], #)'], [1, 'if p.y < -1.12:'], [2, '!culot(q[@], #)'], [0, 'z += eclaire(filament, #)'], [0, 'if lumiere > k2:'], [1, 'garde(idee)'], [0, 'x, y = montre(ampoule, #)']],
  [[0, 'for h in range(34):'], [1, '!q[@] = filament(h, $, $)'], [1, '!q[@] = filament(h, $, $)'], [1, 'w = tresse(u * 13.0, #)'], [0, 'def trait(a, k5):'], [1, 'y = relief(belledonne, a)'], [1, 'return y * #'], [0, 'for x in papier[::8]:'], [1, '!trace(q[@], $, $)'], [1, 'mine -= 0.001'], [0, 'p = resserre(p, crayon, #)'], [0, 'if forme < k4:'], [1, 'recommence(trait)']],
  [[0, 'def eclat(q, k5):'], [1, 'd = vitesse(t / 0.36)'], [1, 'p = spirale(p, #)'], [1, 'if rayon < 0.05:'], [2, '!eclate(q[@], $, $)'], [2, '!eclate(q[@], $, $)'], [0, 'p.y -= gravite * #'], [0, 'for b in propulseurs:'], [1, '!assemble(q[@], b, $)'], [1, 'b.poussee = #'], [0, 'if pret(lanceur):'], [1, '!allume(moteurs, #)'], [1, 'decolle()']],
  [[0, 'for n in range(11):'], [1, 'h = 0.7 + n * 0.2'], [1, '!essai = lance(q[@], #)'], [1, 'if essai.retombe:'], [2, 'apprends(essai)'], [2, 'continue'], [0, 'while True:'], [1, '!lance(perfectionne(essai), #)'], [1, 'distance += #'], [0, 'if distance < k7:'], [1, 'recommence()'], [0, 'else:'], [1, 'vise(plus_loin)']]
];
const CALLS = ['comete', 'trait', 'eclat', 'essai'];
function codePanel(panel, clouds) {
  const el = document.createElement('canvas'); el.className = 'code'; el.setAttribute('aria-hidden', 'true'); panel.prepend(el); const c = el.getContext('2d'), steps = panel.querySelector('.steps'), R = rng(90), FONT = 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace';
  let W = 0, H = 0, tall = false, fs = 13, lh = 20, cw = 8, n = 0, rows = [], list = [], next = 0, at = 0, part = -1, num = 1207, drawn = -1, roll = 0, gone = 0; const hub = { x: 0, y: 0 }, size = { w: 0, h: 0 };
  const int = (a, b) => a + Math.floor(R() * (b - a)), fill = s => s.replace(/@/g, () => int(10, 99)).replace(/\$/g, () => int(100, 990));
  const push = () => { const src = CODE[part]; if (at % src.length === 0 || R() < 0.12) num = int(200, 4900); let [d, txt] = src[at++ % src.length]; const call = txt[0] === '!'; if (call) txt = txt.slice(1); rows.push({ d, txt: fill(txt), call, num: num++, t, v: int(1, 9) + R(), f: 0.6 + R() * 2 }); list.push([`${CALLS[part]}(${String(int(0, 99)).padStart(2, '0')})`, t]); if (rows.length > n + 2) rows.shift(); };
  function fit(w, h, tl) { size.w = w; size.h = h; tall = tl; const top = tall ? 70 : 92, left = Math.max(20, Math.min(88, w * 0.046)), room = tall ? h * 0.15 : Math.max(steps.offsetTop - top - 34, 120); fs = tall ? 10.5 : w > 1500 ? 15 : 13; lh = Math.round(fs * 1.52); n = Math.max(4, Math.min(tall ? 6 : 22, Math.floor(room / lh) - 2)); W = Math.round(tall ? Math.min(w - left * 2, 560) : Math.min(w * 0.47, fs * 47)); H = (n + 2) * lh;
    const dpr = Math.min(devicePixelRatio, 2); el.width = W * dpr; el.height = H * dpr; el.style.cssText = `left:${left}px;top:${top}px;width:${W}px;height:${H}px`; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.textBaseline = 'middle'; c.font = `500 ${fs}px ${FONT}`; cw = c.measureText('0').width; hub.x = left + W; hub.y = top + (tall ? H : H * 0.62); hub.bx = W; hub.by = hub.y - top; rows = rows.slice(-n); drawn = -1; }
  let t = 0;
  return { hub, size, draw(time, w, h, tl, { k, arrive, step, busy, head }) {
    if (w !== size.w || h !== size.h || tl !== tall) fit(w, h, tl); t = time; el.style.opacity = smooth(0.1, 0.5, arrive);
    if (step !== part) { part = step; at = 0; next = Math.min(next, t); }
    if (still) { if (drawn === step) return; rows = []; at = 0; while (rows.length < n) { push(); rows[rows.length - 1].t = -9; } drawn = step; }
    else { if (!rows.length) { while (rows.length < n - 2) { push(); rows[rows.length - 1].t = t - 9; } next = t; } if (t >= next) { push(); roll += rows.length > n ? 1 : 0; next = t + (busy ? 0.13 : 0.5) * (0.6 + R() * 0.8); } if (t - drawn < 0.03 && t >= drawn) return; roll *= Math.exp(-(t - drawn) * 14); if (!(roll > 0.001 && roll < 3)) roll = 0; drawn = t; }
    c.clearRect(0, 0, W, H); const ink = a => `rgba(255,255,255,${a})`, x0 = cw * 5.4, bar = tall ? W : W - cw * 15.5, say = (s, x, y, a) => { c.fillStyle = ink(a); c.fillText(s, x, y); };
    // En-tête : les vraies valeurs de l'animation
    const fmt = v => v.toFixed(2).padStart(5, '0'); let hx = 0; for (const [a, b] of [['temps', fmt(t % 100)], ['forme', fmt(part === 3 ? 3 : k)], ...(tall ? [] : [['points', String(clouds[0].i)]]), ['essai', String(part === 3 ? head.i + 1 : 0).padStart(2, '0')]]) { say(a, hx, lh * 0.5, 0.5); say(b, hx + cw * (a.length + 1), lh * 0.5, 0.95); hx += cw * (a.length + b.length + (tall ? 3 : 4)); }
    c.save(); c.beginPath(); c.rect(0, lh * 1.25, W, H - lh * 1.25); c.clip(); const view = rows.slice(-n - 1), y0 = lh * 2 + (n - view.length + roll) * lh - (view.length > n ? 0 : 0); let links = 0;
    view.forEach((q, i) => { const y = y0 + i * lh, age = t - q.t, edge = clamp((y - lh * 1.2) / (lh * 2)), x = x0 + q.d * cw * 2.6, full = q.txt.replace('#', (q.v + Math.sin(t * q.f) * 0.9 + 1).toFixed(2)), shown = still ? full.length : Math.floor(age * 75), s = full.slice(0, shown), hot = q.call ? Math.exp(-Math.max(age - 0.4, 0) * 0.9) : 0;
      if (y < lh) return; say(String(q.num).padStart(4), 0, y, 0.42 * edge); for (let d = 0; d < q.d; d++) { c.fillStyle = ink(0.2 * edge); c.fillRect(Math.round(x0 + d * cw * 2.6) + 1, y - lh / 2, 1, lh); }
      if (hot > 0.25) { c.fillStyle = ink(hot * edge * 0.95); c.fillRect(x - 4, y - lh * 0.42, s.length * cw + 8, lh * 0.84); c.fillStyle = `rgba(0,0,0,${edge})`; c.fillText(s, x, y); } else say(s, x, y, (q.d ? 0.8 : 1) * edge);
      const p = q.txt.indexOf('#'); if (p >= 0 && shown > p + 4 && hot <= 0.25) { const num = full.slice(p, p + 4 + (full[p + 4] >= '0' && full[p + 4] <= '9' ? 1 : 0)); c.fillStyle = ink(0.68 * edge); c.fillRect(x + p * cw - 2, y - lh * 0.4, num.length * cw + 2, lh * 0.8); c.fillStyle = '#000'; c.fillText(num, x + p * cw, y); }
      if (shown < full.length) { c.fillStyle = ink(edge); c.fillRect(x + s.length * cw + 1, y - lh * 0.38, cw * 0.8, lh * 0.76); }
      if (q.call && shown >= full.length && hot > 0.12) { const bx = bar - 6 - (links++ % 3) * 5, sx = x + full.length * cw + 10; c.strokeStyle = ink(0.75 * hot * edge + 0.1); c.lineWidth = 1; c.beginPath(); if (sx < bx) { c.moveTo(sx, y); c.lineTo(bx, y); } c.lineTo(bx, hub.by); c.lineTo(hub.bx, hub.by); c.stroke(); } });
    // Les points suivis : leurs vraies coordonnées dans la forme en cours
    if (!tall) { c.font = `500 ${fs * 0.8}px ${FONT}`; const sh = lh * 0.8, m = Math.floor((H - lh * 1.5) / sh), cloud = clouds[Math.min(part, 2)].p; if (list.length > m) list = list.slice(-m); list.forEach(([name], i) => { const y = lh * 1.9 + i * sh, j = (i * 7919 + (t * 3 | 0) * 131) % (cloud.length / 4) * 4; if (Math.abs(y - hub.by) < sh * 0.6) return; const o = (0.25 + 0.5 * i / m) * (part === 3 ? 0.4 : 1); say(name, bar + cw * 0.9, y, o); say(`${String(Math.abs(cloud[j] * 100 | 0)).padStart(3, '0')} ${String(Math.abs(cloud[j + 1] * 100 | 0)).padStart(3, '0')}`, bar + cw * 9.3, y, o * 1.25); }); c.font = `500 ${fs}px ${FONT}`; }
    c.restore();
  } };
}

/* La fusée quitte l'image, puis viennent les essais : deux scènes dans un même panneau fixe */
function sceneIdeas(range, track) {
  const first = sceneSpark(range, track), then = sceneTry(), panel = track.querySelector('.panel'), code = codePanel(panel, first.clouds);
  return { scene: first.scene, camera: first.camera, shift: first.shift, update(o) {
    const b = track.getBoundingClientRect(), go = clamp(-b.top / Math.max(b.height - innerHeight, 1)), last = go > 0.82, s = last ? then : first;
    s.camera.aspect = this.camera.aspect; this.scene = s.scene; this.camera = s.camera; this.shift = s.shift; then.update({ ...o, q: mix(0.08, 0.5, clamp((go - 0.82) / 0.08)) }); if (!last) first.update(o);
    const { k, arrive } = first.state(), step = go < 0.25 ? 0 : go < 0.52 ? 1 : go < 0.78 ? 2 : 3, w = panel.clientWidth, h = panel.clientHeight;
    code.draw(o.t, w, h, o.tall, { k, arrive: last ? 1 : arrive, step, busy: (k % 1 > 0.02 && k % 1 < 0.98) || arrive < 1, head: then.info });
    first.U.hub.value.set(code.hub.x / w * 2 - 1, 1 - code.hub.y / h * 2); first.U.link.value = 1; first.U.vw.value = o.unit * 2 * Math.tan(first.camera.fov * RAD / 2) * w / h; then.WU.hub.value.copy(first.U.hub.value);
  } };
}

async function build() {
  const host = document.getElementById('scene'), renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, isMobile ? 1.5 : 1.75); renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; renderer.autoClear = false; renderer.setClearColor(0x000000, 1); host.appendChild(renderer.domElement);
  try { await Promise.race([Promise.all([400, 500, 600].map(w => document.fonts.load(`${w} 40px "Barlow"`))), new Promise(r => setTimeout(r, 2500))]); } catch (e) {}
  const env = studio(renderer); L.set(12); const range = await rangeModel(), earth = await earthModel(range); L.set(28); let phone;
  const recipes = { dawn: () => sceneEarth(earth, 'dawn'), europe: () => sceneEarth(earth, 'europe'), france: () => sceneEarth(earth, 'france'), belledonne: () => sceneRidge(range), world: () => sceneEarth(earth, 'world'), mind: () => sceneMind(), spark: () => sceneIdeas(range, document.getElementById('idees')), social: () => sceneSocial(env), layers: () => sceneLayers(env), phone: () => scenePhone(phone = phoneModel(env), false), plop: () => scenePhone(phone || phoneModel(env), true) };
  const panels = []; let i = 0; for (const el of document.querySelectorAll('[data-scene]')) { panels.push({ el, ...recipes[el.dataset.scene]() }); L.set(28 + ++i * 11); await pause(); }

  let W = 0, H = 0; const over = { x: 0, y: 0, on: false }; let px = 0, py = 0;
  function resize() { // sur mobile, la barre d'adresse fait varier la hauteur : on ignore les petits écarts
    const h = host.clientHeight; if (isMobile && innerWidth === W && Math.abs(h - H) < 120) return; W = innerWidth; H = h; renderer.setSize(W, H);
  }
  addEventListener('resize', resize); resize();
  addEventListener('pointermove', e => { over.x = e.clientX / innerWidth * 2 - 1; over.y = 1 - e.clientY / innerHeight * 2; over.on = true; }, { passive: true });
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') over.on = false; }); addEventListener('pointercancel', () => { over.on = false; }); document.documentElement.addEventListener('pointerleave', () => { over.on = false; });

  const clock = new THREE.Clock(); let t = 0, slow = 0, seen = 0;
  function frame() {
    const raw = clock.getDelta(), dt = still ? 0 : Math.min(raw, 0.05); t += dt;
    if (raw < 0.25 && t > 1) { slow += raw; if (++seen >= 50) { if (slow / seen > 0.026 && ratio > 0.8) { ratio = Math.max(0.8, ratio * 0.8); renderer.setPixelRatio(ratio); } slow = seen = 0; } } // si l'appareil peine, on baisse la définition
    const e = 1 - Math.exp(-Math.min(raw, 0.05) * 4), idle = over.on ? 1 : 0; px += (over.x * idle - px) * e; py += (over.y * idle - py) * e;
    renderer.setScissorTest(false); renderer.clear(); renderer.setScissorTest(true);
    const box = renderer.domElement.getBoundingClientRect(), sy = H / box.height;
    for (const p of panels) {
      const r = p.el.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= box.height) continue;
      const h = r.height * sy, y = H - r.bottom * sy, tall = W < h * 1.05, q = clamp((box.height - r.top) / (box.height + r.height)); // 0 : entre par le bas, 1 : sort par le haut
      renderer.setViewport(0, y, W, h); renderer.setScissor(0, Math.max(0, y), W, Math.min(H, y + h) - Math.max(0, y)); p.camera.aspect = W / h;
      const unit = h * ratio / (2 * Math.tan(p.camera.fov * Math.PI / 360));
      p.update({ t, dt, q: p.el === panels[0].el ? clamp((q - 0.5) * 2) : q, px, py, tall, unit, over: { x: over.x, y: ((1 - over.y) / 2 * box.height - r.top) / r.height * -2 + 1, on: over.on } });
      const s = p.shift ? p.shift(tall) : [0, 0]; p.camera.setViewOffset(W, h, -s[0] * W, s[1] * h, W, h); renderer.render(p.scene, p.camera);
    }
  }
  L.set(96); frame(); renderer.setAnimationLoop(frame); L.done();
}
build().catch(e => { console.error('[Belldonn] scènes 3D indisponibles :', e); L.fail(); });
