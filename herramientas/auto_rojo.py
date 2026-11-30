"""Prepara el auto rojo de la página a partir de la ilustración original (sedán rojo de costado).

Dos pasos:
1. Con la ilustración original como argumento, recorta el fondo (que venía con un damero "falso" pintado
   y una sombra gris) con rembg (modelo BiRefNet) y guarda el recorte en alta en herramientas/auto-recorte.png.
   Requiere `pip install "rembg[cpu]"` (no está en requirements.txt: solo hace falta para este paso).
2. Sin argumentos, exporta desde ese recorte las imágenes del sitio:
   web/auto-1200.webp y web/auto-720.webp (portada, pie y 404) y web/auto-derecha.webp (logo y cursor
   de los km, espejado para que mire a la derecha).

Uso, desde la raíz del repo:
    .venv\\Scripts\\python herramientas\\auto_rojo.py ruta\\a\\la\\ilustracion.png   (recorta y exporta)
    .venv\\Scripts\\python herramientas\\auto_rojo.py                               (solo exporta)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

AQUI = Path(__file__).resolve().parent
WEB = AQUI.parent / "web"
RECORTE = AQUI / "auto-recorte.png"


def limpiar_bordes(im: Image.Image) -> Image.Image:
    """Los píxeles semitransparentes del borde traen mezclado el blanco del fondo original: se les pone el
    color del píxel opaco más cercano (alfa intacto), así no aparece un halo claro sobre fondos oscuros."""
    rgb = np.asarray(im.convert("RGB")).astype(np.float32)
    alfa = np.asarray(im.getchannel("A"))
    opaco = alfa >= 250
    color = rgb * opaco[..., None]
    peso = opaco.astype(np.float32)
    for _ in range(6):  # dilatación por promedio de vecinos, solo hacia los píxeles que no tienen color
        c = Image.fromarray(np.uint8(np.clip(color, 0, 255)))
        suma = np.asarray(c.filter(ImageFilter.BoxBlur(1))).astype(np.float32)
        w = np.asarray(Image.fromarray(np.uint8(peso * 255)).filter(ImageFilter.BoxBlur(1))).astype(np.float32) / 255
        nuevo = (w > 0.01) & (peso == 0)
        color[nuevo] = suma[nuevo] / w[nuevo][:, None]
        peso[nuevo] = 1
    salida = np.where(opaco[..., None], rgb, color)
    final = Image.fromarray(np.uint8(np.clip(salida, 0, 255))).convert("RGBA")
    final.putalpha(Image.fromarray(alfa))
    return final


if len(sys.argv) > 1:
    from rembg import new_session, remove
    original = Image.open(sys.argv[1]).convert("RGB")
    recorte = remove(original, session=new_session("birefnet-general")).convert("RGBA")
    recorte = recorte.crop(recorte.getbbox())
    limpiar_bordes(recorte).save(RECORTE, optimize=True)
    print(f"{RECORTE.name}: {recorte.size[0]}x{recorte.size[1]}")

auto = Image.open(RECORTE).convert("RGBA")
for ancho in (1200, 720):
    alto = round(auto.height * ancho / auto.width)
    auto.resize((ancho, alto), Image.LANCZOS).save(
        WEB / f"auto-{ancho}.webp", "WEBP", quality=88, method=6, alpha_quality=95)
    print(f"web/auto-{ancho}.webp: {ancho}x{alto}")
# Logo y cursor de los km: espejado, mirando a la derecha (hacia donde avanza la barra de kilómetros).
chico = ImageOps.mirror(auto).resize((200, round(auto.height * 200 / auto.width)), Image.LANCZOS)
chico.save(WEB / "auto-derecha.webp", "WEBP", quality=92, method=6, alpha_quality=95)
print(f"web/auto-derecha.webp: {chico.width}x{chico.height}")
