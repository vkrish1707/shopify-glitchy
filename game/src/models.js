// Toy models built from primitives. Each model is one mesh with vertex colours, so one draw call.
import * as THREE from '../vendor/three.module.min.js';
import { SIZES, WIDTH } from './core.js';

export const COLORS = [
  { name: 'red', hex: '#f0333f' },
  { name: 'yellow', hex: '#ffc414' },
  { name: 'blue', hex: '#2478f2' },
  { name: 'green', hex: '#35bf3c' },
  { name: 'pink', hex: '#ff62b8' },
  { name: 'purple', hex: '#8544e6' },
  { name: 'orange', hex: '#ff7d1a' },
  { name: 'aqua', hex: '#2ed3dc' },
];

// Joins [geometry, colour, x, y, z] parts into one geometry.
export function merge(parts) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [source, colour, x = 0, y = 0, z = 0] of parts) {
    const g = source.index ? source.toNonIndexed() : source.clone();
    g.translate(x, y, z);
    c.set(colour);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// Slab with rounded corners in plan and a soft top edge. The base sits at y = 0.
export function slab(w, h, l, r = 0.12, bevel = 0.05) {
  const x = w / 2 - bevel, y = l / 2 - bevel, s = new THREE.Shape();
  r = Math.min(r, x, y);
  s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r)
    .lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y).lineTo(-x + r, y)
    .quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, h - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  return g.rotateX(-Math.PI / 2).translate(0, bevel, 0);
}

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
const tint = (hex, k) => new THREE.Color(hex).lerp(new THREE.Color('#fff'), k);

const arrowShape = len => {
  const s = new THREE.Shape(), h = len / 2;
  s.moveTo(0, h).lineTo(0.2, h - 0.24).lineTo(0.07, h - 0.24).lineTo(0.07, -h)
    .lineTo(-0.07, -h).lineTo(-0.07, h - 0.24).lineTo(-0.2, h - 0.24).closePath();
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
};

// The bus faces -z.
export function busGeometry(size, colour) {
  const len = SIZES[size].len, w = WIDTH, dark = '#26304f';
  const wheel = new THREE.CylinderGeometry(0.13, 0.13, w + 0.03, 12).rotateZ(Math.PI / 2);
  const lamp = new THREE.SphereGeometry(0.06, 8, 6), z = len / 2;
  return merge([
    [slab(w, 0.36, len, 0.16, 0.05), colour, 0, 0.1, 0],
    [slab(w - 0.05, 0.2, len - 0.08, 0.14, 0.02), dark, 0, 0.44, 0],
    [slab(w, 0.16, len - 0.03, 0.16, 0.06), tint(colour, 0.12), 0, 0.6, 0],
    [slab(w - 0.2, 0.03, len - 0.24, 0.1, 0), shade(colour, 0.78), 0, 0.745, 0],
    [arrowShape(len * 0.56), '#ffffff', 0, 0.782, 0],
    [slab(w - 0.1, 0.09, 0.08, 0.03, 0.02), '#f4f1ea', 0, 0.1, -z],
    [lamp, '#fff6c9', -0.26, 0.28, -z], [lamp, '#fff6c9', 0.26, 0.28, -z],
    [lamp, '#b3162b', -0.28, 0.28, z], [lamp, '#b3162b', 0.28, 0.28, z],
    [wheel, dark, 0, 0.13, -z + 0.32], [wheel, dark, 0, 0.13, z - 0.32],
  ]);
}

// White vertex colours: the instance colour paints the rider.
export const riderGeometry = () => merge([
  [new THREE.CapsuleGeometry(0.175, 0.16, 3, 10), '#dcdcdc', 0, 0.255, 0],
  [new THREE.SphereGeometry(0.2, 12, 9), '#ffffff', 0, 0.62, 0],
]);

export const treeGeometry = () => merge([
  [new THREE.CylinderGeometry(0.09, 0.12, 0.5, 7), '#9a6a4a', 0, 0.25, 0],
  [new THREE.IcosahedronGeometry(0.62, 1), '#4fae5b', 0, 0.95, 0],
  [new THREE.IcosahedronGeometry(0.42, 1), '#69c46b', 0.12, 1.42, -0.05],
]);

export function kioskGeometry() {
  return merge([
    [new THREE.CylinderGeometry(0.95, 1, 0.16, 28), '#ffffff', 0, 0.08, 0],
    [new THREE.CylinderGeometry(0.8, 0.8, 0.06, 28), '#52c5ea', 0, 0.17, 0],
    [new THREE.CylinderGeometry(0.16, 0.24, 0.6, 12), '#ffffff', 0, 0.4, 0],
    [new THREE.CylinderGeometry(0.44, 0.16, 0.14, 20), '#ffffff', 0, 0.74, 0],
    [new THREE.CylinderGeometry(0.38, 0.38, 0.04, 20), '#8be0f6', 0, 0.82, 0],
    [new THREE.SphereGeometry(0.13, 12, 8), '#ff7a59', 0, 0.94, 0],
  ]);
}

export const houseGeometry = (w, h, d, wall, roof) => {
  const parts = [[new THREE.BoxGeometry(w, h, d), wall, 0, h / 2, 0], [slab(w + 0.3, 0.25, d + 0.3, 0.1, 0.06), roof, 0, h, 0]];
  for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 0.9)
    for (let y = 0.7; y < h - 0.3; y += 0.95) parts.push([new THREE.BoxGeometry(0.45, 0.5, 0.05), '#fff3c4', x, y, d / 2]);
  return merge(parts);
};
