"""Prepara la foto del auto de la portada (web/auto-1200.webp y web/auto-720.webp).

Origen: "2025 Lada Iskra brown side view", Wikimedia Commons, CC0 (dominio público):
https://commons.wikimedia.org/wiki/File:2025_Lada_Iskra_brown_side_view.jpg

Pasos: recorta el fondo con rembg (modelo BiRefNet), tapa los emblemas de las tazas de rueda,
lleva el color a un gris titanio neutro (sin tocar el rojo de las luces) y exporta WebP con
transparencia. Requiere `pip install "rembg[cpu]"` (no está en requirements.txt: solo hace
falta para regenerar la imagen).

Uso, desde la raíz del repo, con la foto bajada (3840 px de ancho) en la ruta que se pase:
    .venv\\Scripts\\python herramientas\\foto_auto.py ruta\\a\\la\\foto.jpg
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
from rembg import new_session, remove

WEB = Path(__file__).resolve().parent.parent / "web"
# Centro de cada emblema en la imagen recortada (con la foto de 3840 px de ancho).
EMBLEMAS = [(501, 1138), (2937, 1215)]

foto = Image.open(sys.argv[1])
recorte = remove(foto, session=new_session("birefnet-general-lite"))
recorte = recorte.crop(recorte.getbbox()).convert("RGBA")
rgb, alfa = recorte.convert("RGB"), recorte.getchannel("A")

for x, y in EMBLEMAS:   # disco suavizado del mismo plateado de la taza
    zona = rgb.crop((x - 60, y - 60, x + 60, y + 60)).filter(ImageFilter.GaussianBlur(14))
    mascara = Image.new("L", (120, 120), 0)
    ImageDraw.Draw(mascara).ellipse((29, 29, 91, 91), fill=255)
    rgb.paste(zona, (x - 60, y - 60), mascara.filter(ImageFilter.GaussianBlur(2)))

arr = np.asarray(rgb).astype(np.float32) / 255
h, s, _ = [np.asarray(rgb.convert("HSV")).astype(np.float32)[..., i] for i in range(3)]
rojo = ((h < 12) | (h > 235)) & (s > 110)
gris = arr.mean(axis=2, keepdims=True)
arr = gris + (arr - gris) * np.where(rojo[..., None], 1.0, 0.22)
final = ImageEnhance.Contrast(Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))).enhance(1.06).convert("RGBA")
final.putalpha(alfa)
for ancho in (1200, 720):
    final.resize((ancho, round(final.height * ancho / final.width)), Image.LANCZOS).save(
        WEB / f"auto-{ancho}.webp", "WEBP", quality=84, method=6, alpha_quality=90)
print("web/auto-1200.webp y web/auto-720.webp listos")
