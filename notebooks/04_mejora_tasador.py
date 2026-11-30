"""¿Se puede mejorar el modelo del informe para el tasador publicado?

Correr desde notebooks/ (después del 02):  ..\\.venv\\Scripts\\python 04_mejora_tasador.py

Compara el modelo del informe (A) con variantes que atacan los errores que se vieron en los residuos:
  B   antigüedad por tramos (nudos en 2, 10 y 20 años) y antigüedad mínima 0: 0 km y clásicos.
  F   efecto modelo × cilindrada del título: mezcla de versiones (Amarok V6 frente a 2.0, Polo 1.0...).
  B+F las dos juntas.

Reglas, fijadas antes de correr:
- Todo se decide con los mismos 5 folds agrupados (GroupKFold por grupo_gemelo) sobre train, como el 02.
  Cada variante elige su alpha en esa misma validación.
- Una variante se adopta si su RMSE_log mejora al de A en al menos 4 de los 5 folds y la mejora media
  supera su error estándar. Entre las que pasan, gana la de menor RMSE medio.
- Test no decide nada: ya se usó para el informe. Se informa una sola vez, para A y para la elegida.

Escribe data/resultados_mejora.csv (métricas agregadas, sin filas de avisos) y data/modelo_tasador.json
(la configuración que usa exportar_tasador.py).
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.pipeline import Pipeline

from preparar import Preparar, COLS, CAT_TITULO

sys.stdout.reconfigure(encoding="utf-8")   # la consola de Windows no sabe escribir "≥"
DATA = Path("../data")
df = pd.read_csv(DATA / "autos_clean.csv")
df[CAT_TITULO] = df[CAT_TITULO].astype("string").fillna("sin_dato")
M = json.loads((DATA / "mejor_modelo.json").read_text(encoding="utf-8"))

idx_tr, idx_te = next(GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
                      .split(df, groups=df["grupo_gemelo"]))
tr, te = df.iloc[idx_tr], df.iloc[idx_te]
folds = list(GroupKFold(n_splits=5).split(tr, groups=tr["grupo_gemelo"]))

BASE = dict(umbral=M["umbral"], interaccion=M["interaccion"], umbral_interaccion=M["umbral_interaccion"])
TRAMOS = dict(antiguedad_min=0, nudos=(2, 10, 20))
VARIANTES = {
    "A": ("Modelo del informe", {}),
    "B": ("Antigüedad por tramos", TRAMOS),
    "F10": ("Modelo × cilindrada (≥ 10 avisos)", dict(umbral_motor=10)),
    "F20": ("Modelo × cilindrada (≥ 20 avisos)", dict(umbral_motor=20)),
    "B+F10": ("Tramos + modelo × cilindrada (≥ 10)", dict(TRAMOS, umbral_motor=10)),
    "B+F20": ("Tramos + modelo × cilindrada (≥ 20)", dict(TRAMOS, umbral_motor=20)),
}
ALFAS = [M["alpha"]] + [a for a in (0.1, 1.0, 3.16) if not np.isclose(a, M["alpha"])]

PICKUPS = r"^(Amarok|Hilux|Ranger|Frontier|NP300 Frontier|S10|L200|Saveiro|Strada|Oroch|Montana|Toro|D-21|Poer)$"
SUBGRUPOS = {
    "clasicos": lambda d: d["anio"] <= 1995,
    "20a30": lambda d: d["anio"].between(1996, 2006),
    "nuevos": lambda d: d["anio"] >= 2025,
    "pickups_recientes": lambda d: d["modelo"].str.match(PICKUPS) & (d["anio"] >= 2021),
}


def tubo(extra, alpha):
    return Pipeline([("prep", Preparar(**BASE, **extra)), ("reg", Ridge(alpha=alpha))])


def rmse(r):
    return float(np.sqrt(np.mean(np.square(r))))


def err_mediano(r):
    """|predicho/real − 1| mediano, en %, como el notebook 02."""
    return float(np.median(np.abs(np.exp(-np.asarray(r)) - 1)) * 100)


def validar(extra, alpha):
    """RMSE_log por fold y residuos fuera de fold (real − predicho) sobre todo train."""
    oof = pd.Series(np.nan, index=tr.index)
    por_fold = []
    for i_fit, i_val in folds:
        a, b = tr.iloc[i_fit], tr.iloc[i_val]
        p = tubo(extra, alpha).fit(a[COLS], a["log_precio"]).predict(b[COLS])
        r = b["log_precio"].to_numpy() - p
        oof.iloc[i_val] = r
        por_fold.append(rmse(r))
    return np.array(por_fold), oof


filas, oofs = [], {}
for clave, (nombre, extra) in VARIANTES.items():
    mejor = None
    for alpha in ALFAS:
        f, oof = validar(extra, alpha)
        if mejor is None or f.mean() < mejor[1].mean():
            mejor = (alpha, f, oof)
    alpha, f, oof = mejor
    oofs[clave] = (alpha, f, oof)
    fila = {"clave": clave, "variante": nombre, "alpha": alpha,
            "cv_rmse_log": round(f.mean(), 4), "cv_rmse_sd": round(f.std(ddof=1), 4),
            "cv_error_%_mediano": round(err_mediano(oof), 2)}
    for g, cond in SUBGRUPOS.items():
        m = cond(tr).to_numpy()
        fila[f"cv_{g}_n"] = int(m.sum())
        fila[f"cv_{g}_error_%"] = round(err_mediano(oof[m]), 1)
        fila[f"cv_{g}_residuo_mediano"] = round(float(np.median(oof[m])), 3)
    filas.append(fila)
    print(f"{clave:6s} alpha={alpha:<6.3g} CV RMSE_log {f.mean():.4f} ± {f.std(ddof=1):.4f} · "
          f"error mediano {fila['cv_error_%_mediano']:.2f} %", flush=True)

res = pd.DataFrame(filas).set_index("clave")
a_folds = oofs["A"][1]
assert abs(a_folds.mean() - 0.2181) < 0.002, f"A no reproduce el CV del notebook 02 ({a_folds.mean():.4f})"

candidatas = []
for clave in VARIANTES:
    d = a_folds - oofs[clave][1]                # positivo = la variante mejora
    res.loc[clave, "folds_que_mejora"] = int((d > 0).sum())
    res.loc[clave, "mejora_media"] = round(d.mean(), 4)
    res.loc[clave, "mejora_error_estandar"] = round(d.std(ddof=1) / np.sqrt(len(d)), 4)
    if clave != "A" and (d > 0).sum() >= 4 and d.mean() > d.std(ddof=1) / np.sqrt(len(d)):
        candidatas.append(clave)
elegida = min(candidatas, key=lambda c: oofs[c][1].mean()) if candidatas else "A"
res["adoptada"] = res.index == elegida

# Test, una sola vez: el informe ya lo usó, así que es orientativo.
for clave in dict.fromkeys(["A", elegida]):
    extra, alpha = VARIANTES[clave][1], oofs[clave][0]
    r = te["log_precio"].to_numpy() - tubo(extra, alpha).fit(tr[COLS], tr["log_precio"]).predict(te[COLS])
    res.loc[clave, "test_rmse_log"] = round(rmse(r), 4)
    res.loc[clave, "test_error_%_mediano"] = round(err_mediano(r), 2)
    for g, cond in SUBGRUPOS.items():
        m = cond(te).to_numpy()
        res.loc[clave, f"test_{g}_error_%"] = round(err_mediano(r[m]), 1)

res.to_csv(DATA / "resultados_mejora.csv")
config = {"variante": elegida, "descripcion": VARIANTES[elegida][0], "modelo": "Ridge",
          "alpha": oofs[elegida][0], **BASE, **VARIANTES[elegida][1]}
config = {k: (list(v) if isinstance(v, tuple) else v) for k, v in config.items()}
(DATA / "modelo_tasador.json").write_text(json.dumps(config, indent=2, ensure_ascii=False), encoding="utf-8")

pd.set_option("display.width", 220)
print(res.drop(columns=[c for c in res.columns if c.endswith("_n")]).T.to_string())
print(f"\nAdoptada: {elegida} ({VARIANTES[elegida][0]})")
