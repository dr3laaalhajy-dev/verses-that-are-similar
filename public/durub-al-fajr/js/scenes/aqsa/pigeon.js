// Pigeons, all of them in one mesh whose points are put in place every frame: one draw call however many.
// A pigeon looks towards -z, like the visitor. Its wings are drawn twice, spread and folded, and every
// point lies somewhere between the two.
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from "../../three.js";

const [BODY, HEAD, WING, LEG] = [0, 1, 2, 3];
const model = { points: [], normals: [], folded: [], parts: [], colours: [], faces: [] };

function add(part, p, n, colour, folded = p) {
  model.parts.push(part);
  model.points.push(p);
  model.normals.push(n);
  model.folded.push(folded);
  model.colours.push(colour);
  return model.parts.length - 1;
}

/** A round shape along z. rows: [z, height of its middle, half width, half height, colour]. */
function round(part, rows, sides) {
  const rings = rows.map(([z, y, w, h, colour], j) => {
    const [before, after] = [rows[Math.max(0, j - 1)], rows[Math.min(rows.length - 1, j + 1)]];
    const lean = -(after[2] - before[2]) / (after[0] - before[0] || 1);
    return Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const n = [Math.sin(a), Math.cos(a), lean];
      const size = Math.hypot(...n);
      return add(part, [Math.sin(a) * w, y + Math.cos(a) * h, z], n.map((v) => v / size), colour);
    });
  });
  for (let j = 1; j < rings.length; j++) {
    for (let i = 0; i < sides; i++) {
      const k = (i + 1) % sides;
      model.faces.push(rings[j - 1][i], rings[j][i], rings[j][k], rings[j - 1][i], rings[j][k], rings[j - 1][k]);
    }
  }
}

const GREY = [0.36, 0.39, 0.45];
const LIGHT = [0.55, 0.58, 0.63];
const DARK = [0.09, 0.1, 0.13];
const NECK = [0.13, 0.27, 0.23];
const BREAST = [0.3, 0.25, 0.34];
round(BODY, [[0.19, 0.125, 0.006, 0.004, DARK], [0.18, 0.125, 0.045, 0.008, DARK], [0.12, 0.13, 0.034, 0.014, LIGHT], [0.08, 0.135, 0.042, 0.035, LIGHT], [0, 0.145, 0.062, 0.06, GREY], [-0.06, 0.155, 0.06, 0.062, BREAST], [-0.105, 0.18, 0.042, 0.046, NECK], [-0.12, 0.205, 0.03, 0.034, NECK]], 8);
round(HEAD, [[-0.09, 0.205, 0.024, 0.032, NECK], [-0.105, 0.245, 0.028, 0.03, GREY], [-0.13, 0.252, 0.027, 0.027, GREY], [-0.15, 0.248, 0.014, 0.014, LIGHT], [-0.152, 0.246, 0.007, 0.007, DARK], [-0.178, 0.238, 0.001, 0.001, DARK]], 7);
for (const side of [-1, 1]) {
  // The eye, a small orange lozenge.
  const eye = [[-0.125, 0.256], [-0.13, 0.262], [-0.135, 0.256], [-0.13, 0.25]].map(([z, y]) => add(HEAD, [side * 0.029, y, z], [side, 0, 0], [0.75, 0.22, 0.03]));
  model.faces.push(eye[0], eye[1], eye[2], eye[0], eye[2], eye[3]);
  for (const [z0, z1, y] of [[-0.004, 0.004, 0.1], [-0.03, 0.012, 0.004]]) {
    const leg = [[z0, y], [z1, y], [z1, 0.002], [z0, 0.002]].map(([z, up], i) => add(LEG, [side * (0.022 + (i > 1 || y < 0.05 ? 0.004 : 0)) + (y < 0.05 && i > 1 ? side * 0.014 : 0), up, z], [0, 1, 0], [0.55, 0.14, 0.12]));
    model.faces.push(leg[0], leg[1], leg[2], leg[0], leg[2], leg[3]);
  }
  // Rows of the wing from the shoulder to the tip: [out, front, back], and where they lie when folded.
  const rows = [
    [0.045, -0.065, 0.075, [0.05, 0.19], -0.07, 0.05],
    [0.15, -0.085, 0.07, [0.066, 0.165], -0.075, 0.1],
    [0.24, -0.075, 0.075, [0.064, 0.145], -0.05, 0.15],
    [0.33, -0.03, 0.07, [0.045, 0.14], 0.02, 0.18],
    [0.4, 0.035, 0.06, [0.025, 0.14], 0.1, 0.2],
  ];
  const across = [0, 0.35, 0.62, 0.7, 0.84, 0.9, 1];
  const lines = rows.map(([out, front, back, [x, y], foldedFront, foldedBack], j) =>
    across.map((t, i) => {
      const bar = j < 4 && (i === 3 || i === 5);
      const colour = j === 4 || (j === 3 && i > 2) ? DARK : bar ? DARK : LIGHT;
      return add(WING, [side * out, 0.18, front + (back - front) * t], [0, 1, 0], colour, [side * x, y + 0.012 * Math.sin(t * Math.PI), foldedFront + (foldedBack - foldedFront) * t]);
    }));
  for (let j = 1; j < lines.length; j++) for (let i = 1; i < across.length; i++) model.faces.push(lines[j - 1][i - 1], lines[j][i - 1], lines[j][i], lines[j - 1][i - 1], lines[j][i], lines[j - 1][i]);
}
const POINTS = model.parts.length;
const FACES = model.faces.length;
export const TRIANGLES = FACES / 3;
const NECK_AT = [0, 0.2, -0.1]; // the head nods around this point

