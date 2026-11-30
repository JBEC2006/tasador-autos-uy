/* Fórmula del tasador: la misma que el pipeline de sklearn (Preparar + Ridge), escrita a mano.
   La genera y la verifica notebooks/exportar_tasador.py; pruebas/verificar_js.mjs corre este mismo
   archivo en Node contra predicciones de sklearn. Sin dependencias: anda en el navegador y en Node. */
(function (raiz) {
  'use strict';
  const TITULO = ['motor_titulo', 'transmision_titulo', 'combustible_titulo'];

  function antiguedad(M, anio) {
    const a = M.anio_ref - anio;
    return M.antiguedad_min == null ? a : Math.max(M.antiguedad_min, a);
  }

  // Todo lo que depende de la antigüedad x para una marca: pendiente común, tramos y pendiente propia
  // de las marcas grandes. Cada columna está estandarizada, por eso cada término resta su media.
  function fEdad(M, marca, x) {
    const n = M.num.antiguedad;
    let s = n.coef * (x - n.media) / n.escala;
    for (const b of M.bisagras || []) s += b.coef * (Math.max(0, x - b.nudo) - b.media) / b.escala;
    for (const m in M.pend_marca || {}) {
      const t = M.pend_marca[m];
      s += t.coef * ((marca === m ? x : 0) - t.media) / t.escala;
    }
    return s;
  }

  function claves(M, a) {
    const c = M.cats;
    const marcaAg = a.marca in c.marca_ag ? a.marca : 'otra_marca';
    const modelo = a.marca + '|' + a.modelo;
    return { marcaAg, modelo, modeloAg: modelo in c.modelo_ag ? modelo : marcaAg + '|otro', propio: modelo in c.modelo_ag };
  }

  // Devuelve la tasación en log separada en partes, para poder explicarla:
  // base = un auto típico de ese modelo (antigüedad y km medios, particular, título sin datos).
  function terminos(M, a) {
    const c = M.cats, n = M.num;
    const g = (col, v) => (c[col] && c[col][v]) || 0;
    const k = claves(M, a);
    const combo = (motor) => {
      const v = k.modelo + '|' + motor;
      return v in c.modelo_motor ? v : 'otro';
    };
    const motorModelo = (motor) => (c.modelo_motor ? g('modelo_motor', combo(motor)) : 0);
    const x = antiguedad(M, a.anio), xm = n.antiguedad.media;
    return {
      base: M.intercepto + g('marca_ag', k.marcaAg) + g('modelo_ag', k.modeloAg) + g('tipo_vendedor', 'particular')
        + TITULO.reduce((s, t) => s + g(t, 'sin_dato'), 0) + motorModelo('sin_dato') + fEdad(M, a.marca, xm),
      ant: fEdad(M, a.marca, x) - fEdad(M, a.marca, xm),
      km: n.log_km.coef * (Math.log(a.km) - n.log_km.media) / n.log_km.escala,
      vend: g('tipo_vendedor', a.vendedor) - g('tipo_vendedor', 'particular'),
      tit: TITULO.reduce((s, t) => s + g(t, a[t] || 'sin_dato') - g(t, 'sin_dato'), 0)
        + motorModelo(a.motor_titulo || 'sin_dato') - motorModelo('sin_dato')
    };
  }

  function logPrecio(M, a) {
    const t = terminos(M, a);
    return t.base + t.ant + t.km + t.vend + t.tit;
  }

  // Cuántos avisos normales (sin atípicos) hay de un modelo, o de un modelo y año.
  function avisos(M, marca, modelo, anio) {
    const porAnio = (M.catalogo[marca] || {})[modelo] || {};
    if (anio != null) return (porAnio[anio] || []).length;
    let n = 0;
    for (const y in porAnio) n += porAnio[y].length;
    return n;
  }

  // Confianza de la tasación. Las mismas reglas las aplica exportar_tasador.py para medir, fuera de
  // muestra, qué tan ancho es el error en cada nivel. Devuelve el nivel y los motivos (códigos).
  function confianza(M, a) {
    const r = M.confianza.reglas;
    const nModelo = avisos(M, a.marca, a.modelo), nAnio = avisos(M, a.marca, a.modelo, a.anio);
    const x = M.anio_ref - a.anio;
    const motivos = [];
    if (!claves(M, a).propio) motivos.push(['sin_coef', 'baja']);
    if (a.modelo === 'sin_modelo') motivos.push(['sin_modelo', 'baja']);
    if (nModelo < r.modelo_pocos) motivos.push(['modelo_pocos', 'baja']);
    else if (nModelo < r.modelo_algunos) motivos.push(['modelo_algunos', 'media']);
    if (x > r.antiguedad_baja) motivos.push(['clasico', 'baja']);
    else if (x > r.antiguedad_media) motivos.push(['viejo', 'media']);
    if (nAnio < r.anio_pocos) motivos.push(['anio_pocos', 'media']);
    if (a.km > r.km_alto) motivos.push(['km_alto', 'media']);
    const nivel = motivos.some((m) => m[1] === 'baja') ? 'baja' : motivos.length ? 'media' : 'alta';
    return { nivel, motivos: motivos.map((m) => m[0]), nModelo, nAnio };
  }

  const Tasar = { TITULO, antiguedad, terminos, logPrecio, avisos, confianza, claves };
  if (typeof module !== 'undefined' && module.exports) module.exports = Tasar;
  else raiz.Tasar = Tasar;
})(this);
