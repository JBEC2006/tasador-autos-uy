// Genera las imágenes del sitio: web/og.jpg (para compartir el link, desde herramientas/og.html) y los íconos
// (web/apple-touch-icon.png, web/icono-192.png, web/icono-512.png, web/icono-maskable.png y los PNG que
// herramientas/a_ico.py junta en web/favicon.ico), todos con el auto de web/auto-720.webp.
// Uso (desde la raíz del repo, con puppeteer-core instalado en cualquier lado y Edge o Chrome):
//   NODE_PATH=<carpeta con node_modules> node herramientas/generar_imagenes.mjs
// Después: .venv\Scripts\python herramientas\a_ico.py
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + '/' : import.meta.url);
const puppeteer = require('puppeteer-core');
const raiz = fileURLToPath(new URL('..', import.meta.url));
const NAVEGADOR = process.env.NAVEGADOR || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const nav = await puppeteer.launch({ executablePath: NAVEGADOR, headless: true });
const p = await nav.newPage();

await p.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
await p.goto(pathToFileURL(raiz + 'herramientas/og.html').href, { waitUntil: 'networkidle0' });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: raiz + 'web/og.jpg', type: 'jpeg', quality: 90 });

// Ícono: el auto sobre asfalto, con la línea del carril debajo de las ruedas.
//   redondeo: esquinas del cuadrado (0 donde el sistema ya recorta: iOS y maskable)
//   ancho: ancho del auto respecto del lado (la zona segura de un ícono maskable es el círculo del 80 %)
const auto = 'data:image/webp;base64,' + readFileSync(raiz + 'web/auto-720.webp').toString('base64');
const icono = (lado, redondeo, ancho, carril = true) => `<style>
  * { margin: 0 } html, body { width: ${lado}px; height: ${lado}px; background: transparent; overflow: hidden }
  .c { position: relative; width: 100%; height: 100%; border-radius: ${redondeo * lado}px; background: #15181D; }
  img { position: absolute; left: 50%; top: 50%; width: ${ancho * 100}%; transform: translate(-50%, -58%); }
  i { position: absolute; left: ${(1 - ancho) / 2 * 100}%; right: ${(1 - ancho) / 2 * 100}%; top: calc(50% + ${ancho * lado * 0.327 * 0.42 + Math.max(1, lado * 0.025)}px);
      height: ${Math.max(1, Math.round(lado * 0.035))}px; background: repeating-linear-gradient(90deg, #F3B300 0 ${lado * 0.11}px, transparent ${lado * 0.11}px ${lado * 0.18}px); }
</style><div class="c"><img src="${auto}">${carril ? '<i></i>' : ''}</div>`;

const iconos = [
  ['web/apple-touch-icon.png', 180, 0, 0.8],
  ['web/icono-192.png', 192, 0.22, 0.86],
  ['web/icono-512.png', 512, 0.22, 0.86],
  ['web/icono-maskable.png', 512, 0, 0.7],
  ['herramientas/favicon-48.png', 48, 0.2, 0.92],
  ['herramientas/favicon-32.png', 32, 0.2, 0.94],
  ['herramientas/favicon-16.png', 16, 0.18, 0.98, false],
];
for (const [ruta, lado, redondeo, ancho, carril] of iconos) {
  await p.setViewport({ width: lado, height: lado, deviceScaleFactor: 1 });
  await p.setContent(icono(lado, redondeo, ancho, carril), { waitUntil: 'load' });
  await p.screenshot({ path: raiz + ruta, omitBackground: true });
}
await nav.close();
console.log('Listo: og.jpg e íconos.');