const VERTEX = `
attribute vec3 tint;
varying vec3 vTint;
varying vec3 vNormal;
void main(){ vTint=tint; vNormal=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
const PLACED = VERTEX.replace("viewMatrix*vec4", "modelViewMatrix*vec4"); // for a mesh that is moved as a whole
// Lit by the sun and the sky of the scene, and softened on phones as its buildings are (settings.js).
const FRAGMENT = `
uniform vec3 uSun,uSunDir,uFill,uGround;
uniform float uQuality;
varying vec3 vTint;
varying vec3 vNormal;
void main(){
 vec3 n=normalize(vNormal);
 float up=.5+.5*n.y;
 vec3 lit=vTint*(uFill*up*.75+uGround*(1.-up)*.75+uSun*max(0.,dot(n,normalize(uSunDir)))*.75);
 if(uQuality<1.){lit*=.8;float peak=max(lit.r,max(lit.g,lit.b));if(peak>.5)lit*=(1.-.5*exp(1.-2.*peak))/peak;}
 gl_FragColor=vec4(lit,1.);
}`;
const SHADE = `
varying vec3 vTint;
void main(){ float r=length(vTint.xy); gl_FragColor=vec4(0.,0.,0.,vTint.z*smoothstep(1.,.2,r)); }`;

export const lit = (uniforms) => new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: 2 });
export const shade = () => new ShaderMaterial({ vertexShader: PLACED, fragmentShader: SHADE, side: 2, transparent: true, depthWrite: false });

/** Points of a mesh that is filled anew every frame. */
export function moving(count, faces, material) {
  const geometry = new BufferGeometry();
  const arrays = {};
  for (const name of ["position", "normal", "tint"]) {
    arrays[name] = new Float32Array(count * 3);
    geometry.setAttribute(name, new BufferAttribute(arrays[name], 3));
  }
  geometry.setIndex(new BufferAttribute(new Uint16Array(faces), 1));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { geometry, mesh, ...arrays };
}

/** most: how many pigeons at the same time. uniforms: the light of the scene. */
export function pigeons(most, uniforms) {
  const faces = Array.from({ length: most }, (_, k) => model.faces.map((i) => i + k * POINTS)).flat();
  const birds = moving(most * POINTS, faces, lit(uniforms));
  // Phones draw no shadows: a soft dark spot under each bird stands in for one.
  const spots = moving(most * 4, Array.from({ length: most }, (_, k) => [0, 1, 2, 0, 2, 3].map((i) => i + k * 4)).flat(), shade());
  spots.mesh.renderOrder = 11;
  let used = 0;
  let spotted = 0;
  return {
    meshes: [birds.mesh, spots.mesh],
    begin() {
      used = spotted = 0;
    },
    /**
     * bird: x, y, z (its feet), yaw, pitch, roll; spread 0 folded to 1 open; flap: angle of the wings;
     * nod: how far the head is bent down; size; coat: [r, g, b] over the usual grey. ground: height below.
     */
    draw({ x, y, z, yaw, pitch = 0, roll = 0, spread = 0, flap = 0, nod = 0, size = 1, coat = [1, 1, 1], ground = null }) {
      if (used === most) return;
      const from = used++ * POINTS;
      const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
      const turn = (px, py, pz, into, at) => {
        const [x1, y1] = [px * cr - py * sr, px * sr + py * cr];
        const [y2, z2] = [y1 * cp - pz * sp, y1 * sp + pz * cp];
        into[at] = x1 * cy + z2 * sy;
        into[at + 1] = y2;
        into[at + 2] = z2 * cy - x1 * sy;
      };
      const [cn, sn] = [Math.cos(nod), Math.sin(nod)];
      const [inner, outer] = [flap, flap * 1.5 - 0.12];
      for (let i = 0; i < POINTS; i++) {
        const at = (from + i) * 3;
        let [px, py, pz] = model.points[i];
        let [nx, ny, nz] = model.normals[i];
        const part = model.parts[i];
        if (part === HEAD && nod) {
          const [dy, dz] = [py - NECK_AT[1], pz - NECK_AT[2]];
          [py, pz] = [NECK_AT[1] + dy * cn + dz * sn - nod * 0.07, NECK_AT[2] + dz * cn - dy * sn - nod * 0.03];
        } else if (part === LEG && spread) {
          py += (0.1 - py) * spread * 0.9; // drawn up in flight
        } else if (part === WING) {
          const side = Math.sign(px);
          const out = Math.abs(px) - 0.045;
          const near = Math.min(out, 0.17);
          const far = out - near;
          const wx = side * (0.045 + near * Math.cos(inner) + far * Math.cos(outer));
          const wy = 0.18 + near * Math.sin(inner) + far * Math.sin(outer);
          const folded = model.folded[i];
          px = folded[0] + (wx - folded[0]) * spread;
          py = folded[1] + (wy - folded[1]) * spread;
          pz = folded[2] + (pz - folded[2]) * spread;
          const lean = far > 0 ? outer : inner;
          [nx, ny, nz] = [side * (0.75 * (1 - spread) - Math.sin(lean) * spread), 0.65 * (1 - spread) + Math.cos(lean) * spread, 0];
        }
        turn(px * size, py * size, pz * size, birds.position, at);
        birds.position[at] += x;
        birds.position[at + 1] += y;
        birds.position[at + 2] += z;
        turn(nx, ny, nz, birds.normal, at);
        for (let k = 0; k < 3; k++) birds.tint[at + k] = Math.min(0.85, model.colours[i][k] * (part === LEG ? 1 : coat[k]));
      }
      if (ground === null || y - ground > 3) return;
      const dark = 0.42 * (1 - (y - ground) / 3);
      const at = spotted++ * 12;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => {
        const [dx, dz] = [a * 0.13 * size, b * 0.2 * size];
        spots.position.set([x + dx * cy + dz * sy, ground + 0.025, z + dz * cy - dx * sy], at + k * 3);
        spots.tint.set([a, b, dark], at + k * 3);
      });
    },
    end() {
      const lite = !uniforms.uQuality?.value;
      for (const [part, count] of [[birds, used * FACES], [spots, lite ? spotted * 6 : 0]]) {
        part.mesh.visible = count > 0;
        part.geometry.setDrawRange(0, count);
        for (const name of ["position", "normal", "tint"]) part.geometry.attributes[name].needsUpdate = count > 0;
      }
    },
  };
}
