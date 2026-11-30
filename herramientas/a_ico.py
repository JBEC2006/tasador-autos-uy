"""Arma web/favicon.ico a partir de herramientas/favicon-32.png (lo genera generar_imagenes.mjs)."""
from pathlib import Path

from PIL import Image

raiz = Path(__file__).resolve().parent.parent
im = Image.open(raiz / "herramientas" / "favicon-32.png").convert("RGBA")
im.save(raiz / "web" / "favicon.ico", sizes=[(16, 16), (32, 32)])
print("web/favicon.ico listo")
