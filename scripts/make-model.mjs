// Builds the villager's blocky 3D model. Run: node scripts/make-model.mjs
import { writeFileSync } from 'node:fs';
const parts = [ // material, x1,y1,z1, x2,y2,z2 (10 units = one block; faces +z)
  ['skin', -2.5, 14, -2.5, 2.5, 19, 2.5], ['skin', -5, 7, -1.2, -3.2, 10, 1.2], ['skin', 3.2, 7, -1.2, 5, 10, 1.2],
  ['skin', -0.6, 15, 2.5, 0.6, 16.6, 3.5],
  ['shirt', -3.2, 7, -1.7, 3.2, 14, 1.7], ['shirt', -5, 10, -1.2, -3.2, 14, 1.2], ['shirt', 3.2, 10, -1.2, 5, 14, 1.2],
  ['legs', -3, 0, -1.5, -0.2, 7, 1.5], ['legs', 0.2, 0, -1.5, 3, 7, 1.5],
  ['hair', -2.7, 18, -2.7, 2.7, 19.6, 2.7], ['hair', -2.7, 14.5, -2.8, 2.7, 18, -1.6],
  ['eyes', -1.6, 16.6, 2.45, -0.8, 17.4, 2.6], ['eyes', 0.8, 16.6, 2.45, 1.6, 17.4, 2.6],
];
const F = [[[0, 0, 1], [4, 5, 6, 7]], [[0, 0, -1], [1, 0, 3, 2]], [[1, 0, 0], [5, 1, 2, 6]], [[-1, 0, 0], [0, 4, 7, 3]], [[0, 1, 0], [7, 6, 2, 3]], [[0, -1, 0], [0, 1, 5, 4]]];
let out = 'vt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n' + F.map(([n]) => `vn ${n.join(' ')}\n`).join('');
let v = 1, mat = '';
for (const [m, a, b, c, d, e, f] of parts) {
  if (m !== mat) out += `g ${m}\nusemtl ${(mat = m)}\n`;
  for (const p of [[a, b, c], [d, b, c], [d, e, c], [a, e, c], [a, b, f], [d, b, f], [d, e, f], [a, e, f]]) out += `v ${p.join(' ')}\n`;
  F.forEach(([, q], i) => { out += `f ${q.map((k, j) => `${v + k}/${j + 1}/${i + 1}`).join(' ')}\n`; });
  v += 8;
}
writeFileSync(new URL('../luanti/persona_village/mods/persona_npcs/models/persona_villager.obj', import.meta.url), out);
