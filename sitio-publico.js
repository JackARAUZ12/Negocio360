/* ============================================================
   SITIO-PUBLICO.JS — Negocio360 · Página pública (index.html)
   Dibuja toda la página a partir del contenido publicado desde el
   panel de administrador (tabla sitio_publico, lectura pública).
   - Si nunca se publicó nada o no hay internet: contenido de fábrica
     (sitio-publico-default.js) o la última copia guardada en el equipo.
   - index.html?vista=borrador: vista previa del editor (no publicada).
   - Todo el texto se escapa: nada de lo escrito en el editor puede
     inyectar código en la página.
   ============================================================ */
(function () {
  'use strict';
  const URL_BASE = 'https://zvlincmqmmoclqhykejv.supabase.co';
  const CLAVE = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
  const CACHE = 'n360_sitio_cache_v1';
  const PREVIA = new URLSearchParams(location.search).get('vista') === 'borrador';
  const DEF = window.N360_SITIO_DEFAULT || {};

  // ---------- utilidades seguras ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // *texto* = resaltado · salto de línea = <br>
  const fmt = s => esc(s).replace(/\*([^*\n]+)\*/g, '<span class="hl">$1</span>').replace(/\n/g, '<br>');
  const plano = s => String(s == null ? '' : s).replace(/\*/g, '');
  function url(u, C) {
    u = String(u == null ? '' : u).trim();
    if (!u) return '';
    if (u === 'whatsapp') return waLink(C);
    if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
    if (/^#[\w-]*$/.test(u)) return u;
    if (/^[\w./-]+(\.html?)?(\?[\w=&%.-]*)?(#[\w-]*)?$/i.test(u) && !/^\/\//.test(u) && !/:/.test(u)) return u;
    return '';
  }
  function waLink(C) {
    const g = (C && C.general) || {};
    const n = String(g.whatsapp || '').replace(/\D/g, '');
    if (!n) return '';
    return 'https://wa.me/' + n + (g.whatsapp_mensaje ? '?text=' + encodeURIComponent(g.whatsapp_mensaje) : '');
  }
  const ext = u => /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : '';
  const lista = a => Array.isArray(a) ? a : [];
  const ID = { hero: 'inicio', cta: 'contacto' };
  const idDe = k => ID[k] || k;

  // Mezcla lo publicado sobre lo de fábrica (si falta un campo nuevo, se usa el de fábrica)
  function mezclar(base, dato) {
    if (Array.isArray(base) || Array.isArray(dato)) return Array.isArray(dato) ? dato : base;
    if (base && typeof base === 'object') {
      const r = {};
      const d = dato && typeof dato === 'object' ? dato : {};
      Object.keys(base).forEach(k => { r[k] = mezclar(base[k], d[k]); });
      Object.keys(d).forEach(k => { if (!(k in r)) r[k] = d[k]; });
      return r;
    }
    return dato === undefined ? base : dato;
  }

  // ---------- secciones ----------
  const ICO_OK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICO_NO = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 6.5l7 7m0-7l-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICO_WA = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.47-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.41-.08-.13-.28-.2-.57-.35M12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.16-3.48-8.41z"/></svg>';

  function cabecera(sec, k) {
    if (!sec.etiqueta && !sec.titulo && !sec.subtitulo) return '';
    return `<div class="sec-cab rv">${sec.etiqueta ? `<span class="sec-etq">${esc(sec.etiqueta)}</span>` : ''}${sec.titulo ? `<h2 class="sec-tit">${fmt(sec.titulo)}</h2>` : ''}${sec.subtitulo ? `<p class="sec-sub">${fmt(sec.subtitulo)}</p>` : ''}</div>`;
  }

  function maqueta(C) {
    const marca = esc(C.general.marca || 'Negocio360');
    return `<div class="mq" aria-hidden="true">
      <div class="mq-ventana">
        <div class="mq-barra"><i></i><i></i><i></i><span>${marca} · Resumen de hoy</span></div>
        <div class="mq-cuerpo">
          <div class="mq-kpis">
            <div class="mq-kpi"><small>Ventas de hoy</small><b>C$ 18,450</b><em class="up">▲ 12%</em></div>
            <div class="mq-kpi"><small>Ganancia</small><b>C$ 6,210</b><em class="up">▲ 8%</em></div>
            <div class="mq-kpi"><small>En Caja</small><b>C$ 24,900</b><em>3 cuentas</em></div>
          </div>
          <div class="mq-graf">
            <div class="mq-graf-cab"><span>Ventas de la semana</span><span class="mq-chip">Esta semana</span></div>
            <svg viewBox="0 0 300 110" preserveAspectRatio="none">
              <defs><linearGradient id="mqg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--ac)" stop-opacity=".35"/><stop offset="1" stop-color="var(--ac)" stop-opacity="0"/></linearGradient></defs>
              <path d="M0 88 C30 80 45 62 75 66 S120 40 150 46 S200 24 225 30 S270 12 300 16 L300 110 L0 110Z" fill="url(#mqg)"/>
              <path class="mq-linea" d="M0 88 C30 80 45 62 75 66 S120 40 150 46 S200 24 225 30 S270 12 300 16" fill="none" stroke="var(--ac)" stroke-width="3" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="mq-filas">
            <div><span>🧴 Detergente 1L × 12</span><b>C$ 1,260</b></div>
            <div><span>🍚 Arroz 100 lb × 2</span><b>C$ 3,900</b></div>
            <div><span>🥤 Gaseosa 3L × 6</span><b>C$ 540</b></div>
          </div>
        </div>
      </div>
      <div class="mq-flota f1"><span class="mq-ok">✓</span><div><b>Venta registrada</b><small>V-001284 · C$ 1,260 · Efectivo</small></div></div>
      <div class="mq-flota f2"><span class="mq-wa">${ICO_WA}</span><div><b>Comprobante enviado</b><small>por WhatsApp al cliente</small></div></div>
      <div class="mq-flota f3"><span class="mq-al">!</span><div><b>Existencia baja</b><small>Aceite 1L · quedan 4</small></div></div>
    </div>`;
  }

  const SEC = {
    hero(s, C) {
      const b1 = url(s.boton1_enlace, C), b2 = url(s.boton2_enlace, C);
      const img = url(s.imagen, C);
      return `<section id="inicio" class="hero"><div class="hero-fondo" aria-hidden="true"></div><div class="cont hero-in">
        <div class="hero-txt rv">
          ${s.insignia ? `<span class="hero-ins"><i></i>${esc(s.insignia)}</span>` : ''}
          <h1 class="hero-tit">${fmt(s.titulo)}</h1>
          ${s.subtitulo ? `<p class="hero-sub">${fmt(s.subtitulo)}</p>` : ''}
          <div class="hero-btns">
            ${s.boton1_texto && b1 ? `<a class="btn btn-pri btn-lg" href="${esc(b1)}"${ext(b1)}>${esc(s.boton1_texto)} <span class="fl">→</span></a>` : ''}
            ${s.boton2_texto && b2 ? `<a class="btn btn-sec btn-lg" href="${esc(b2)}"${ext(b2)}>${esc(s.boton2_texto)}</a>` : ''}
          </div>
          ${lista(s.puntos).length ? `<ul class="hero-pts">${lista(s.puntos).map(p => `<li>${ICO_OK}${esc(p.texto)}</li>`).join('')}</ul>` : ''}
        </div>
        <div class="hero-vis rv d2">${img ? `<img class="hero-img" src="${esc(img)}" alt="${esc(plano(s.titulo))}" loading="eager">` : maqueta(C)}</div>
      </div></section>`;
    },
    cifras(s) {
      const it = lista(s.items); if (!it.length) return '';
      return `<section id="cifras" class="cifras"><div class="cont"><div class="cifras-in rv">${it.map(c => `<div class="cifra"><b>${esc(c.valor)}</b><span>${esc(c.texto)}</span></div>`).join('')}</div></div></section>`;
    },
    funciones(s) {
      return `<section id="funciones" class="sec"><div class="cont">${cabecera(s)}<div class="grid-fun">${lista(s.items).map((f, i) => `
        <article class="fun rv" style="--d:${(i % 3) * 60}ms"><div class="fun-ico">${esc(f.icono)}</div><h3>${esc(f.titulo)}</h3><p>${fmt(f.texto)}</p></article>`).join('')}</div></div></section>`;
    },
    negocios(s) {
      return `<section id="negocios" class="sec sec-alt"><div class="cont">${cabecera(s)}<div class="grid-neg">${lista(s.items).map((n, i) => `
        <div class="neg rv" style="--d:${(i % 4) * 50}ms"><span class="neg-ico">${esc(n.icono)}</span><div><b>${esc(n.nombre)}</b>${n.texto ? `<small>${esc(n.texto)}</small>` : ''}</div></div>`).join('')}</div></div></section>`;
    },
    pasos(s) {
      return `<section id="pasos" class="sec"><div class="cont">${cabecera(s)}<ol class="pasos">${lista(s.items).map((p, i) => `
        <li class="paso rv" style="--d:${i * 70}ms"><span class="paso-n">${i + 1}</span><h3>${esc(p.titulo)}</h3><p>${fmt(p.texto)}</p></li>`).join('')}</ol></div></section>`;
    },
    planes(s, C) {
      const it = lista(s.items);
      const n = Math.min(Math.max(it.length, 1), 4);
      return `<section id="planes" class="sec sec-alt planes-sec"><div class="cont">${cabecera(s)}
        <div class="grid-pla n${n}">${it.map((p, i) => {
          const en = url(p.boton_enlace, C) || 'register.html';
          return `<article class="pla rv${p.destacado ? ' dest' : ''}" style="--d:${i * 80}ms">
            ${p.destacado && p.insignia ? `<span class="pla-ins">${esc(p.insignia)}</span>` : (!p.destacado && p.insignia ? `<span class="pla-ins sec">${esc(p.insignia)}</span>` : '')}
            <h3 class="pla-nom">${esc(p.nombre)}</h3>
            ${p.descripcion ? `<p class="pla-desc">${fmt(p.descripcion)}</p>` : ''}
            <div class="pla-precio">${String(p.precio || '').trim() !== '' && !isNaN(Number(String(p.precio).replace(',', '.'))) ? `<span class="pla-mon">${esc(s.moneda || '')}</span><span class="pla-num">${esc(p.precio)}</span><span class="pla-per">${esc(p.periodo || '')}</span>` : `<span class="pla-num txt">${esc(p.precio || '')}</span>`}</div>
            <a class="btn ${p.destacado ? 'btn-pri' : 'btn-sec'} btn-blq" href="${esc(en)}"${ext(en)}>${esc(p.boton_texto || 'Comenzar')}</a>
            ${p.incluye_titulo ? `<div class="pla-inc">${esc(p.incluye_titulo)}</div>` : ''}
            <ul class="pla-car">${lista(p.caracteristicas).map(c => `<li class="${c.incluido === false ? 'no' : 'si'}">${c.incluido === false ? ICO_NO : ICO_OK}<span>${esc(c.texto)}</span></li>`).join('')}</ul>
          </article>`;
        }).join('')}</div>
        ${s.nota ? `<p class="pla-nota rv">${fmt(s.nota)}</p>` : ''}</div></section>`;
    },
    demo(s) {
      const id = String(s.youtube || '').trim().replace(/^.*(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{6,}).*$/, '$1');
      if (!/^[\w-]{6,20}$/.test(id)) return '';
      return `<section id="demo" class="sec"><div class="cont">${cabecera(s)}<div class="video rv"><iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}" title="${esc(plano(s.titulo) || 'Demo')}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div></div></section>`;
    },
    apps(s, C) {
      const it = lista(s.items).filter(a => url(a.enlace, C)); if (!it.length) return '';
      return `<section id="apps" class="sec"><div class="cont">${cabecera(s)}<div class="grid-apps">${it.map((a, i) => {
        const en = url(a.enlace, C);
        return `<div class="app rv" style="--d:${i * 80}ms"><span class="app-ico">${esc(a.icono)}</span><div class="app-txt"><h3>${esc(a.titulo)}</h3><p>${fmt(a.texto)}</p>${a.nota ? `<small>${esc(a.nota)}</small>` : ''}</div><a class="btn btn-sec" href="${esc(en)}"${/\.(apk|exe)$/i.test(en) ? ' download rel="noopener"' : ext(en)}>${esc(a.boton_texto || 'Descargar')}</a></div>`;
      }).join('')}</div></div></section>`;
    },
    testimonios(s) {
      const it = lista(s.items).filter(t => t.texto && t.nombre); if (!it.length) return '';
      const ini = n => String(n).trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();
      return `<section id="testimonios" class="sec sec-alt"><div class="cont">${cabecera(s)}<div class="grid-tes">${it.map((t, i) => `
        <figure class="tes rv" style="--d:${(i % 3) * 70}ms"><blockquote>${fmt(t.texto)}</blockquote><figcaption><span class="tes-av">${esc(ini(t.nombre))}</span><span><b>${esc(t.nombre)}</b>${t.negocio ? `<small>${esc(t.negocio)}</small>` : ''}</span></figcaption></figure>`).join('')}</div></div></section>`;
    },
    faq(s) {
      const it = lista(s.items).filter(f => f.pregunta); if (!it.length) return '';
      return `<section id="faq" class="sec"><div class="cont cont-n">${cabecera(s)}<div class="faq">${it.map(f => `
        <details class="faq-it rv"><summary>${esc(f.pregunta)}<span class="faq-mas" aria-hidden="true"></span></summary><div class="faq-r">${fmt(f.respuesta)}</div></details>`).join('')}</div></div></section>`;
    },
    // Sección personalizada (creada desde el panel): título, texto, tarjetas y un botón opcional.
    libre(s, C, k) {
      const b = url(s.boton_enlace, C), it = lista(s.items).filter(x => x.titulo || x.texto);
      const col = it.length % 3 === 0 || it.length > 4 ? 3 : (it.length === 4 ? 2 : Math.max(it.length, 1));
      return `<section id="${esc(k)}" class="sec${s.fondo_alterno ? ' sec-alt' : ''}"><div class="cont">${cabecera(s)}
        ${s.texto ? `<div class="libre-txt rv">${fmt(s.texto)}</div>` : ''}
        ${it.length ? `<div class="grid-fun libre-c${col}">${it.map((f, i) => `<article class="fun rv" style="--d:${(i % 3) * 60}ms">${f.icono ? `<div class="fun-ico">${esc(f.icono)}</div>` : ''}<h3>${esc(f.titulo)}</h3><p>${fmt(f.texto)}</p></article>`).join('')}</div>` : ''}
        ${s.boton_texto && b ? `<div class="libre-btn rv"><a class="btn btn-pri btn-lg" href="${esc(b)}"${ext(b)}>${esc(s.boton_texto)}</a></div>` : ''}
      </div></section>`;
    },
    cta(s, C) {
      const b1 = url(s.boton1_enlace, C), wa = waLink(C);
      return `<section id="contacto" class="cta"><div class="cont"><div class="cta-in rv">
        <h2>${fmt(s.titulo)}</h2>${s.subtitulo ? `<p>${fmt(s.subtitulo)}</p>` : ''}
        <div class="cta-btns">${s.boton1_texto && b1 ? `<a class="btn btn-bla btn-lg" href="${esc(b1)}"${ext(b1)}>${esc(s.boton1_texto)}</a>` : ''}
        ${s.mostrar_whatsapp && wa ? `<a class="btn btn-wa btn-lg" href="${esc(wa)}" target="_blank" rel="noopener">${ICO_WA}${esc(s.whatsapp_texto || 'WhatsApp')}</a>` : ''}</div>
      </div></div></section>`;
    },
  };

  // ---------- encabezado y pie ----------
  function menu(C) {
    return lista(C.orden).filter(k => C.secciones[k] && C.secciones[k].visible && C.secciones[k].menu && document.getElementById(idDe(k)))
      .map(k => ({ id: idDe(k), txt: C.secciones[k].menu }));
  }
  function dibujarCabecera(C) {
    const g = C.general;
    const an = document.getElementById('anuncio');
    const anUrl = url(g.anuncio_enlace, C);
    if (g.anuncio_activo && g.anuncio_texto) {
      an.innerHTML = anUrl ? `<a href="${esc(anUrl)}"${ext(anUrl)}>${esc(g.anuncio_texto)} <span>→</span></a>` : `<span>${esc(g.anuncio_texto)}</span>`;
      an.hidden = false;
    } else an.hidden = true;
    const m = menu(C).map(x => `<a href="#${esc(x.id)}">${esc(x.txt)}</a>`).join('');
    document.getElementById('nav-links').innerHTML = m;
    document.getElementById('panel-links').innerHTML = m;
    document.querySelectorAll('.marca-txt').forEach(e => { e.textContent = g.marca || 'Negocio360'; });
  }
  const REDES = {
    facebook: '<path d="M14 8h3V4h-3c-2.8 0-5 2.2-5 5v2H7v4h2v9h4v-9h3l1-4h-4V9c0-.6.4-1 1-1z"/>',
    instagram: '<path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM12 2c-2.7 0-3 0-4.1.1C4.6 2.2 2.2 4.6 2.1 7.9 2 9 2 9.3 2 12s0 3 .1 4.1c.1 3.3 2.5 5.7 5.8 5.8 1.1.1 1.4.1 4.1.1s3 0 4.1-.1c3.3-.1 5.7-2.5 5.8-5.8.1-1.1.1-1.4.1-4.1s0-3-.1-4.1c-.1-3.3-2.5-5.7-5.8-5.8C15 2 14.7 2 12 2zm0 1.8c2.7 0 3 0 4 .1 2.4.1 3.9 1.6 4 4 .1 1 .1 1.3.1 4s0 3-.1 4c-.1 2.4-1.6 3.9-4 4-1 .1-1.3.1-4 .1s-3 0-4-.1c-2.4-.1-3.9-1.6-4-4-.1-1-.1-1.3-.1-4s0-3 .1-4c.1-2.4 1.6-3.9 4-4 1-.1 1.3-.1 4-.1z"/>',
    tiktok: '<path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.7 5.7 0 1 0 4.9 5.7V9.1a7.3 7.3 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6z"/>',
    youtube: '<path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15V9l5.8 3-5.8 3z"/>',
    linkedin: '<path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.7h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6.1V21h-4v-5.4c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9V21H9z"/>',
    x: '<path d="M17.8 3h3.2l-7 8 8.2 10h-6.4l-5-6.5L5 21H1.8l7.5-8.6L1.5 3H8l4.5 6 5.3-6zm-1.1 16h1.8L7.4 4.9H5.5z"/>',
  };
  function dibujarPie(C) {
    const p = C.pie || {}, g = C.general, wa = waLink(C);
    const redes = lista(p.redes).map(r => ({ red: r.red, en: url(r.enlace, C) })).filter(r => r.en);
    if (wa) redes.push({ red: 'WhatsApp', en: wa });
    const icoRed = r => { const k = String(r).toLowerCase().replace(/\s|\(.*\)/g, ''); return k === 'whatsapp' ? ICO_WA : (REDES[k] ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${REDES[k]}</svg>` : esc(String(r).slice(0, 2))); };
    const contacto = [
      wa ? `<li><a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp: +${esc(String(g.whatsapp).replace(/\D/g, '').replace(/^(\d{3})(\d{4})(\d{4})$/, '$1 $2 $3'))}</a></li>` : '',
      g.correo ? `<li><a href="mailto:${esc(g.correo)}">${esc(g.correo)}</a></li>` : '',
      g.ubicacion ? `<li><span>${esc(g.ubicacion)}</span></li>` : '',
    ].join('');
    document.getElementById('pie').innerHTML = `<div class="cont">
      <div class="pie-arr">
        <div class="pie-marca"><a href="#inicio" class="logo"><img class="logo-cl" src="./negocio360-logo-light-bg.png" alt="${esc(g.marca)}"><img class="logo-os" src="./negocio360-logo-dark-bg.png" alt="${esc(g.marca)}"></a>
          ${p.descripcion ? `<p>${fmt(p.descripcion)}</p>` : ''}
          ${redes.length ? `<div class="pie-redes">${redes.map(r => `<a href="${esc(r.en)}" target="_blank" rel="noopener" aria-label="${esc(r.red)}" title="${esc(r.red)}">${icoRed(r.red)}</a>`).join('')}</div>` : ''}</div>
        ${lista(p.columnas).map(c => `<div class="pie-col"><h4>${esc(c.titulo)}</h4><ul>${lista(c.enlaces).map(e => { const u = url(e.enlace, C); return u ? `<li><a href="${esc(u)}"${ext(u)}>${esc(e.texto)}</a></li>` : ''; }).join('')}</ul></div>`).join('')}
        ${contacto ? `<div class="pie-col"><h4>Contacto</h4><ul>${contacto}</ul></div>` : ''}
      </div>
      <div class="pie-abajo"><span>${esc(String(p.copyright || '').replace('{año}', new Date().getFullYear()))}</span>
        <div>${lista(p.legal).map(e => { const u = url(e.enlace, C); return u ? `<a href="${esc(u)}"${ext(u)}>${esc(e.texto)}</a>` : ''; }).join('')}</div></div>
    </div>`;
    const fl = document.getElementById('wa-flota');
    if (g.boton_whatsapp_flotante && wa) { fl.href = wa; fl.hidden = false; } else fl.hidden = true;
  }

  // ---------- dibujar todo ----------
  let ultimo = '';
  function dibujar(datos) {
    const C = mezclar(DEF, datos || {});
    const firma = JSON.stringify(C);
    if (firma === ultimo) return;
    ultimo = firma;
    const g = C.general;
    if (g.seo_titulo) document.title = plano(g.seo_titulo);
    const md = document.querySelector('meta[name="description"]'); if (md && g.seo_descripcion) md.setAttribute('content', plano(g.seo_descripcion));
    const html = lista(C.orden).map(k => {
      const s = C.secciones[k];
      if (!s || !s.visible) return '';
      const fn = /^libre_[a-z0-9]+$/.test(k) ? SEC.libre : SEC[k];
      if (!fn || k === 'libre') return '';
      try { return fn(s, C, k); } catch (e) { console.error('Sección', k, e); return ''; }
    }).join('');
    document.getElementById('contenido').innerHTML = html;
    dibujarCabecera(C);
    dibujarPie(C);
    animar();
    document.documentElement.classList.add('listo');
  }

  function animar() {
    const els = document.querySelectorAll('.rv');
    if (PREVIA || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) { els.forEach(e => e.classList.add('vis')); return; }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('vis'); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    els.forEach(e => io.observe(e));
  }

  // ---------- cargar contenido ----------
  function leerCache() { try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (_) { return null; } }
  function guardarCache(c) { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch (_) {} }

  async function traerPublicado() {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => ctrl && ctrl.abort(), 6000);
    try {
      const r = await fetch(URL_BASE + '/rest/v1/sitio_publico?id=eq.index&select=contenido,version', {
        headers: { apikey: CLAVE, Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined, cache: 'no-store',
      });
      if (!r.ok) return null;
      const f = await r.json();
      return Array.isArray(f) && f[0] ? f[0] : { contenido: null, version: 0 };
    } catch (_) { return null; } finally { clearTimeout(t); }
  }

  async function iniciar() {
    if (PREVIA) {
      document.documentElement.classList.add('previa');
      let b = null; try { b = JSON.parse(localStorage.getItem('n360_sitio_borrador') || 'null'); } catch (_) {}
      dibujar(b);
      window.addEventListener('message', ev => {
        if (ev.origin !== location.origin) return;
        const d = ev.data;
        if (d && d.tipo === 'n360-sitio' && d.contenido && typeof d.contenido === 'object') dibujar(d.contenido);
        if (d && d.tipo === 'n360-sitio-ir' && typeof d.id === 'string') { const el = document.getElementById(d.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      });
      try { window.parent && window.parent !== window && window.parent.postMessage({ tipo: 'n360-sitio-lista' }, location.origin); } catch (_) {}
      return;
    }
    const cache = leerCache();
    if (cache && cache.contenido) dibujar(cache.contenido);
    const espera = cache ? null : setTimeout(() => dibujar(null), 1500);
    const pub = await traerPublicado();
    if (espera) clearTimeout(espera);
    if (pub && pub.contenido) { guardarCache(pub); dibujar(pub.contenido); }
    else if (pub && !pub.contenido) { try { localStorage.removeItem(CACHE); } catch (_) {} dibujar(null); }
    else if (!cache) dibujar(null);
  }

  // ---------- interacción ----------
  window.N360Sitio = {
    tema() {
      const h = document.documentElement, osc = h.getAttribute('data-theme') === 'dark';
      h.setAttribute('data-theme', osc ? 'light' : 'dark');
      try { localStorage.setItem('theme', osc ? 'light' : 'dark'); } catch (_) {}
    },
    menu(abrir) {
      const p = document.getElementById('panel'), b = document.getElementById('btn-menu');
      const ab = abrir === undefined ? !p.classList.contains('abierto') : abrir;
      p.classList.toggle('abierto', ab); b.classList.toggle('abierto', ab); b.setAttribute('aria-expanded', ab ? 'true' : 'false');
      document.body.classList.toggle('sin-scroll', ab);
    },
  };
  document.addEventListener('click', e => { if (e.target.closest('#panel a')) window.N360Sitio.menu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') window.N360Sitio.menu(false); });
  window.addEventListener('scroll', () => { document.getElementById('cab').classList.toggle('scroll', window.scrollY > 8); }, { passive: true });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
