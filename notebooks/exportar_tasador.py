"""Exporta el modelo del tasador a web/modelo.js para la página publicada.

Correr desde notebooks/ después del 02 (y del 04, si se quiere la variante mejorada):
    ..\\.venv\\Scripts\\python exportar_tasador.py

- Reajusta el pipeline sobre el mismo train (split agrupado, semilla 42). Usa data/modelo_tasador.json
  (lo escribe 04_mejora_tasador.py) o, si no existe, el mejor modelo del informe (data/mejor_modelo.json).
- Verifica que la fórmula exportada reproduzca las predicciones de sklearn en todo test, y escribe
  pruebas/casos.json para que pruebas/verificar_js.mjs verifique también el JavaScript de la página.
- Con residuos fuera de muestra (validación cruzada agrupada sobre todos los avisos) marca los avisos
  atípicos, mide el error de cada nivel de confianza y detecta modelos y años con sesgo conocido.
- No exporta avisos: solo precios redondeados a USD 100, agrupados por marca, modelo y año.
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.pipeline import Pipeline

from preparar import Preparar, COLS, CAT_TITULO

DATA = Path("../data")
WEB = Path("../web")
PRUEBAS = Path("../pruebas")
ANIO_REF = 2026
FECHA = "2026-10-28"

df = pd.read_csv(DATA / "autos_clean.csv")
df[CAT_TITULO] = df[CAT_TITULO].astype("string").fillna("sin_dato")
ruta_config = DATA / "modelo_tasador.json"
C = json.loads((ruta_config if ruta_config.exists() else DATA / "mejor_modelo.json").read_text(encoding="utf-8"))
assert C["modelo"] == "Ridge"
assert not C["interaccion"] or C.get("umbral_interaccion") is not None, "pendiente propia para todas las marcas: no soportado"
PARAMS = {k: C[k] for k in ("umbral", "interaccion", "umbral_interaccion", "antiguedad_min", "nudos", "umbral_motor") if k in C}
PARAMS["nudos"] = tuple(PARAMS.get("nudos", ()))


def tubo():
    return Pipeline([("prep", Preparar(**PARAMS)), ("reg", Ridge(alpha=C["alpha"]))])


idx_tr, idx_te = next(GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
                      .split(df, groups=df["grupo_gemelo"]))
tr, te = df.iloc[idx_tr], df.iloc[idx_te]
pipe = tubo().fit(tr[COLS], tr["log_precio"])
prep, reg = pipe.named_steps["prep"], pipe.named_steps["reg"]
coef = reg.coef_

# ---------- Coeficientes ----------
# Numéricas estandarizadas, separadas por nombre: antigüedad, log(km), un tramo por nudo
# ("antiguedad>k") y una pendiente propia por marca grande ("antiguedad×<marca>").
n_num = len(prep.esc_.scale_)
terminos = [{"nombre": n, "media": float(m), "escala": float(e), "coef": float(c)}
            for n, m, e, c in zip(prep.nombres()[:n_num], prep.esc_.mean_, prep.esc_.scale_, coef[:n_num])]
num = {t["nombre"]: t for t in terminos if t["nombre"] in ("antiguedad", "log_km")}
bisagras = [dict(t, nudo=float(t["nombre"].split(">", 1)[1])) for t in terminos if t["nombre"].startswith("antiguedad>")]
pend_marca = {t["nombre"].split("×", 1)[1]: t for t in terminos if t["nombre"].startswith("antiguedad×")}
assert len(num) + len(bisagras) + len(pend_marca) == n_num
cats, inicio = {}, n_num
for col, valores in zip(prep._cats(), prep.ohe_.categories_):
    cats[col] = {str(v): round(float(coef[inicio + j]), 7) for j, v in enumerate(valores)}
    inicio += len(valores)


def predecir(r):
    """La misma fórmula que web/tasar.js, en Python, para verificarla contra sklearn."""
    a = r["antiguedad"] if PARAMS.get("antiguedad_min") is None else max(PARAMS["antiguedad_min"], r["antiguedad"])
    s = reg.intercept_
    s += num["antiguedad"]["coef"] * (a - num["antiguedad"]["media"]) / num["antiguedad"]["escala"]
    s += num["log_km"]["coef"] * (r["log_km"] - num["log_km"]["media"]) / num["log_km"]["escala"]
    for b in bisagras:
        s += b["coef"] * (max(0.0, a - b["nudo"]) - b["media"]) / b["escala"]
    for marca, t in pend_marca.items():
        s += t["coef"] * ((a if r["marca"] == marca else 0.0) - t["media"]) / t["escala"]
    marca_ag = r["marca"] if r["marca"] in cats["marca_ag"] else "otra_marca"
    clave = r["marca"] + "|" + r["modelo"]
    vals = {"marca_ag": marca_ag, "modelo_ag": clave if clave in cats["modelo_ag"] else marca_ag + "|otro",
            "tipo_vendedor": r["tipo_vendedor"], **{c: str(r[c]) for c in CAT_TITULO}}
    if "modelo_motor" in cats:
        combo = clave + "|" + str(r["motor_titulo"])
        vals["modelo_motor"] = combo if combo in cats["modelo_motor"] else "otro"
    return s + sum(cats[c].get(v, 0.0) for c, v in vals.items())


dif = np.abs(np.array([predecir(r) for _, r in te.iterrows()]) - pipe.predict(te[COLS])).max()
assert dif < 1e-4, f"la fórmula exportada no coincide con el pipeline ({dif})"

res = te["log_precio"].to_numpy() - pipe.predict(te[COLS])
q05, q25, q75, q95 = np.quantile(res, [0.05, 0.25, 0.75, 0.95])
error_mediano = float(np.median(np.abs(np.exp(-res) - 1)) * 100)  # |predicho/real − 1|, como el 02

# ---------- Residuos fuera de muestra sobre todos los avisos ----------
# Cada aviso se tasa con un modelo que no lo vio (5 folds agrupados por avisos gemelos). Se guarda
# también cuántos avisos de su modelo había en el train de su fold: si eran pocos, el residuo mide
# "tasar solo por la marca", no un aviso raro.
oof = np.full(len(df), np.nan)
n_fold = np.zeros(len(df), dtype=int)
claves_df = (df["marca"] + "|" + df["modelo"]).to_numpy()
for i_fit, i_val in GroupKFold(n_splits=5).split(df, groups=df["grupo_gemelo"]):
    a, b = df.iloc[i_fit], df.iloc[i_val]
    oof[i_val] = b["log_precio"].to_numpy() - tubo().fit(a[COLS], a["log_precio"]).predict(b[COLS])
    cuenta = pd.Series(claves_df[i_fit]).value_counts()
    n_fold[i_val] = pd.Series(claves_df[i_val]).map(cuenta).fillna(0).astype(int).to_numpy()
df["oof"] = oof
# Atípico: pide más del doble o menos de la mitad de lo que el modelo espera, con referencia suficiente.
df["atipico"] = (np.abs(oof) > np.log(2)) & (n_fold >= 5)

# ---------- Catálogo (precios redondeados a USD 100, sin datos de los avisos) ----------
df["precio_100"] = (np.round(df["precio_usd"] / 100) * 100).clip(lower=100).astype(int)
catalogo, atipicos = {}, {}
for (ma, mo, an), g in df.groupby(["marca", "modelo", "anio"]):
    for destino, sub in ((catalogo, g[~g["atipico"]]), (atipicos, g[g["atipico"]])):
        if len(sub):
            destino.setdefault(ma, {}).setdefault(mo, {})[str(int(an))] = sorted(sub["precio_100"].tolist())

# ---------- Confianza ----------
# Mismas reglas que confianza() en web/tasar.js. Los umbrales viajan en el JSON.
REGLAS = {"modelo_pocos": 10, "modelo_algunos": 40, "antiguedad_media": 20, "antiguedad_baja": 30,
          "anio_pocos": 3, "km_alto": float(df["km"].quantile(0.99))}
normales = df[~df["atipico"]]
n_modelo = normales.groupby(["marca", "modelo"]).size()
n_anio = normales.groupby(["marca", "modelo", "anio"]).size()


def nivel(r):
    nm = n_modelo.get((r["marca"], r["modelo"]), 0)
    na = n_anio.get((r["marca"], r["modelo"], r["anio"]), 0)
    x = ANIO_REF - r["anio"]
    baja = (r["marca"] + "|" + r["modelo"] not in cats["modelo_ag"] or r["modelo"] == "sin_modelo"
            or nm < REGLAS["modelo_pocos"] or x > REGLAS["antiguedad_baja"])
    media = (nm < REGLAS["modelo_algunos"] or x > REGLAS["antiguedad_media"] or na < REGLAS["anio_pocos"]
             or r["km"] > REGLAS["km_alto"])
    return "baja" if baja else "media" if media else "alta"


normales = normales.assign(nivel=normales.apply(nivel, axis=1))
niveles = {}
for nv in ("alta", "media", "baja"):
    r = normales.loc[normales["nivel"] == nv, "oof"]
    p25, p75 = np.quantile(r, [0.25, 0.75])
    niveles[nv] = {"n": int(len(r)), "p25": round(float(p25), 4), "p75": round(float(p75), 4),
                   "error_mediano_pct": round(float(np.median(np.abs(np.exp(-r) - 1)) * 100), 1)}
assert niveles["alta"]["error_mediano_pct"] < niveles["media"]["error_mediano_pct"] < niveles["baja"]["error_mediano_pct"], niveles
assert (niveles["alta"]["p75"] - niveles["alta"]["p25"]) < (niveles["baja"]["p75"] - niveles["baja"]["p25"]), niveles

# Sesgo conocido por modelo y año, frente a lo que la página muestra por defecto (sin datos del título):
# mediana de log(precio real / tasación por defecto), contraída hacia 0 según n. Pasa sobre todo cuando
# en un mismo modelo y año conviven versiones distintas (por ejemplo, Amarok V6 frente a 2.0); la página
# lo avisa solo mientras el usuario no cargó la cilindrada ni los otros datos del título.
por_defecto = normales[COLS].copy()
por_defecto[CAT_TITULO] = "sin_dato"
normales = normales.assign(res_defecto=normales["log_precio"].to_numpy() - pipe.predict(por_defecto))
sesgo = {}
for (ma, mo, an), g in normales.groupby(["marca", "modelo", "anio"]):
    n = len(g)
    if n < 5:
        continue
    s = float(np.median(g["res_defecto"])) * n / (n + 5)
    if abs(s) >= 0.15:
        sesgo[f"{ma}|{mo}|{int(an)}"] = round(s, 3)

# ---------- Datos agregados para los gráficos de la página ----------
# Precio pedido según la antigüedad (mediana y cuartiles, solo agregados) y distribución del error
# fuera de muestra: cuánto se aleja el precio publicado de la tasación, en tramos de 5 %.
depreciacion = []
for a, g in normales[normales["antiguedad"].between(0, 25)].groupby("antiguedad"):
    p25, p50, p75 = np.quantile(g["precio_usd"], [0.25, 0.5, 0.75])
    depreciacion.append({"a": int(a), "n": int(len(g)), "p25": int(round(p25, -2)), "p50": int(round(p50, -2)), "p75": int(round(p75, -2))})
desvio = np.exp(df["oof"].to_numpy()) - 1           # precio publicado / tasación − 1
bordes = np.arange(-0.5, 0.5001, 0.05)
conteo = np.histogram(np.clip(desvio, -0.4999, 0.4999), bins=bordes)[0]
graficos = {
    "depreciacion": depreciacion,
    "errores": {"desde": -50, "paso": 5, "conteos": conteo.tolist(), "n": int(len(desvio)),
                "p25": round(float(np.quantile(desvio, 0.25)) * 100, 1), "p75": round(float(np.quantile(desvio, 0.75)) * 100, 1),
                "dentro_10": round(float(np.mean(np.abs(desvio) <= 0.10)) * 100, 1),
                "dentro_20": round(float(np.mean(np.abs(desvio) <= 0.20)) * 100, 1)},
}

# ---------- Casos para verificar el JavaScript ----------
# Grilla sintética (no son avisos): modelos frecuentes y raros, años extremos, km bajos y altos,
# vendedores y datos del título. Incluye un modelo sin coeficiente propio y un 2027.
rng = np.random.default_rng(42)
modelos = (df["marca"] + "|" + df["modelo"]).value_counts()
elegidos = list(modelos.index[:25]) + list(rng.choice(modelos.index[25:], 40, replace=False))
sin_coef = next(k for k in modelos.index if k not in cats["modelo_ag"])
elegidos.append(sin_coef)
opciones_motor = ["sin_dato", "1.0", "1.6", "2.0", "3.0", "0.0"]
casos = []
for i, k in enumerate(elegidos):
    marca, modelo = k.split("|", 1)
    for j in range(4):
        anio = int(rng.choice([1975, 1990, 2005, 2012, 2018, 2023, 2026, 2027]))
        casos.append({"marca": marca, "modelo": modelo, "anio": anio,
                      "km": int(rng.choice([1000, 15000, 60000, 120000, 250000, 450000])),
                      "tipo_vendedor": str(rng.choice(["particular", "concesionaria"])),
                      "motor_titulo": str(rng.choice(opciones_motor)),
                      "transmision_titulo": str(rng.choice(["sin_dato", "manual", "automatica"])),
                      "combustible_titulo": str(rng.choice(["sin_dato", "nafta", "diesel", "hibrido"]))})
X = pd.DataFrame(casos)
X["antiguedad"] = ANIO_REF - X["anio"]
X["log_km"] = np.log(X["km"])
X[CAT_TITULO] = X[CAT_TITULO].astype("string")
pred_casos = pipe.predict(X[COLS])
assert np.abs(np.array([predecir(r) for _, r in X.iterrows()]) - pred_casos).max() < 1e-4
for c, p in zip(casos, pred_casos):
    c["log_precio_sklearn"] = round(float(p), 8)

# ---------- Salida ----------
opciones = {c: sorted(df[c].astype(str).value_counts().loc[lambda s: s >= 20].index.tolist()) for c in CAT_TITULO}
salida = {
    "version": 2,
    "intercepto": float(reg.intercept_), "num": num, "bisagras": bisagras, "pend_marca": pend_marca, "cats": cats,
    "anio_ref": ANIO_REF, "antiguedad_min": PARAMS.get("antiguedad_min"),
    "residuo_p05": round(float(q05), 4), "residuo_p25": round(float(q25), 4),
    "residuo_p75": round(float(q75), 4), "residuo_p95": round(float(q95), 4),
    "confianza": {"reglas": REGLAS, "niveles": niveles},
    "sesgo": sesgo, "catalogo": catalogo, "atipicos": atipicos, "opciones": opciones, "graficos": graficos,
    "meta": {"avisos": int(len(df)), "train": int(len(tr)), "test": int(len(te)), "fecha": FECHA,
             "modelo": "Ridge", "variante": C.get("variante", "A"), "alpha": C["alpha"],
             "error_mediano_pct": round(error_mediano, 1), "atipicos": int(df["atipico"].sum())},
}
texto = json.dumps(salida, ensure_ascii=False, separators=(",", ":"))
WEB.mkdir(exist_ok=True)
# Como script (no JSON + fetch): así index.html también abre con doble clic (file://).
(WEB / "modelo.js").write_text("window.MODELO_TASADOR=" + texto + ";\n", encoding="utf-8")
PRUEBAS.mkdir(exist_ok=True)
(PRUEBAS / "casos.json").write_text(json.dumps(casos, ensure_ascii=False, indent=0), encoding="utf-8")

print(f"Exportado web/modelo.js ({len(texto) / 1024:.0f} KB) · variante {salida['meta']['variante']}")
print(f"Diferencia máxima con sklearn en test: {dif:.2e} · error mediano en test {error_mediano:.1f} %")
print(f"Atípicos: {salida['meta']['atipicos']} · modelos y años con sesgo conocido: {len(sesgo)}")
print("Confianza:", json.dumps(niveles, ensure_ascii=False))
