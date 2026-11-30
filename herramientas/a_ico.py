"""Arma web/favicon.ico con los PNG de 16, 32 y 48 px que genera herramientas/generar_imagenes.mjs."""
from pathlib import Path

from PIL import Image

aqui = Path(__file__).resolve().parent
tamanios = [Image.open(aqui / f"favicon-{n}.png").convert("RGBA") for n in (16, 32, 48)]
tamanios[-1].save(aqui.parent / "web" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)],
                  append_images=tamanios[:-1])
print("web/favicon.ico listo")
