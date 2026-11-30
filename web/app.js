/* Interfaz del tasador. La fórmula está en tasar.js y el modelo exportado, en modelo.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const M = window.MODELO_TASADOR, T = window.Tasar;
  if (!M || !T) { $('que-auto').textContent = 'No se pudo cargar el modelo. Recargá la página.'; return; }

  const CERCA = 0.10;        // a menos de ±10 % de la tasación: precio de mercado
  const TOPE = 0.6;          // escala del velocímetro, en log(aviso / tasación)
  const LIMITE_TIPEO = Math.log(4); // más allá de ×4 o ÷4, el precio del aviso casi seguro está mal escrito
  const KM_MIN = 1000, KM_MAX = 500000, PRECIO_MAX = 2000000;
  const P05 = M.residuo_p05, P95 = M.residuo_p95;
  const NIVELES = M.confianza.niveles, REGLAS = M.confianza.reglas;
  // "Eléctrico" se muestra como combustible, pero en los datos casi todos los eléctricos vienen
  // marcados como cilindrada 0.0 y sin combustible (172 de 176): así lo tasa el modelo.
  const COMBUSTIBLES = [['sin_dato', 'No dice'], ['nafta', 'Nafta'], ['diesel', 'Diésel'], ['hibrido', 'Híbrido'], ['electrico', 'Eléctrico']];
  const CAJAS = [['sin_dato', 'No dice'], ['manual', 'Manual'], ['automatica', 'Automática']];
  const NOMBRE_MARCA = { leapmotor: 'Leapmotor', OMODA: 'Omoda' };
  const NS = 'http://www.w3.org/2000/svg';

  const miles = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const usd = (v) => 'USD ' + miles(v);
  const pct = (f, dec) => (f >= 0 ? '+' : '−') + Math.abs(f * 100).toFixed(dec == null ? 1 : dec).replace('.', ',') + ' %';
  const pctSin = (f, dec) => Math.abs(f * 100).toFixed(dec == null ? 1 : dec).replace('.', ',') + ' %';
  const numero = (s) => Number(String(s).replace(/\D/g, '').slice(0, 9)) || 0;
  const plural = (n, uno, varios) => miles(n) + ' ' + (n === 1 ? uno : varios);
  const nombreMarca = (m) => NOMBRE_MARCA[m] || m;
  const nombreModelo = (m) => (m === 'sin_modelo' ? 'Sin modelo especificado' : m);
  const nombreAuto = (a) => nombreMarca(a.marca) + (a.modelo === 'sin_modelo' ? ' sin modelo' : ' ' + a.modelo);
  const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const mqReducido = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducido = mqReducido.matches;
  if (mqReducido.addEventListener) mqReducido.addEventListener('change', (e) => { reducido = e.matches; });
  const tactil = () => window.matchMedia('(pointer: coarse)').matches;
  const el = (tag, at, padre) => {
    const e = document.createElementNS(NS, tag);
    for (const k in at) e.setAttribute(k, at[k]);
    if (padre) padre.appendChild(e);
    return e;
  };
  const nodo = (tag, clase, texto) => {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  };

  // ---------- Bloques que aparecen y desaparecen sin salto ----------
  // La altura (con márgenes y relleno) y la opacidad se animan; con movimiento reducido, o durante la
  // carga inicial, el cambio es directo.
  let animarBloques = false;
  const sinAnimar = () => reducido || !animarBloques || !Element.prototype.animate;
  const CERO = { height: '0px', marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 };
  function medida(el) {
    const cs = getComputedStyle(el);
    return { height: el.offsetHeight + 'px', marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 };
  }
  function animarAltura(el, desde, hasta, entra, alTerminar) {
    el.style.overflow = 'hidden';
    const an = el.animate([desde, hasta], entra
      ? { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' }
      : { duration: 280, easing: 'cubic-bezier(.4, 0, .6, 1)' });
    an.onfinish = () => { el.style.overflow = ''; if (alTerminar) alTerminar(); };
    an.oncancel = () => { el.style.overflow = ''; };
  }
  // Para bloques comunes: se ocultan con el atributo hidden al terminar de plegarse.
  function plegar(el, ver) {
    if (ver === (!el.hidden && !el.saliendo)) return;
    el.getAnimations().forEach((x) => x.cancel());
    el.saliendo = false;
    if (sinAnimar()) { el.hidden = !ver; return; }
    if (ver) { el.hidden = false; animarAltura(el, CERO, medida(el), true); }
    else { el.saliendo = true; animarAltura(el, medida(el), CERO, false, () => { el.saliendo = false; el.hidden = true; }); }
  }
  // Para regiones vivas (aria-live / role=status): no se ocultan, se vacían, así el lector de
  // pantalla sigue anunciando lo que aparece. Sin contenido, ocupan cero.
  function ponerTexto(el, ...contenido) {
    const queda = contenido.filter((c) => c !== '' && c != null);
    if (queda.length === 1 && typeof queda[0] === 'string' && !el.vaciando && el.textContent === queda[0] && !el.children.length) return;
    const estabaVacio = el.vaciando || (!el.textContent && !el.children.length);
    el.getAnimations().forEach((x) => x.cancel());
    el.vaciando = false;
    if (sinAnimar() || (estabaVacio && !queda.length)) { el.replaceChildren(...queda); return; }
    if (!queda.length) { el.vaciando = true; animarAltura(el, medida(el), CERO, false, () => { el.vaciando = false; el.replaceChildren(); }); return; }
    el.replaceChildren(...queda);
    if (estabaVacio) animarAltura(el, CERO, medida(el), true);
  }
  // "Más datos del aviso": abre y cierra deslizando, en lugar del salto nativo de <details>.
  function abrirDetalles(d, abrir) {
    if (abrir === (d.open && !d.classList.contains('cerrando'))) return;
    d.getAnimations().forEach((x) => x.cancel());
    d.classList.remove('cerrando');
    if (sinAnimar()) { d.open = abrir; return; }
    const sum = d.querySelector('summary');
    const cerrado = () => (sum.getBoundingClientRect().bottom - d.getBoundingClientRect().top) + 'px';
    const desde = d.offsetHeight + 'px';
    if (abrir) {
      d.open = true;
      animarAltura(d, { height: desde }, { height: d.offsetHeight + 'px' }, true);
      d.querySelectorAll(':scope > :not(summary)').forEach((h, i) => h.animate(
        [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, delay: 60 + i * 50, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }));
    } else {
      d.classList.add('cerrando');
      animarAltura(d, { height: desde }, { height: cerrado() }, false, () => { d.classList.remove('cerrando'); d.open = false; });
    }
  }

  // ---------- Catálogo ----------
  const porAnio = (ma, mo) => (M.catalogo[ma] || {})[mo] || {};
  const atipicosDe = (ma, mo, an) => (((M.atipicos[ma] || {})[mo] || {})[an]) || [];
  // Entradas de los filtros del sitio que no son una marca o un modelo propio: un error de tipeo (DSFK
  // por DFSK), modelos cargados como marca (Fusca, Versa), un carrito de golf, un alias de BYD con los
  // mismos modelos y un "2" de un solo aviso. No se ofrecen para elegir; sus avisos sí cuentan en el
  // modelo y en las estadísticas.
  const MARCAS_OCULTAS = new Set(['DSFK', 'Fusca', 'Versa', 'Club Car', 'BYD auto']);
  const MODELOS_OCULTOS = new Set(['Chevrolet|2']);
  const modelosDe = (ma) => (MARCAS_OCULTAS.has(ma) ? [] : Array.from(new Set(Object.keys(M.catalogo[ma] || {}).concat(Object.keys(M.atipicos[ma] || {}))))
    .filter((mo) => !MODELOS_OCULTOS.has(ma + '|' + mo)));
  const totalMarca = (ma) => modelosDe(ma).reduce((s, mo) => s + T.avisos(M, ma, mo), 0);
  // Todos los años entre el primero y el último con avisos de ese modelo: el modelo puede tasar un año
  // sin avisos (con confianza más baja), y así no desaparece un año que solo tiene avisos atípicos.
  function aniosDe(ma, mo) {
    const ys = Object.keys(porAnio(ma, mo)).concat(Object.keys((M.atipicos[ma] || {})[mo] || {})).map(Number);
    if (!ys.length) return [];
    const r = [];
    for (let y = Math.max(...ys); y >= Math.min(...ys); y--) r.push(y);
    return r;
  }

  // ---------- Desplegables propios ----------
  // El <select> sigue siendo la fuente de verdad (valor y opciones); esto solo lo dibuja y lo maneja.
  const desplegables = [];
  const normal = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function opciones(sel, valores, etiqueta) {
    sel.replaceChildren();
    for (const v of valores) {
      const r = etiqueta(v), o = document.createElement('option');
      o.value = v; o.textContent = Array.isArray(r) ? r[0] : r;
      if (Array.isArray(r) && r[1]) o.dataset.extra = r[1];
      sel.appendChild(o);
    }
  }
  function crearDesplegable(sel, buscar) {
    sel.classList.add('nativo'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    const caja = nodo('div', 'desplegable');
    sel.after(caja);
    const boton = nodo('button', 'disparador');
    boton.type = 'button'; boton.id = sel.id + '-btn';
    boton.setAttribute('aria-haspopup', 'listbox'); boton.setAttribute('aria-expanded', 'false');
    const valor = nodo('span', 'valor');
    boton.append(valor);
    boton.insertAdjacentHTML('beforeend', '<svg class="flecha-d" viewBox="0 0 14 9" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg>');
    const panel = nodo('div', 'panel');
    let entrada = null;
    if (buscar) {
      const b = nodo('div', 'buscador');
      b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6"/><path d="M13 13l5 5"/></svg>';
      entrada = document.createElement('input');
      entrada.type = 'text'; entrada.autocomplete = 'off'; entrada.spellcheck = false; entrada.enterKeyHint = 'done';
      b.append(entrada); panel.append(b);
    }
    const lista = nodo('ul');
    lista.setAttribute('role', 'listbox'); lista.tabIndex = -1; lista.id = sel.id + '-lista';
    panel.append(lista);
    caja.append(sel, boton, panel);
    boton.setAttribute('aria-controls', lista.id);
    const rotulo = document.querySelector('label[for="' + sel.id + '"]');
    if (rotulo) {
      rotulo.htmlFor = boton.id; rotulo.id = sel.id + '-rotulo';
      boton.setAttribute('aria-labelledby', rotulo.id + ' ' + boton.id);
      lista.setAttribute('aria-labelledby', rotulo.id);
      if (entrada) {
        entrada.placeholder = 'Buscar ' + rotulo.textContent.toLowerCase();
        entrada.setAttribute('aria-label', entrada.placeholder);
      }
    }
    if (entrada) {
      entrada.setAttribute('role', 'combobox'); entrada.setAttribute('aria-controls', lista.id);
      entrada.setAttribute('aria-expanded', 'true'); entrada.setAttribute('aria-autocomplete', 'list');
    }
    let items = [], activo = -1, tecleo = '', relojTecleo = null;
    const foco = () => (document.activeElement === entrada ? entrada : lista);

    function construir(filtro) {
      const f = normal((filtro || '').trim());
      lista.replaceChildren(); items = [];
      for (const o of sel.options) {
        if (f && !normal(o.textContent).includes(f)) continue;
        const li = nodo('li');
        li.setAttribute('role', 'option'); li.id = sel.id + '-op-' + items.length; li.dataset.valor = o.value;
        li.setAttribute('aria-selected', String(o.value === sel.value));
        li.append(nodo('span', null, o.textContent));
        if (o.dataset.extra) li.append(nodo('span', 'extra', o.dataset.extra));
        lista.appendChild(li); items.push(li);
      }
      if (!items.length) lista.append(nodo('li', 'vacio', 'No hay coincidencias'));
      const i = items.findIndex((li) => li.dataset.valor === sel.value);
      marcar(f ? 0 : Math.max(0, i), true);
    }
    function marcar(i, desplazar) {
      items.forEach((li, k) => li.classList.toggle('activo', k === i));
      activo = items.length ? i : -1;
      const id = items[activo] ? items[activo].id : '';
      lista.setAttribute('aria-activedescendant', id);
      if (entrada) entrada.setAttribute('aria-activedescendant', id);
      if (desplazar && items[activo]) items[activo].scrollIntoView({ block: 'nearest' });
    }
    function posicionar() {
      panel.classList.remove('arriba', 'derecha');
      const r = caja.getBoundingClientRect();
      const alto = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      const cabecera = 64, rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const abajo = alto - r.bottom - 16, arribaEsp = r.top - cabecera - 16;
      const extra = entrada ? 56 : 12;
      const arriba = abajo < 240 && arribaEsp > abajo;
      const disponible = (arriba ? arribaEsp : abajo) - extra;
      lista.style.setProperty('--alto-lista', Math.max(150, Math.min(18.5 * rem, disponible)) + 'px');
      panel.classList.toggle('arriba', arriba);
      if (panel.getBoundingClientRect().right > document.documentElement.clientWidth - 8) panel.classList.add('derecha');
    }
    function abrir() {
      if (boton.disabled || caja.classList.contains('abierto')) return;
      desplegables.forEach((d) => d.cerrar(false));
      if (entrada) entrada.value = '';
      construir('');
      posicionar();
      // Visible ya mismo, sin transición, para poder enfocarlo: una transición de visibility arranca
      // en "hidden" y el navegador no deja enfocar nada adentro.
      panel.style.transitionProperty = 'opacity, transform';
      panel.style.visibility = 'visible';
      caja.classList.add('abierto'); boton.setAttribute('aria-expanded', 'true');
      const li = items[activo];
      if (li) lista.scrollTop = li.offsetTop - lista.clientHeight / 2 + li.offsetHeight / 2;
      // En pantallas táctiles no se abre el teclado hasta que se toca el buscador.
      (entrada && !tactil() ? entrada : lista).focus({ preventScroll: true });
    }
    function cerrar(devolverFoco) {
      if (!caja.classList.contains('abierto')) return;
      caja.classList.remove('abierto'); boton.setAttribute('aria-expanded', 'false');
      panel.style.visibility = ''; panel.style.transitionProperty = '';
      if (devolverFoco) boton.focus({ preventScroll: true });
    }
    function elegir(v) {
      const cambia = v !== sel.value;
      sel.value = v; pintar(); cerrar(true);
      if (cambia) sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function pintar() {
      const o = sel.options[sel.selectedIndex];
      valor.textContent = boton.disabled && boton.dataset.textoDeshabilitado ? boton.dataset.textoDeshabilitado : (o ? o.textContent : '—');
      boton.classList.toggle('sin-dato', !!o && o.value === 'sin_dato');
    }
    function teclas(e) {
      const enLista = e.currentTarget === lista;
      const ir = (i) => { e.preventDefault(); marcar(Math.max(0, Math.min(items.length - 1, i)), true); };
      if (e.key === 'ArrowDown') ir(activo + 1);
      else if (e.key === 'ArrowUp') ir(activo - 1);
      else if (e.key === 'PageDown') ir(activo + 8);
      else if (e.key === 'PageUp') ir(activo - 8);
      else if (enLista && e.key === 'Home') ir(0);
      else if (enLista && e.key === 'End') ir(items.length - 1);
      else if (e.key === 'Enter' || (enLista && e.key === ' ' && !tecleo)) { e.preventDefault(); if (items[activo]) elegir(items[activo].dataset.valor); }
      else if (e.key === 'Escape') { e.preventDefault(); cerrar(true); }
      else if (e.key === 'Tab') cerrar(false);
      else if (enLista && entrada && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        entrada.focus(); // escribir con la lista enfocada pasa al buscador
      } else if (enLista && !entrada && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Sin buscador: escribir salta a la primera opción que empieza así (por ejemplo, "20" en el año).
        tecleo += normal(e.key); clearTimeout(relojTecleo); relojTecleo = setTimeout(() => { tecleo = ''; }, 700);
        const i = items.findIndex((li) => normal(li.textContent).startsWith(tecleo));
        if (i >= 0) ir(i);
      }
    }
    lista.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); });
    lista.addEventListener('click', (e) => {
      const li = e.target.closest('li[role="option"]');
      if (li) elegir(li.dataset.valor);
    });
    lista.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const li = e.target.closest('li[role="option"]');
      if (li && items.indexOf(li) !== activo) marcar(items.indexOf(li), false);
    });
    boton.addEventListener('click', () => (caja.classList.contains('abierto') ? cerrar(true) : abrir()));
    boton.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(); } });
    lista.addEventListener('keydown', teclas);
    if (entrada) { entrada.addEventListener('keydown', teclas); entrada.addEventListener('input', () => construir(entrada.value)); }
    caja.addEventListener('focusout', (e) => { if (e.relatedTarget && !caja.contains(e.relatedTarget)) cerrar(false); });
    const d = {
      caja, pintar, cerrar,
      deshabilitar(si, texto) { boton.disabled = si; if (si) boton.dataset.textoDeshabilitado = texto; else delete boton.dataset.textoDeshabilitado; pintar(); }
    };
    desplegables.push(d); pintar();
    return d;
  }
  document.addEventListener('pointerdown', (e) => desplegables.forEach((d) => { if (!d.caja.contains(e.target)) d.cerrar(false); }));
  window.addEventListener('resize', () => desplegables.forEach((d) => d.cerrar(false)));
  const pintarDesplegables = () => desplegables.forEach((d) => d.pintar());

  // ---------- Formulario ----------
  function llenarModelos(marca, elegido) {
    const mods = modelosDe(marca).sort((a, b) => (a === 'sin_modelo') - (b === 'sin_modelo') || T.avisos(M, marca, b) - T.avisos(M, marca, a) || a.localeCompare(b, 'es'));
    opciones($('modelo'), mods, (m) => [nombreModelo(m), plural(T.avisos(M, marca, m), 'aviso', 'avisos')]);
    $('modelo').value = mods.includes(elegido) ? elegido : mods[0];
  }
  function llenarAnios(elegido) {
    const ma = $('marca').value, mo = $('modelo').value, anios = aniosDe(ma, mo);
    const pa = porAnio(ma, mo);
    opciones($('anio'), anios, (y) => [String(y), pa[y] ? plural(pa[y].length, 'aviso', 'avisos') : 'sin avisos']);
    if (anios.includes(elegido)) $('anio').value = elegido;
    else {
      // El año con más avisos: un punto de partida que el modelo conoce bien.
      const mejor = anios.reduce((b, y) => ((pa[y] || []).length > (pa[b] || []).length ? y : b), anios[0]);
      $('anio').value = mejor;
    }
  }

  function leer() {
    const kmBruto = numero($('km').value);
    const comb = $('combustible').value, electrico = comb === 'electrico';
    return {
      marca: $('marca').value, modelo: $('modelo').value, anio: Number($('anio').value),
      kmBruto, km: Math.min(KM_MAX, Math.max(KM_MIN, kmBruto)),
      vendedor: $('v-conc').checked ? 'concesionaria' : 'particular',
      comb, electrico,
      combustible_titulo: electrico ? 'sin_dato' : comb,
      motor_titulo: electrico ? '0.0' : $('motor').value,
      transmision_titulo: $('transmision').value,
      publicado: Math.min(PRECIO_MAX, numero($('publicado').value)) || null
    };
  }
  const sinTitulo = (a) => a.comb === 'sin_dato' && a.motor_titulo === 'sin_dato' && a.transmision_titulo === 'sin_dato';

  // ---------- Precio ----------
  let anterior = null, autoAnterior = null, animacion = null;
  // El número cuenta hasta la tasación nueva; la raya roja barre solo cuando cambia el auto
  // (marca, modelo o año), no con cada tecla del precio del aviso ni al mover los km.
  let autoBarrido = null;
  function contar(destino, auto) {
    const e = $('monto');
    const b = $('barrido');
    if (auto !== autoBarrido) {
      autoBarrido = auto;
      if (!reducido && b.animate) b.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 900, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    if (anterior && Math.abs(destino / anterior - 1) < 1e-9) return;   // la tasación no cambió
    if (animacion) cancelAnimationFrame(animacion);
    if (reducido) { e.textContent = miles(destino); return; }
    const desde = anterior || destino * 0.6, t0 = performance.now(), dur = anterior ? 600 : 1200;
    const paso = (t) => {
      const k = Math.min(1, (t - t0) / dur), f = 1 - Math.pow(1 - k, 4);
      e.textContent = miles(desde + (destino - desde) * f);
      if (k < 1) animacion = requestAnimationFrame(paso);
    };
    animacion = requestAnimationFrame(paso);
  }

  function textoConfianza(a, c) {
    const auto = nombreAuto(a);
    const frases = {
      sin_coef: 'no hay avisos de este modelo para entrenar, así que se tasa con el promedio de la marca',
      sin_modelo: 'son avisos que no dicen el modelo y mezclan autos muy distintos',
      modelo_pocos: 'hay solo ' + plural(c.nModelo, 'aviso', 'avisos') + ' de ' + auto,
      modelo_algunos: 'hay ' + plural(c.nModelo, 'aviso', 'avisos') + ' de ' + auto,
      clasico: 'tiene más de ' + REGLAS.antiguedad_baja + ' años, y los clásicos se publican a precios muy dispares',
      viejo: 'tiene más de ' + REGLAS.antiguedad_media + ' años',
      anio_pocos: c.nAnio ? 'hay solo ' + plural(c.nAnio, 'aviso', 'avisos') + ' de ese año' : 'no hay avisos de ese año',
      km_alto: 'tiene más de ' + miles(REGLAS.km_alto) + ' km y casi no hay avisos así'
    };
    const error = 'En casos así, la mitad de las tasaciones se equivoca menos de ' + pctSin(NIVELES[c.nivel].error_mediano_pct / 100) + '.';
    if (c.nivel === 'alta') {
      return ['Confianza alta.', ' Hay ' + plural(c.nModelo, 'aviso', 'avisos') + ' de ' + auto + ', ' + miles(c.nAnio) + ' de ese año. ' + error];
    }
    const nombre = c.nivel === 'media' ? 'Confianza media' : 'Confianza baja';
    // Los dos motivos que más pesan (el orden de la lista es el de importancia); los demás sobran.
    const orden = ['sin_coef', 'sin_modelo', 'clasico', 'modelo_pocos', 'anio_pocos', 'km_alto', 'viejo', 'modelo_algunos'];
    let motivos = c.motivos.slice().sort((x, y) => orden.indexOf(x) - orden.indexOf(y));
    if (motivos.includes('sin_coef') || motivos.includes('sin_modelo')) motivos = motivos.filter((m) => m !== 'modelo_pocos');
    const lista = motivos.slice(0, 2).map((m) => frases[m]);
    return [nombre + ':', ' ' + lista.join(' y ') + '. ' + error];
  }

  function mostrarSesgo(a) {
    const p = $('sesgo');
    const s = M.sesgo[a.marca + '|' + a.modelo + '|' + a.anio];
    if (s == null || !sinTitulo(a)) { plegar(p, false); return; }
    const n = (porAnio(a.marca, a.modelo)[a.anio] || []).length;
    const dif = Math.exp(s) - 1;
    p.replaceChildren(
      'Los ' + miles(n) + ' avisos de ' + nombreAuto(a) + ' ' + a.anio + ' piden en general un ' + pctSin(dif, 0) +
      (dif > 0 ? ' más' : ' menos') + ' que esta tasación: suele pasar cuando conviven versiones distintas. Si el aviso dice la cilindrada o el combustible, '
    );
    const b = nodo('button', null, 'cargalos');
    b.type = 'button';
    b.addEventListener('click', () => { abrirDetalles($('mas-datos'), true); $('combustible-btn').focus({ preventScroll: true }); $('mas-datos').scrollIntoView({ behavior: reducido ? 'auto' : 'smooth', block: 'nearest' }); });
    p.append(b, '.');
    plegar(p, true);
  }

  // ---------- Velocímetro ----------
  const CX = 216, CY = 196, R = 150;
  const recortar = (r) => Math.max(-TOPE, Math.min(TOPE, r));
  const angulo = (r) => Math.PI * (1 - (recortar(r) + TOPE) / (2 * TOPE));
  const punto = (r, rad) => [CX + rad * Math.cos(angulo(r)), CY - rad * Math.sin(angulo(r))];
  function arco(r1, r2, rad) {
    const [x1, y1] = punto(r1, rad), [x2, y2] = punto(r2, rad);
    return 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' A' + rad + ' ' + rad + ' 0 0 1 ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }
  function construirMedidor() {
    const s = $('medidor');
    s.replaceChildren();
    const hueco = 0.012;
    const zonas = [[-TOPE, P05, 'var(--rojo)'], [P05, -CERCA, 'var(--gris-claro)'], [-CERCA, CERCA, 'var(--asfalto)'],
      [CERCA, P95, 'var(--gris-claro)'], [P95, TOPE, 'var(--rojo)']];
    zonas.forEach(([a, b, color], i) => el('path', { d: arco(a + (i ? hueco : 0), b - (i < zonas.length - 1 ? hueco : 0), R), class: 'zona', stroke: color }, s));
    for (let v = -0.6; v <= 0.6001; v += 0.1) {
      const [x1, y1] = punto(v, R - 22), [x2, y2] = punto(v, R - 32);
      el('line', { x1, y1, x2, y2, class: 'marca-fina' }, s);
    }
    for (const [v, ancla] of [[P05, 'end'], [P95, 'start']]) {
      const [x, y] = punto(v, R + 18);
      el('text', { x, y: y + 4, 'text-anchor': ancla, class: 'lim' }, s).textContent = pct(Math.exp(v) - 1, 0);
    }
    el('text', { x: CX, y: CY - R - 18, 'text-anchor': 'middle' }, s).textContent = 'tasación';
    el('text', { x: CX - R, y: CY + 26, 'text-anchor': 'middle' }, s).textContent = 'barato';
    el('text', { x: CX + R, y: CY + 26, 'text-anchor': 'middle' }, s).textContent = 'caro';
    const g = el('g', { id: 'aguja', class: 'quieta' }, s);
    el('path', { d: 'M' + (CX - 6) + ' ' + CY + ' L' + CX + ' ' + (CY - R + 26) + ' L' + (CX + 6) + ' ' + CY + ' Z', fill: 'var(--asfalto)' }, g);
    el('circle', { cx: CX, cy: CY, r: 14, fill: 'var(--asfalto)' }, s);
    el('circle', { cx: CX, cy: CY, r: 5, fill: 'var(--blanco)' }, s);
    g.style.transform = 'rotate(-90deg)';
  }
  let veredictoTexto = '';
  function medidor(a, pred) {
    const v = $('veredicto');
    let grados = -90, quieta = true, sello, clase, texto;
    if (!a.publicado) {
      clase = 'espera'; sello = 'Sin precio';
      texto = 'Escribí el precio de un aviso y te decimos si está en precio, barato o caro.';
    } else {
      const r = Math.log(a.publicado / pred), dif = a.publicado / pred - 1;
      grados = recortar(r) / TOPE * 90; quieta = false;
      // Fuera de ×4 o ÷4 casi seguro es un error de tipeo o de moneda, no un precio caro o barato.
      if (r < -LIMITE_TIPEO) { clase = 'fuera'; sello = 'Revisá el precio'; texto = 'Es menos de la cuarta parte de la tasación. ¿Está en dólares y completo?'; }
      else if (r > LIMITE_TIPEO) { clase = 'fuera'; sello = 'Revisá el precio'; texto = 'Es más de cuatro veces la tasación. ¿Está en dólares y sin dígitos de más?'; }
      else if (r < P05) { clase = 'fuera'; sello = 'Muy por debajo'; texto = 'Está entre el 5 % más barato. Puede ser una oportunidad, pero lo más común es un error de carga o algo que el aviso no dice.'; }
      else if (r > P95) { clase = 'fuera'; sello = 'Muy por encima'; texto = 'Está entre el 5 % más caro: una versión especial o un aviso caro.'; }
      else if (Math.abs(r) <= CERCA) { clase = 'mercado'; sello = 'Precio de mercado'; texto = 'Dentro de lo esperable para este auto.'; }
      else { clase = 'cerca'; sello = dif < 0 ? 'Algo barato' : 'Algo caro'; texto = 'Se aleja de la tasación, pero dentro de lo que se ve en el mercado.'; }
    }
    const previo = v.dataset.sello;
    const s = nodo('span', 'sello ' + clase + (previo && previo !== sello && !reducido ? ' pop' : ''), sello);
    const p = nodo('p');
    if (a.publicado && sello === 'Revisá el precio') {
      p.textContent = texto;
      veredictoTexto = 'Tu aviso: ' + texto;
    } else if (a.publicado) {
      const dif = pct(a.publicado / pred - 1);
      p.append(nodo('b', null, dif), ' respecto de la tasación. ' + texto);
      veredictoTexto = 'Tu aviso: ' + sello + ', ' + dif + ' respecto de la tasación.';
    } else { p.textContent = texto; veredictoTexto = ''; }
    v.replaceChildren(s, p);
    v.dataset.sello = sello;
    const g = $('aguja');
    g.style.transform = 'rotate(' + grados + 'deg)';
    g.classList.toggle('quieta', quieta);
  }

  // ---------- Avisos reales del mismo modelo y año ----------
  let franjaClave = null, franjaEscala = null, franjaAncho = 0, ultimo = null;
  function pasoRedondo(rango, max) {
    for (const p of [250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000]) if (rango / p <= max) return p;
    return 200000;
  }
  function dibujarFranja(reales, animar) {
    const W = Math.max(260, Math.round($('franja').clientWidth)), H = 150, EJE = 112, X0 = 10, X1 = W - 10;
    franjaAncho = W;
    const { lo, hi } = franjaEscala;
    const xs = (v) => X0 + (v - lo) / (hi - lo) * (X1 - X0);
    const s = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true', focusable: 'false' });
    el('line', { x1: X0, y1: EJE + 9, x2: X1, y2: EJE + 9, stroke: 'var(--gris-claro)', 'stroke-width': 2 }, s);
    const p = pasoRedondo(hi - lo, W < 480 ? 4 : 6);
    for (let v = Math.ceil(lo / p) * p; v <= hi; v += p) {
      el('line', { x1: xs(v), y1: EJE + 9, x2: xs(v), y2: EJE + 15, stroke: 'var(--gris-medio)', 'stroke-width': 2 }, s);
      el('text', { x: xs(v), y: EJE + 32, 'text-anchor': 'middle' }, s).textContent = miles(v);
    }
    // Cada aviso es un punto; los que caen en la misma columna se apilan. Si una pila no entra,
    // los puntos se achican en vez de desaparecer.
    const ancho = 13, pilas = {};
    for (const v of reales) { const b = Math.round(xs(v) / ancho); pilas[b] = (pilas[b] || 0) + 1; }
    const maxPila = Math.max(1, ...Object.values(pilas));
    const paso = Math.min(ancho, (EJE - 44) / Math.max(1, maxPila - 1));
    const r = Math.max(1.8, Math.min(5.6, paso / 2 - 0.4));
    const altura = {};
    reales.forEach((v, i) => {
      const b = Math.round(xs(v) / ancho), k = altura[b] = (altura[b] || 0) + 1;
      const c = el('circle', { cx: Math.max(X0, Math.min(X1, b * ancho)).toFixed(1), cy: (EJE - (k - 1) * paso).toFixed(1), r: r.toFixed(1), class: 'punto' + (animar && !reducido ? ' cae' : '') }, s);
      if (animar && !reducido) c.style.animationDelay = Math.min(i * 0.012, 0.6) + 's';
    });
    for (const [id, color, y1] of [['m-tas', 'var(--rojo)', 8], ['m-pub', 'var(--azul)', 30]]) {
      const g = el('g', { id, class: 'marcador' }, s);
      el('line', { x1: 0, y1: y1 + 6, x2: 0, y2: EJE + 9, stroke: color, 'stroke-width': 3.5, 'stroke-linecap': 'round' }, g);
      el('circle', { cx: 0, cy: y1 + 6, r: 5, fill: color }, g);
      el('text', { x: 8, y: y1 + 10, fill: color }, g);
    }
    $('franja').replaceChildren(s);
  }
  function franja(a, pred) {
    const reales = porAnio(a.marca, a.modelo)[a.anio] || [], at = atipicosDe(a.marca, a.modelo, a.anio);
    const auto = nombreAuto(a) + ' ' + a.anio;
    $('franja-titulo').textContent = reales.length ? plural(reales.length, 'aviso real', 'avisos reales') + ' de ' + auto : 'No hay avisos de ' + auto + ' en los datos';
    ponerTexto($('franja-nota'), at.length
      ? 'No se muestran ' + plural(at.length, 'aviso atípico', 'avisos atípicos') + ' (' + at.map(usd).join(', ') + '): ' +
        (at.length === 1 ? 'pide' : 'piden') + ' más del doble o menos de la mitad de lo esperable, a menudo por un año o un precio mal cargado.'
      : '');
    const clave = a.marca + '|' + a.modelo + '|' + a.anio;
    const nueva = clave !== franjaClave;
    if (nueva || pred < franjaEscala.lo || pred > franjaEscala.hi) {
      const todos = reales.concat([pred]);
      let lo = Math.min(...todos) * 0.86, hi = Math.max(...todos) * 1.14;
      if (hi - lo < 2000) { lo -= 1000; hi += 1000; }
      franjaEscala = { lo: Math.max(0, lo), hi, reales };
      franjaClave = clave;
      dibujarFranja(reales, nueva);
    }
    ubicarMarcadores(a, pred);
  }
  function ubicarMarcadores(a, pred) {
    const W = franjaAncho, X0 = 10, X1 = W - 10, { lo, hi } = franjaEscala;
    const xs = (v) => X0 + (v - lo) / (hi - lo) * (X1 - X0);
    // La etiqueta va hacia el lado preferido si entra y si no, hacia el otro (medida con el ancho real
    // del texto). Si la larga no entra de ningún lado, se usa la corta.
    const ubicar = (id, v, etiquetas, derecha) => {
      const g = $(id), x = Math.max(X0, Math.min(X1, xs(v))), t = g.querySelector('text');
      let haciaDerecha = derecha;
      for (const [k, etiqueta] of etiquetas.entries()) {
        t.textContent = etiqueta;
        const ancho = (t.getComputedTextLength() || etiqueta.length * 7.5) + 12;
        const cabeDer = x + ancho <= W, cabeIzq = x - ancho >= 0;
        if (cabeDer || cabeIzq || k === etiquetas.length - 1) {
          haciaDerecha = (cabeDer && cabeIzq) ? derecha : cabeDer || (!cabeIzq && W - x >= x);
          break;
        }
      }
      t.setAttribute('x', haciaDerecha ? 9 : -9); t.setAttribute('text-anchor', haciaDerecha ? 'start' : 'end');
      g.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
    };
    const pubDerecha = a.publicado ? a.publicado >= pred : true;
    ubicar('m-tas', pred, ['tasación ' + usd(pred), usd(pred)], !pubDerecha);
    const gp = $('m-pub');
    if (a.publicado) {
      const fuera = a.publicado < lo || a.publicado > hi;
      ubicar('m-pub', a.publicado, fuera ? ['tu aviso, ' + usd(a.publicado), usd(a.publicado)] : ['tu aviso'], pubDerecha);
      gp.style.opacity = 1;
    } else gp.style.opacity = 0;
  }
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      const w = Math.round($('franja').clientWidth);
      if (ultimo && franjaEscala && Math.abs(w - franjaAncho) > 2) { dibujarFranja(franjaEscala.reales, false); ubicarMarcadores(ultimo.a, ultimo.pred); }
    }).observe($('franja'));
  }

  // ---------- Desglose ----------
  const FILAS = ['base', 'ant', 'km', 'vend', 'tit', 'total'];
  function construirDesglose() {
    $('desglose').replaceChildren(...FILAS.map((k) => {
      const f = nodo('div', 'fila' + (k === 'base' || k === 'total' ? ' ' + k : ''));
      f.id = 'd-' + k;
      f.append(nodo('span', 'et'));
      if (k === 'base' || k === 'total') f.append(nodo('span', 'hueco'));
      else { const z = nodo('span', 'eje-z'); z.setAttribute('aria-hidden', 'true'); z.append(nodo('i')); f.append(z); }
      f.append(nodo('span', 'v'));
      return f;
    }));
  }
  function desglose(a, t, pred) {
    const fila = (k, etiqueta, valor, z) => {
      const f = $('d-' + k), v = f.querySelector('.v');
      f.querySelector('.et').replaceChildren(...[].concat(etiqueta));
      if (z === undefined) { v.textContent = valor; return; }
      const d = Math.exp(z) - 1, baja = d < -1e-9;
      v.textContent = Math.abs(d) < 5e-4 ? '0,0 %' : pct(d); v.classList.toggle('baja', baja);
      const i = f.querySelector('i'), w = Math.min(50, Math.abs(d) / 0.4 * 50);   // la mitad de la barra = ±40 %
      i.style.width = w + '%'; i.style.left = (baja ? 50 - w : 50) + '%'; i.classList.toggle('baja', baja);
    };
    const antMedia = Math.round(M.num.antiguedad.media), kmMedio = Math.round(Math.exp(M.num.log_km.media) / 1000) * 1000;
    fila('base', [nodo('b', null, nombreAuto(a)), ' típico: ' + antMedia + ' años, ' + miles(kmMedio) + ' km'], usd(Math.exp(t.base)));
    const x = M.anio_ref - a.anio;
    fila('ant', x < 0 ? 'Modelo ' + a.anio + ': cuenta como 0 km de antigüedad' : 'Antigüedad: ' + plural(x, 'año', 'años'), null, t.ant);
    fila('km', 'Kilómetros: ' + miles(a.km), null, t.km);
    fila('vend', a.vendedor === 'particular' ? 'Lo vende un particular' : 'Lo vende una concesionaria', null, t.vend);
    fila('tit', sinTitulo(a) ? 'Sin datos del título' : 'Datos del título', null, t.tit);
    fila('total', 'Tasación', usd(pred));
  }

  // ---------- Estado en la URL ----------
  let tocado = false, relojUrl = null, relojResumen = null;
  function consulta(a) {
    const p = new URLSearchParams();
    p.set('marca', a.marca); p.set('modelo', a.modelo); p.set('anio', a.anio); p.set('km', a.kmBruto);
    if (a.vendedor === 'concesionaria') p.set('vende', 'concesionaria');
    if (a.comb !== 'sin_dato') p.set('combustible', a.comb);
    if (!a.electrico && a.motor_titulo !== 'sin_dato') p.set('cilindrada', a.motor_titulo);
    if (a.transmision_titulo !== 'sin_dato') p.set('caja', a.transmision_titulo);
    if (a.publicado) p.set('precio', a.publicado);
    return '?' + p.toString();
  }
  function guardarUrl(a) {
    if (!tocado) return;
    clearTimeout(relojUrl);
    relojUrl = setTimeout(() => { try { history.replaceState(null, '', consulta(a)); } catch (e) { /* file:// en algunos navegadores */ } }, 350);
  }
  function desdeUrl() {
    const p = new URLSearchParams(location.search), marca = p.get('marca');
    if (!marca || !modelosDe(marca).length) return null;
    const modelo = p.get('modelo');
    if (!modelosDe(marca).includes(modelo)) return { marca };
    const anio = Number(p.get('anio'));
    const valido = (v, lista) => (lista.some((o) => o[0] === v) ? v : 'sin_dato');
    return {
      marca, modelo, anio: aniosDe(marca, modelo).includes(anio) ? anio : null,
      km: p.has('km') ? Math.min(KM_MAX, numero(p.get('km'))) : null,
      vendedor: p.get('vende') === 'concesionaria' ? 'concesionaria' : 'particular',
      comb: valido(p.get('combustible'), COMBUSTIBLES),
      motor: M.opciones.motor_titulo.includes(p.get('cilindrada')) && p.get('cilindrada') !== '0.0' ? p.get('cilindrada') : 'sin_dato',
      caja: valido(p.get('caja'), CAJAS),
      precio: Math.min(PRECIO_MAX, numero(p.get('precio') || '')) || null
    };
  }

  // ---------- Tasar ----------
  function tasar(mostrarDelta) {
    const a = leer();
    const t = T.terminos(M, a);
    const pred = Math.exp(t.base + t.ant + t.km + t.vend + t.tit);
    const c = T.confianza(M, a), nivel = NIVELES[c.nivel];
    contar(pred, a.marca + '|' + a.modelo + '|' + a.anio);
    const auto = nombreAuto(a) + ' ' + a.anio;
    $('que-auto').textContent = auto + ', ' + miles(a.km) + ' km, ' + (a.vendedor === 'particular' ? 'particular' : 'concesionaria');
    const rango = $('rango');
    rango.replaceChildren('La mitad de los autos así se publica entre ', nodo('b', null, usd(pred * Math.exp(nivel.p25))), ' y ', nodo('b', null, usd(pred * Math.exp(nivel.p75))), '.');
    if (mostrarDelta && anterior && autoAnterior === a.marca + '|' + a.modelo && Math.abs(pred / anterior - 1) > 1e-6) {
      rango.append(' ', nodo('span', 'delta', 'Antes: ' + usd(anterior) + ' (' + pct(pred / anterior - 1) + ').'));
    }
    const [fuerte, resto] = textoConfianza(a, c);
    $('confianza-texto').replaceChildren(nodo('b', null, fuerte), resto);
    $('senal').dataset.nivel = c.nivel;
    $('confianza').hidden = false;
    mostrarSesgo(a);
    const pa = porAnio(a.marca, a.modelo)[a.anio] || [];
    $('pista-anio').textContent = a.anio > M.anio_ref ? 'Modelo ' + a.anio + ': se tasa como un auto del año.'
      : pa.length ? plural(pa.length, 'aviso', 'avisos') + ' de este año en los datos' : 'No hay avisos de este año: la tasación sale de los años vecinos.';
    const nota = $('km-nota');
    const textoKm = a.kmBruto < KM_MIN ? 'Con menos de 1.000 km se tasa como 1.000 km: casi no hay avisos de autos usados con tan pocos.'
      : a.kmBruto > KM_MAX ? 'El tasador llega hasta ' + miles(KM_MAX) + ' km: se tasa con ese valor.'
        : a.kmBruto > REGLAS.km_alto ? 'Más de ' + miles(REGLAS.km_alto) + ' km: casi no hay avisos así.' : '';
    if (textoKm) nota.classList.toggle('aviso', a.kmBruto > KM_MAX || a.kmBruto > REGLAS.km_alto);
    ponerTexto(nota, textoKm);
    medidor(a, pred); franja(a, pred); desglose(a, t, pred);
    pintarDesplegables();
    $('bp-auto').textContent = auto + ', ' + miles(a.km) + ' km';
    $('bp-monto').textContent = usd(pred);
    ultimo = { a, pred };
    anterior = pred; autoAnterior = a.marca + '|' + a.modelo;
    guardarUrl(a);
    clearTimeout(relojResumen);
    relojResumen = setTimeout(() => {
      $('resumen').textContent = 'Tasación de ' + auto + ': ' + usd(pred) + '. ' + fuerte.replace(':', '.') + ' ' + veredictoTexto;
    }, 900);
  }

  // ---------- Kilómetros y precio ----------
  function ponerKm(v, origen) {
    const km = Math.max(0, v);
    const barra = Math.min(km, 300000);
    if (origen !== 'barra') $('km-rango').value = barra;
    $('km-rango').setAttribute('aria-valuetext', miles(barra) + ' km');
    $('ruta-km').style.setProperty('--f', barra / 300000);
    if (origen !== 'texto') $('km').value = km ? miles(km) : '';
  }
  // Formatea con puntos mientras se escribe sin mover el cursor de lugar.
  function formatearAlEscribir(input) {
    const pos = input.selectionStart == null ? input.value.length : input.selectionStart;
    const digitosAntes = input.value.slice(0, pos).replace(/\D/g, '').length;
    const n = numero(input.value);
    input.value = n ? miles(n) : '';
    let i = 0, vistos = 0;
    while (i < input.value.length && vistos < digitosAntes) { if (/\d/.test(input.value[i])) vistos++; i++; }
    if (document.activeElement === input) input.setSelectionRange(i, i);
  }

  function marcarChapa(boton) {
    document.querySelectorAll('.chapa').forEach((c) => c.setAttribute('aria-pressed', String(c === boton)));
  }
  function cargar(e, boton) {
    $('marca').value = e.marca; llenarModelos(e.marca, e.modelo); llenarAnios(e.anio);
    ponerKm(e.km, 'codigo');
    if (e.vendedor) { $('v-conc').checked = e.vendedor === 'concesionaria'; $('v-part').checked = !$('v-conc').checked; }
    $('combustible').value = e.comb || 'sin_dato';
    $('motor').value = e.motor || 'sin_dato';
    $('transmision').value = e.caja || 'sin_dato';
    $('publicado').value = e.precio ? miles(e.precio) : '';
    if ((e.comb || 'sin_dato') !== 'sin_dato' || (e.motor || 'sin_dato') !== 'sin_dato' || (e.caja || 'sin_dato') !== 'sin_dato') $('mas-datos').open = true;
    actualizarElectrico(); actualizarSegmento();
    marcarChapa(boton);
    anterior = null; tasar(false);
  }
  function actualizarElectrico() {
    const electrico = $('combustible').value === 'electrico';
    if (electrico) $('motor').value = 'sin_dato';
    motorDesplegable.deshabilitar(electrico, 'No aplica');
  }
  function actualizarSegmento() { document.querySelector('.segmento').classList.toggle('derecha', $('v-conc').checked); }

  // ---------- Compartir ----------
  function mensaje(t) { const m = $('copiado'); ponerTexto(m, t); clearTimeout(mensaje.reloj); mensaje.reloj = setTimeout(() => ponerTexto(m), 5000); }
  function urlActual() { return new URL(consulta(leer()), location.href).href; }
  async function copiar() {
    tocado = true;
    const url = urlActual();
    try { history.replaceState(null, '', consulta(leer())); } catch (e) { /* sin historial */ }
    try {
      // Algunos navegadores embebidos (el de LinkedIn, por ejemplo) dejan la promesa colgada esperando un
      // permiso que nunca llega: después de 1,2 s se pasa al método alternativo.
      await Promise.race([navigator.clipboard.writeText(url), new Promise((_, no) => setTimeout(no, 1200))]);
      mensaje('Link copiado. Quien lo abra ve esta misma tasación.');
      return;
    } catch (e) { /* navegadores embebidos sin portapapeles */ }
    const ta = document.createElement('textarea');
    ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) { mensaje('Link copiado. Quien lo abra ve esta misma tasación.'); return; }
    const m = $('copiado'), input = document.createElement('input');
    input.value = url; input.readOnly = true; input.setAttribute('aria-label', 'Link de esta tasación');
    clearTimeout(mensaje.reloj);
    ponerTexto(m, 'Copiá este link:', document.createElement('br'), input);
    input.focus(); input.select();
  }

  // ---------- Barra con la tasación en pantallas chicas ----------
  function vigilarBarra() {
    const barra = $('barra-precio');
    if (!('IntersectionObserver' in window)) return;
    let resultadoVisible = false, debajo = true;
    // Entra y sale deslizándose desde abajo (clase "oculta"); oculta, no se puede enfocar (inert).
    const pintar = () => { const ocultar = resultadoVisible || !debajo; barra.classList.toggle('oculta', ocultar); barra.inert = ocultar; };
    new IntersectionObserver(([e]) => {
      resultadoVisible = e.isIntersecting;
      debajo = e.boundingClientRect.top > 0;
      pintar();
    }, { threshold: 0, rootMargin: '0px 0px -30% 0px' }).observe($('monto'));
  }

  // ---------- Inicio ----------
  function iniciar() {
    document.querySelectorAll('[data-dato="avisos"]').forEach((e) => { e.textContent = miles(M.meta.avisos); });
    document.querySelectorAll('[data-dato="test"]').forEach((e) => { e.textContent = miles(M.meta.test); });
    document.querySelectorAll('[data-dato="error"]').forEach((e) => { e.textContent = pctSin(M.meta.error_mediano_pct / 100); });
    const marcas = Array.from(new Set(Object.keys(M.catalogo).concat(Object.keys(M.atipicos))))
      .filter((m) => modelosDe(m).length)
      .sort((a, b) => nombreMarca(a).localeCompare(nombreMarca(b), 'es', { sensitivity: 'base' }));
    opciones($('marca'), marcas, (m) => [nombreMarca(m), plural(totalMarca(m), 'aviso', 'avisos')]);
    opciones($('combustible'), COMBUSTIBLES.map((c) => c[0]), (v) => COMBUSTIBLES.find((c) => c[0] === v)[1]);
    opciones($('transmision'), CAJAS.map((c) => c[0]), (v) => CAJAS.find((c) => c[0] === v)[1]);
    const motores = M.opciones.motor_titulo.filter((v) => v !== 'sin_dato' && v !== '0.0').sort((a, b) => Number(a) - Number(b));
    opciones($('motor'), ['sin_dato'].concat(motores), (v) => (v === 'sin_dato' ? 'No dice' : v));

    // Las chapas de ejemplo están en el HTML; acá solo se conectan (y se esconde la que no exista en los datos).
    const chapas = [];
    document.querySelectorAll('.chapa').forEach((b) => {
      const e = { marca: b.dataset.marca, modelo: b.dataset.modelo, anio: Number(b.dataset.anio), km: Number(b.dataset.km) };
      if (!porAnio(e.marca, e.modelo)[e.anio]) { b.hidden = true; return; }
      b.addEventListener('click', () => { tocado = true; cargar(e, b); });
      chapas.push([e, b]);
    });

    construirMedidor(); construirDesglose();
    crearDesplegable($('marca'), true); crearDesplegable($('modelo'), true); crearDesplegable($('anio'), false);
    crearDesplegable($('combustible'), false);
    motorDesplegable = crearDesplegable($('motor'), false);
    crearDesplegable($('transmision'), false);

    const cambio = (fn) => () => { tocado = true; fn(); marcarChapa(null); tasar(true); };
    $('marca').addEventListener('change', cambio(() => { llenarModelos($('marca').value); llenarAnios(); }));
    $('modelo').addEventListener('change', cambio(() => llenarAnios(Number($('anio').value))));
    $('anio').addEventListener('change', cambio(() => {}));
    $('combustible').addEventListener('change', cambio(actualizarElectrico));
    for (const id of ['motor', 'transmision']) $(id).addEventListener('change', cambio(() => {}));
    $('km-rango').addEventListener('input', cambio(() => ponerKm(Number($('km-rango').value), 'barra')));
    $('km').addEventListener('input', cambio(() => { formatearAlEscribir($('km')); ponerKm(numero($('km').value), 'texto'); }));
    $('km').addEventListener('blur', () => ponerKm(Math.min(KM_MAX, numero($('km').value)), 'codigo'));
    $('publicado').addEventListener('input', () => { tocado = true; formatearAlEscribir($('publicado')); tasar(true); });
    document.querySelectorAll('input[name="vendedor"]').forEach((r) => r.addEventListener('change', cambio(actualizarSegmento)));
    $('form').addEventListener('submit', (e) => e.preventDefault());
    for (const id of ['km', 'publicado']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('copiar').addEventListener('click', copiar);
    if (navigator.share && tactil()) {
      $('compartir').hidden = false;
      $('compartir').addEventListener('click', () => {
        const a = leer();
        navigator.share({ title: 'Tasación de ' + nombreAuto(a) + ' ' + a.anio, text: nombreAuto(a) + ' ' + a.anio + ', ' + miles(a.km) + ' km: ' + $('bp-monto').textContent, url: urlActual() }).catch(() => {});
      });
    }
    vigilarBarra();
    $('mas-datos').querySelector('summary').addEventListener('click', (e) => { e.preventDefault(); abrirDetalles($('mas-datos'), !$('mas-datos').open || $('mas-datos').classList.contains('cerrando')); });

    const u = desdeUrl();
    if (u) {
      tocado = true;
      const e = { marca: u.marca, modelo: u.modelo, anio: u.anio, km: u.km == null ? 90000 : u.km, vendedor: u.vendedor, comb: u.comb, motor: u.motor, caja: u.caja, precio: u.precio };
      if (!e.modelo) { $('marca').value = e.marca; llenarModelos(e.marca); llenarAnios(); ponerKm(e.km, 'codigo'); marcarChapa(null); tasar(false); }
      else cargar(e, (chapas.find(([x]) => x.marca === e.marca && x.modelo === e.modelo && x.anio === e.anio && x.km === e.km) || [])[1] || null);
    } else if (chapas.length) cargar(chapas[0][0], chapas[0][1]);
    requestAnimationFrame(() => { animarBloques = true; });
  }
  // ---------- Gráficos de "Qué tan preciso es" y "Cómo se hizo" ----------
  // Datos agregados que exporta exportar_tasador.py (no hay avisos individuales).
  function tip(lienzo) {
    let t = lienzo.querySelector('.tip');
    if (!t) { t = nodo('div', 'tip'); t.setAttribute('aria-hidden', 'true'); lienzo.append(t); }
    return t;
  }
  function mostrarTip(lienzo, x, y, texto) {
    const t = tip(lienzo);
    t.textContent = texto;
    const medio = t.offsetWidth / 2 + 4;
    t.style.left = Math.max(medio, Math.min(lienzo.clientWidth - medio, x)) + 'px';
    t.style.top = y + 'px';
    t.classList.add('ver');
  }
  const ocultarTip = (lienzo) => { const t = lienzo.querySelector('.tip'); if (t) t.classList.remove('ver'); };
  const conSigno = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' %';

  function graficoErrores() {
    const G = M.graficos.errores, lienzo = document.querySelector('#g-errores .lienzo');
    if (!lienzo) return;
    const W = Math.max(260, lienzo.clientWidth), H = W < 480 ? 190 : 230, m = { l: 4, r: 4, t: 22, b: 34 };
    const n = G.conteos.length, max = Math.max(...G.conteos), ancho = (W - m.l - m.r) / n;
    const x = (p) => m.l + (p - G.desde) / (G.paso * n) * (W - m.l - m.r);
    const s = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true', focusable: 'false' });
    el('rect', { x: x(-10), y: m.t - 6, width: x(10) - x(-10), height: H - m.b - m.t + 6, fill: 'var(--gris-ruta)', rx: 3 }, s);
    el('text', { x: x(0), y: m.t - 10, 'text-anchor': 'middle', class: 'g-fuerte' }, s).textContent = '±10 %';
    const barras = [];
    G.conteos.forEach((c, i) => {
      const desde = G.desde + i * G.paso, h = Math.max(1, c / max * (H - m.t - m.b - 4));
      const dentro = desde >= -10 && desde + G.paso <= 10;
      barras.push(el('rect', { x: (m.l + i * ancho + 1).toFixed(1), y: (H - m.b - h).toFixed(1), width: Math.max(1, ancho - 2).toFixed(1), height: h.toFixed(1), rx: 2, class: dentro ? 'g-barra dentro' : 'g-barra' }, s));
    });
    el('line', { x1: x(0), x2: x(0), y1: m.t - 2, y2: H - m.b, stroke: 'var(--rojo)', 'stroke-width': 2 }, s);
    el('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, stroke: 'var(--gris-medio)', 'stroke-width': 1 }, s);
    for (const v of [-50, -25, 0, 25, 50]) {
      el('text', { x: x(v), y: H - m.b + 18, 'text-anchor': v === -50 ? 'start' : v === 50 ? 'end' : 'middle', class: v === 0 ? 'g-rojo' : '' }, s).textContent = v === 0 ? 'tasación' : conSigno(v);
    }
    el('text', { x: m.l, y: H - 2, 'text-anchor': 'start' }, s).textContent = 'piden menos';
    el('text', { x: W - m.r, y: H - 2, 'text-anchor': 'end' }, s).textContent = 'piden más';
    // Zonas de hover del alto completo, más fáciles de acertar que la barra.
    G.conteos.forEach((c, i) => {
      const desde = G.desde + i * G.paso;
      const rango = i === 0 ? '45 % o más por debajo' : i === n - 1 ? '45 % o más por encima' : 'Entre ' + conSigno(desde) + ' y ' + conSigno(desde + G.paso);
      const texto = rango + ': ' + miles(c) + ' avisos (' + (c / G.n * 100).toFixed(1).replace('.', ',') + ' %)';
      const z = el('rect', { x: m.l + i * ancho, y: 0, width: ancho, height: H - m.b, fill: 'transparent' }, s);
      z.addEventListener('pointerenter', () => { barras[i].classList.add('activa'); mostrarTip(lienzo, m.l + i * ancho + ancho / 2, Number(barras[i].getAttribute('y')) - 8, texto); });
      z.addEventListener('pointerleave', () => { barras[i].classList.remove('activa'); ocultarTip(lienzo); });
    });
    lienzo.replaceChildren(s);
  }

  function graficoDepreciacion() {
    const lienzo = document.querySelector('#g-depreciacion .lienzo');
    if (!lienzo) return;
    const D = M.graficos.depreciacion.filter((d) => d.a <= 20), A = 20;
    const W = Math.max(260, lienzo.clientWidth), H = W < 480 ? 220 : 270, m = { l: 52, r: 10, t: 12, b: 30 };
    const paso = 10000, tope = Math.ceil(Math.max(...D.map((d) => d.p75)) / paso) * paso;
    const x = (a) => m.l + a / A * (W - m.l - m.r), y = (v) => m.t + (1 - v / tope) * (H - m.t - m.b);
    const s = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true', focusable: 'false' });
    for (let v = 0; v <= tope; v += paso) {
      el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: v ? 'var(--gris-claro)' : 'var(--gris-medio)', 'stroke-width': 1 }, s);
      el('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, s).textContent = v ? miles(v) : '0';
    }
    for (const a of W < 480 ? [0, 10, 20] : [0, 5, 10, 15, 20]) el('text', { x: x(a), y: H - m.b + 18, 'text-anchor': a === 0 ? 'start' : a === A ? 'end' : 'middle' }, s).textContent = a === 0 ? 'del año' : a + ' años';
    const franja = D.map((d) => x(d.a).toFixed(1) + ' ' + y(d.p75).toFixed(1)).concat(D.slice().reverse().map((d) => x(d.a).toFixed(1) + ' ' + y(d.p25).toFixed(1)));
    el('path', { d: 'M' + franja.join(' L') + ' Z', fill: '#DADEE4', opacity: 0.75 }, s);
    el('path', { d: 'M' + D.map((d) => x(d.a).toFixed(1) + ' ' + y(d.p50).toFixed(1)).join(' L'), fill: 'none', stroke: 'var(--asfalto)', 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, s);
    const en = (a) => D.find((d) => d.a === a);
    // Etiquetas directas: la franja, arriba de su borde; la línea, debajo de ella donde la franja ya es angosta.
    const aF = W < 480 ? 8 : 7, aL = W < 480 ? 13 : 14;
    el('text', { x: x(aF), y: y(en(aF).p75) - 8, 'text-anchor': 'start' }, s).textContent = 'la mitad de los avisos';
    el('text', { x: x(aL), y: y(en(aL).p25) + 16, 'text-anchor': 'start', class: 'g-fuerte' }, s).textContent = 'precio mediano';
    const guia = el('line', { y1: m.t, y2: H - m.b, stroke: 'var(--asfalto)', 'stroke-width': 1, opacity: 0 }, s);
    const punto = el('circle', { r: 5, fill: 'var(--asfalto)', stroke: 'var(--blanco)', 'stroke-width': 2, opacity: 0 }, s);
    const zona = el('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H - m.b, fill: 'transparent' }, s);
    const mover = (e) => {
      const r = s.getBoundingClientRect(), px = (e.clientX - r.left) * (W / r.width);
      const a = Math.max(0, Math.min(A, Math.round((px - m.l) / (W - m.l - m.r) * A))), d = en(a);
      guia.setAttribute('x1', x(a)); guia.setAttribute('x2', x(a)); guia.setAttribute('opacity', 0.35);
      punto.setAttribute('cx', x(a)); punto.setAttribute('cy', y(d.p50)); punto.setAttribute('opacity', 1);
      mostrarTip(lienzo, x(a), y(d.p75) - 10, (a ? plural(a, 'año', 'años') : 'Del año') + ': ' + usd(d.p50) + ', la mitad entre ' + miles(d.p25) + ' y ' + miles(d.p75));
    };
    zona.addEventListener('pointermove', mover);
    zona.addEventListener('pointerdown', mover);
    zona.addEventListener('pointerleave', () => { guia.setAttribute('opacity', 0); punto.setAttribute('opacity', 0); ocultarTip(lienzo); });
    lienzo.replaceChildren(s);
  }

  function iniciarGraficos() {
    if (!M.graficos) return;
    const E = M.graficos.errores, D = M.graficos.depreciacion;
    const pon = (k, t) => document.querySelectorAll('[data-dato="' + k + '"]').forEach((e) => { e.textContent = t; });
    pon('dentro10', Math.round(E.dentro_10) + ' %');
    pon('dentro20', Math.round(E.dentro_20) + ' %');
    // Ritmo anual: pendiente de log(precio mediano) entre 1 y 20 años (mínimos cuadrados).
    const pts = D.filter((d) => d.a >= 1 && d.a <= 20), mx = pts.reduce((s, d) => s + d.a, 0) / pts.length;
    const my = pts.reduce((s, d) => s + Math.log(d.p50), 0) / pts.length;
    const b = pts.reduce((s, d) => s + (d.a - mx) * (Math.log(d.p50) - my), 0) / pts.reduce((s, d) => s + (d.a - mx) ** 2, 0);
    pon('anual', pctSin(1 - Math.exp(b), 0));
    const dibujar = () => { graficoErrores(); graficoDepreciacion(); };
    dibujar();
    if (window.ResizeObserver) {
      let ancho = 0;
      new ResizeObserver(() => { const w = document.querySelector('.info-cuerpo').clientWidth; if (Math.abs(w - ancho) > 2) { ancho = w; dibujar(); } })
        .observe(document.querySelector('#precision .info-cuerpo'));
    }
  }

  let motorDesplegable = null;
  iniciar();
  iniciarGraficos();
  // Las etiquetas del gráfico de avisos se ubican midiendo el texto: se vuelven a medir con la fuente final.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ultimo) ubicarMarcadores(ultimo.a, ultimo.pred); });
})();

/* Menú del celular: botón de tres rayas que abre las secciones. Aparte del tasador, para que ande
   aunque el modelo no cargue. */
(function () {
  'use strict';
  const cab = document.querySelector('.cabecera'), btn = document.getElementById('menu-btn');
  const nav = document.getElementById('nav'), velo = document.getElementById('velo');
  if (!cab || !btn || !nav || !velo) return;
  const angosta = window.matchMedia('(max-width: 600px)');
  let abierto = false;
  function poner(v, devolverFoco) {
    if (v === abierto) return;
    abierto = v;
    cab.classList.toggle('abierta', v);
    velo.classList.toggle('ver', v);
    document.documentElement.classList.toggle('menu-abierto', v);
    btn.setAttribute('aria-expanded', String(v));
    if (!v && devolverFoco) btn.focus();
  }
  btn.addEventListener('click', () => poner(!abierto));
  velo.addEventListener('click', () => poner(false));
  // Al elegir una sección se cierra antes de que el navegador salte al ancla.
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) poner(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && abierto) poner(false, true); });
  cab.addEventListener('focusout', (e) => { if (abierto && e.relatedTarget && !cab.contains(e.relatedTarget)) poner(false); });
  const alCambiar = () => { if (!angosta.matches) poner(false); };
  if (angosta.addEventListener) angosta.addEventListener('change', alCambiar); else angosta.addListener(alCambiar);
})();
