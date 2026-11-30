// Verifica que la fórmula de la página (web/tasar.js) dé lo mismo que sklearn.
// Uso, desde la raíz del repo:  node pruebas/verificar_js.mjs
// pruebas/casos.json lo escribe notebooks/exportar_tasador.py: autos sintéticos con la predicción de sklearn.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Tasar = require('../web/tasar.js');
const raiz = new URL('..', import.meta.url);
const js = readFileSync(new URL('web/modelo.js', raiz), 'utf8');
const M = JSON.parse(js.slice(js.indexOf('=') + 1, js.lastIndexOf(';')));
const casos = JSON.parse(readFileSync(new URL('pruebas/casos.json', raiz), 'utf8'));

let peor = 0, caso = null;
for (const c of casos) {
  const d = Math.abs(Tasar.logPrecio(M, { ...c, vendedor: c.tipo_vendedor }) - c.log_precio_sklearn);
  if (d > peor) { peor = d; caso = c; }
}
const ok = peor < 1e-5;
console.log(`${casos.length} casos · diferencia máxima en log(precio): ${peor.toExponential(2)} ${ok ? 'OK' : 'FALLA'}`);
if (!ok) { console.log('Peor caso:', caso); process.exit(1); }
