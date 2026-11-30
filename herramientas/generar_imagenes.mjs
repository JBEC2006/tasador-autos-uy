// Genera las imágenes del sitio a partir de plantillas: web/og.jpg (para compartir el link),
// web/apple-touch-icon.png, web/icono-192.png, web/icono-512.png y web/favicon.ico.
// Uso (desde la raíz del repo, con puppeteer-core instalado en cualquier lado y Edge o Chrome):
//   NODE_PATH=<carpeta con node_modules> node herramientas/generar_imagenes.mjs
// Después: ..\.venv\Scripts\python herramientas\a_ico.py  (arma favicon.ico con Pillow)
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
await p.screenshot({ path: raiz + 'web/og.jpg', type: 'jpeg', quality: 88 });

const svg = readFileSync(raiz + 'web/favicon.svg', 'utf8');
for (const [nombre, lado, margen] of [['apple-touch-icon.png', 180, 0], ['icono-192.png', 192, 0], ['icono-512.png', 512, 0], ['favicon-32.png', 32, 0]]) {
  await p.setViewport({ width: lado, height: lado, deviceScaleFactor: 1 });
  await p.setContent(`<style>*{margin:0}body{width:${lado}px;height:${lado}px;padding:${margen}px;box-sizing:border-box}svg{width:100%;height:100%;display:block}</style>${svg}`);
  await p.screenshot({ path: raiz + (nombre === 'favicon-32.png' ? 'herramientas/' : 'web/') + nombre, omitBackground: true });
}
await nav.close();
console.log('Listo: og.jpg e íconos.');
