# Tasador de autos usados (Uruguay)

**Probalo: [tasador-autos-uy.pages.dev](https://tasador-autos-uy.pages.dev)**

Elegís marca, modelo, año y kilómetros y te da el precio típico de publicación de ese auto en
Uruguay, con su nivel de confianza, los avisos reales del mismo modelo y año, y si un aviso
puntual está caro o barato. De punta a punta: scraping propio de 17.095 avisos de Mercado Libre
(28 de octubre de 2026), limpieza, modelo validado y una herramienta web que corre en el navegador.

[![Captura del tasador: una Toyota Hilux 2018 con 150.000 km se tasa en USD 30.039 con confianza alta](docs/captura.jpg)](https://tasador-autos-uy.pages.dev)

Proyecto de Aprendizaje Automático I, Universidad de Montevideo (2026): Santiago Bruschera,
Joaquín Elías, Nicolás Guerra y Federico Otero. Informe completo en [`informe/informe.pdf`](informe/informe.pdf).

> Proyecto académico, sin fines de lucro y no afiliado a Mercado Libre. Este repositorio tiene el
> análisis, el modelo y la página; los avisos y el código del scraper no son públicos. Si sos de
> Mercado Libre y querés que retiremos algo, [abrí un issue](https://github.com/JBEC2006/tasador-autos-uy/issues)
> y lo hacemos.

## Resultados

Error mediano en los 3.316 avisos de prueba, que ningún modelo vio al entrenar
(`|tasación / precio − 1|`; [`data/resultados_test.csv`](data/resultados_test.csv)):

| Modelo | Error mediano | RMSE en log | R² en log |
|---|---|---|---|
| Mediana de cada modelo (referencia) | 15,7 % | 0,332 | 0,682 |
| Árbol de decisión | 12,7 % | 0,315 | 0,714 |
| Lasso | 9,9 % | 0,228 | 0,850 |
| **Ridge** (el modelo del informe) | **9,5 %** | **0,218** | **0,863** |
| Ridge + antigüedad por tramos + cilindrada (el tasador publicado) | 9,3 % | 0,214 | — |

- **Modelo:** Ridge sobre log(precio) con marca, modelo, antigüedad (con pendiente propia para
  las 13 marcas más grandes), log(km), tipo de vendedor y lo que dice el título. Split 80/20
  agrupado por avisos repetidos e hiperparámetros por validación cruzada de 5 folds.
- **Mejora para el tasador** ([`notebooks/04_mejora_tasador.py`](notebooks/04_mejora_tasador.py),
  [`data/resultados_mejora.csv`](data/resultados_mejora.csv)): antigüedad por tramos y efecto
  modelo × cilindrada. Se eligió solo con validación cruzada (RMSE en log de 0,2181 a 0,2115,
  mejor en los 5 folds); en autos 2025–2026 el error mediano baja de 9,9 % a 8,3 %. Los avisos de
  prueba ya se habían usado en el informe, así que su 9,3 % es orientativo.
- **Confianza de cada tasación:** reglas simples (avisos del modelo y del año, antigüedad, km)
  medidas fuera de muestra: alta 8,4 %, media 10,4 %, baja 15,4 % de error mediano.

## Qué se publica y qué no

- **Los avisos no se publican, ni el código del scraper.** Los CSV de `data/` con avisos
  (`autos_raw.csv`, `autos_clean.csv`, `predicciones_test.csv`, etc.) están en el `.gitignore`, y el
  scraper está en un repositorio privado. Los notebooks muestran sus resultados guardados; para
  volver a correrlos hace falta `data/autos_raw.csv`, que se puede pedir a los autores.
- El informe se entregó antes de publicar el tasador y dice que el código y los datos están en este
  repositorio. Después, por privacidad y por los términos de Mercado Libre, los avisos y el scraper
  pasaron a ser privados; el análisis, el modelo y la página siguen acá.
- Sí se versionan los resultados agregados (`resultados_test.csv`, `resultados_mejora.csv`,
  `mejor_modelo.json`, `modelo_tasador.json`, `limpieza_reglas.csv`).
- La página publica el modelo exportado (`web/modelo.js`): coeficientes y, para el gráfico de
  avisos reales, los precios redondeados a USD 100 agrupados por marca, modelo y año. Sin títulos,
  links, vendedores ni ubicaciones.

## La página

`web/` es exactamente lo que se publica en Cloudflare Pages: HTML, CSS y JavaScript sin
dependencias ni build. Se abre también con doble clic en `web/index.html`.

- `web/tasar.js`: la fórmula del modelo. `notebooks/exportar_tasador.py` la verifica contra
  scikit-learn y escribe `pruebas/casos.json`; `node pruebas/verificar_js.mjs` corre el mismo
  `tasar.js` de la página contra esas predicciones.
- `web/app.js`: la interfaz (formulario, gráfico de avisos, desglose, link compartible con el auto en la URL).
- `herramientas/`: plantilla y script de la imagen para compartir (`og.jpg`) y de los íconos
  (`generar_imagenes.mjs`, `a_ico.py`), y el recorte del auto (`auto_rojo.py`, que parte de
  `auto-recorte.png`). El mismo auto rojo está en la portada, el pie, los íconos, la 404 y la imagen para
  compartir; en el logo y el control de kilómetros va espejado, mirando hacia donde avanza la barra.
- Los gráficos de la página se dibujan con datos agregados que exporta `exportar_tasador.py`.
- Deploy: `npx wrangler pages deploy` (lee `wrangler.jsonc`).

## Estructura

```
data/        versionados: resultados agregados (resultados_test.csv, resultados_mejora.csv,
             mejor_modelo.json, modelo_tasador.json, limpieza_reglas.csv)
             solo locales (.gitignore): autos_raw.csv (lo produce el scraper); autos_clean.csv,
             predicciones_test.csv, extremos_revisar.csv (los producen los notebooks)
notebooks/   01_limpieza_eda, 02_modelos (base, Ridge, Lasso, árbol), 03_residuos_depreciacion,
             04_mejora_tasador.py, preparar.py (variables, compartido), exportar_tasador.py, figuras/
web/         la página publicada (tasador): index.html, estilos.css, tasar.js, app.js, modelo.js
pruebas/     verificación del JavaScript contra scikit-learn
herramientas/  imagen para compartir e íconos
informe/     informe.tex (LaTeX) e informe.pdf
presentacion/  Presentación 1 (propuesta inicial, primera entrega)
  defensa_final/    presentación de la defensa: presentacion.html (abrir con doble clic;
                    flechas o clic para avanzar, F pantalla completa, N muestra quién habla)
  tasador/          redirige a web/ (el botón de la defensa sigue andando)
```

## Cómo correrlo

Con `data/autos_raw.csv` en su lugar. En Windows (en macOS o Linux: `python3.12 -m venv .venv` y
`.venv/bin/python` en lugar de `.venv\Scripts\python`):

```bash
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

Los notebooks se corren en orden, desde `notebooks/` (usan rutas relativas `../data`):

```bash
cd notebooks
..\.venv\Scripts\python -m jupyter nbconvert --to notebook --execute --inplace 01_limpieza_eda.ipynb
..\.venv\Scripts\python -m jupyter nbconvert --to notebook --execute --inplace --ExecutePreprocessor.timeout=-1 02_modelos.ipynb
..\.venv\Scripts\python -m jupyter nbconvert --to notebook --execute --inplace --ExecutePreprocessor.timeout=-1 03_residuos_depreciacion.ipynb
..\.venv\Scripts\python 04_mejora_tasador.py
..\.venv\Scripts\python exportar_tasador.py
cd ..
node pruebas\verificar_js.mjs
```

| Paso | Entrada | Salida |
|---|---|---|
| `01_limpieza_eda` | `autos_raw.csv` | `autos_clean.csv`, `limpieza_reglas.csv`, figuras 01–03 |
| `02_modelos` | `autos_clean.csv` | `resultados_test.csv`, `predicciones_test.csv`, `mejor_modelo.json`, figura 06 |
| `03_residuos_depreciacion` | lo anterior | `extremos_revisar.csv`, figuras 04–05 |
| `04_mejora_tasador.py` | lo anterior | `resultados_mejora.csv`, `modelo_tasador.json` (unos 5 minutos) |
| `exportar_tasador.py` | lo anterior | `web/modelo.js`, `pruebas/casos.json` |

Los tres juntos tardan unos 10 minutos (lo más lento es Lasso con alpha chico, en el 02, y el bootstrap del 03).
Todo usa semilla 42: el split train/test es el mismo en el 02, el 03 y el exportador.

## Los datos

- **Cuándo:** el 28 de octubre de 2026, de 12:52 a 15:23 (hora de Uruguay).
- **Cuántos:** 17.095 avisos únicos de 17.353 autos usados que informaba el sitio (98,5 % de
  cobertura). Después de la limpieza quedan 16.581 (`data/limpieza_reglas.csv`).
- **Cómo:** un scraper propio que respeta robots.txt URL por URL, hace un pedido a la vez con
  pausas de 4 a 8 segundos y tiene un tope de 2.000 pedidos en todo el proyecto (usó 1.487). Sin
  login, sin proxies y sin resolver captchas; ante cualquier bloqueo, frena. No se usó la API de
  Mercado Libre.
- **Sin datos personales:** del vendedor solo se guarda si es particular o concesionaria.
- **Asistentes de IA:** parte del código se escribió con ayuda de un asistente de IA, que nunca
  accedió al sitio: los robots.txt de Mercado Libre excluyen a los agentes de IA y eso se respetó.
- **Limitaciones:** el orden "más relevantes" del sitio decide qué avisos se ven cuando una
  búsqueda tiene muchos, así que no es una muestra aleatoria; combustible, caja y cilindrada salen
  del título del aviso, cuando lo dice. Algunos valores vienen mal cargados por los vendedores
  (km de relleno, precios en la moneda equivocada) y se tratan en la limpieza.
