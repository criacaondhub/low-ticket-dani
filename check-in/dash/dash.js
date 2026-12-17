/* Dash do check-in. Login pela API (cookie httpOnly em /api); colunas e
 * filtros por resposta vêm do perguntas.json, o mesmo da página. A lista se
 * atualiza sozinha a cada 20 s: respostas aparecem enquanto a pessoa ainda
 * está no meio do check-in.
 */
(function () {
  'use strict';

  var API = '/api';
  var ATUALIZA_MS = 20000;
  /* Sem resposta nova há mais que isso, quem não concluiu "parou no meio". */
  var AGORA_MS = 10 * 60 * 1000;
  var UTM = [['utm_source', 'UTM Source'], ['utm_medium', 'UTM Medium'], ['utm_campaign', 'UTM Campaign']];

  var $ = function (id) { return document.getElementById(id); };
  var perguntas = [];
  var porId = {};
  var itens = [];
  var vistos = null;
  var relogio = null;

  var DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  var DATA_LONGA = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
  var HORA = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'America/Sao_Paulo' });

  function api(caminho, opcoes) {
    return fetch(API + caminho, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, opcoes || {})).then(function (r) {
      if (r.status === 401) { mostraLogin(); throw new Error('401'); }
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  /* ---------- login ---------- */

  function mostraLogin() {
    clearInterval(relogio);
    $('painel').hidden = true;
    $('login').hidden = false;
    setTimeout(function () { $('usuario').focus(); }, 0);
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var erro = $('login-erro');
    erro.textContent = '';
    fetch(API + '/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ usuario: $('usuario').value.trim(), senha: $('senha').value })
    }).then(function (r) {
      if (r.ok) { $('senha').value = ''; return abrePainel(); }
      erro.textContent = r.status === 429 ? 'Muitas tentativas. Espere alguns minutos.' : 'Usuário ou senha incorretos.';
    }).catch(function () { erro.textContent = 'Sem conexão com o servidor.'; });
  });

  $('sair').addEventListener('click', function () {
    fetch(API + '/logout', { method: 'POST', credentials: 'same-origin' }).finally(mostraLogin);
  });

  /* ---------- filtros ---------- */

  function montaFiltros(utms) {
    var box = $('filtros-respostas');
    box.innerHTML = '';
    perguntas.forEach(function (p) {
      if (p.tipo === 'texto') return;
      box.appendChild(select('r.' + p.id, p.curta || p.label, p.opcoes));
    });
    UTM.forEach(function (u) {
      if ((utms[u[0]] || []).length) box.appendChild(select(u[0], u[1], utms[u[0]]));
    });
  }

  function select(nome, rotulo, opcoes) {
    var l = document.createElement('label');
    l.textContent = rotulo;
    var s = document.createElement('select');
    s.className = 'campo campo-sm'; s.dataset.filtro = nome;
    var o = document.createElement('option'); o.value = ''; o.textContent = 'Todas'; s.appendChild(o);
    opcoes.forEach(function (v) { var x = document.createElement('option'); x.value = v; x.textContent = v; s.appendChild(x); });
    s.addEventListener('change', recarrega);
    l.appendChild(s);
    return l;
  }

  function query() {
    var q = new URLSearchParams();
    if ($('f-de').value) q.set('de', $('f-de').value);
    if ($('f-ate').value) q.set('ate', $('f-ate').value);
    if ($('f-lp').value) q.set('lp', $('f-lp').value);
    if ($('f-etapa').value) q.set('etapa', $('f-etapa').value);
    if ($('f-q').value.trim()) q.set('q', $('f-q').value.trim());
    document.querySelectorAll('[data-filtro]').forEach(function (s) { if (s.value) q.set(s.dataset.filtro, s.value); });
    return q.toString();
  }

  var buscaRelogio;
  $('f-q').addEventListener('input', function () { clearTimeout(buscaRelogio); buscaRelogio = setTimeout(recarrega, 350); });
  ['f-de', 'f-ate', 'f-lp', 'f-etapa'].forEach(function (id) {
    $(id).addEventListener('change', function () { if (id === 'f-de' || id === 'f-ate') marcaAtalho(null); recarrega(); });
  });

  function iso(d) {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    return p;
  }
  function marcaAtalho(b) {
    document.querySelectorAll('.atalhos button').forEach(function (x) { x.classList.toggle('ativo', x === b); });
  }
  document.querySelectorAll('.atalhos button').forEach(function (b) {
    b.addEventListener('click', function () {
      var dias = b.dataset.dias;
      if (dias === '') { $('f-de').value = ''; $('f-ate').value = ''; }
      else {
        var hoje = new Date();
        $('f-ate').value = iso(hoje);
        $('f-de').value = iso(new Date(hoje.getTime() - Number(dias) * 864e5));
      }
      marcaAtalho(b);
      recarrega();
    });
  });

  $('limpar').addEventListener('click', function () {
    ['f-de', 'f-ate', 'f-lp', 'f-etapa', 'f-q'].forEach(function (id) { $(id).value = ''; });
    document.querySelectorAll('[data-filtro]').forEach(function (s) { s.value = ''; });
    marcaAtalho(null);
    recarrega();
  });

  /* ---------- lista ---------- */

  function recarrega() {
    vistos = null;
    return carrega();
  }

  function carrega() {
    var q = query();
    $('limpar').hidden = !q;
    $('csv').href = API + '/checkin/respostas.csv' + (q ? '?' + q : '');
    return api('/checkin/respostas' + (q ? '?' + q : '')).then(function (j) {
      itens = j.itens;
      numeros(j.numeros);
      tabela(j.total);
      $('atualizado').textContent = 'Atualizado às ' + HORA.format(new Date()) + ' · atualiza sozinho a cada 20 s';
    }).catch(function (e) {
      if (e.message !== '401') $('atualizado').textContent = 'Falha ao atualizar: ' + e.message;
    });
  }

  function numeros(n) {
    var parados = n.iniciados - n.completos;
    $('n-iniciados').textContent = n.iniciados;
    $('n-completos').textContent = n.completos;
    $('n-parados').textContent = parados;
    $('n-taxa').textContent = n.iniciados ? Math.round(n.completos / n.iniciados * 100) + '%' : '–';
  }

  function etapa(r) {
    if (r.etapa === 'completo') return ['completo', 'Concluído'];
    if (Date.now() - new Date(r.atualizado_em).getTime() < AGORA_MS) return ['agora', 'Respondendo agora'];
    return ['parou', 'Parou no meio'];
  }

  function texto(v) {
    if (Array.isArray(v)) return v.join(', ');
    return v == null ? '' : String(v);
  }

  /* Resposta como aparece no dash: "Outro: o que a pessoa escreveu" e a
     meta em reais. */
  function valor(p, respostas) {
    var v = respostas[p.id];
    var escrito = respostas[p.id + '_outro'];
    if (p.outro && v === p.outro && escrito) return v + ': ' + escrito;
    if (p.formato === 'numero' && v && /^\d+$/.test(v)) return 'R$ ' + Number(v).toLocaleString('pt-BR');
    return v;
  }

  /* Links úteis no dash: WhatsApp abre a conversa, Instagram o perfil. */
  function celula(p, v) {
    var td = document.createElement('td');
    var t = texto(v);
    if (!t) { td.className = 'vazio-cel'; td.textContent = '—'; return td; }
    td.title = t;
    var href = link(p, t);
    if (href) {
      var a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t;
      a.addEventListener('click', function (e) { e.stopPropagation(); });
      td.appendChild(a);
    } else td.textContent = t;
    return td;
  }

  function link(p, t) {
    if (!p) return null;
    if (p.formato === 'telefone') {
      var d = t.replace(/\D/g, '');
      if (d.length >= 10) return 'https://wa.me/' + (d.length <= 11 ? '55' + d : d);
    }
    if (p.formato === 'instagram') {
      var u = t.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
      if (/^[A-Za-z0-9._]{1,30}$/.test(u)) return 'https://instagram.com/' + u;
    }
    if (p.formato === 'email' && /@/.test(t)) return 'mailto:' + t;
    return null;
  }

  function tabela(total) {
    var head = $('thead');
    if (!head.children.length) {
      var tr = document.createElement('tr');
      ['Início', 'Nome', 'Etapa', 'LP'].concat(perguntas.map(function (p) { return p.curta || p.label; }), UTM.map(function (u) { return u[1]; }))
        .forEach(function (h) { var th = document.createElement('th'); th.textContent = h; tr.appendChild(th); });
      head.appendChild(tr);
    }

    var body = $('tbody');
    body.innerHTML = '';
    var novos = vistos ? itens.filter(function (r) { return !vistos[r.id + '|' + r.atualizado_em]; }) : [];
    var marca = {};
    novos.forEach(function (r) { marca[r.id] = true; });
    vistos = {};

    itens.forEach(function (r) {
      vistos[r.id + '|' + r.atualizado_em] = true;
      var tr = document.createElement('tr');
      if (marca[r.id]) tr.className = 'novo';
      tr.tabIndex = 0;
      add(tr, DATA.format(new Date(r.criado_em)));
      var nome = add(tr, r.nome); nome.className = 'nome';
      var e = etapa(r);
      var td = document.createElement('td');
      var s = document.createElement('span'); s.className = 'etapa ' + e[0]; s.textContent = e[1];
      td.appendChild(s); tr.appendChild(td);
      var lp = add(tr, r.lp ? r.lp.toUpperCase() : '—'); lp.className = r.lp ? 'lp' : 'vazio-cel';
      perguntas.forEach(function (p) { tr.appendChild(celula(p, valor(p, r.respostas))); });
      UTM.forEach(function (u) { tr.appendChild(celula(null, r[u[0]])); });
      tr.addEventListener('click', function () { detalhe(r); });
      tr.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') detalhe(r); });
      body.appendChild(tr);
    });

    $('contagem').textContent = total === 1 ? '1 check-in' : total + ' check-ins' + (total > itens.length ? ' (mostrando os ' + itens.length + ' mais recentes; o CSV traz todos)' : '');
    $('vazio').hidden = itens.length > 0;
    $('vazio').textContent = $('limpar').hidden ? 'Nenhum check-in ainda. Eles aparecem aqui assim que a primeira resposta chega.' : 'Nenhum check-in com esses filtros.';
  }

  function add(tr, t) {
    var td = document.createElement('td'); td.textContent = t; td.title = t; tr.appendChild(td); return td;
  }

  /* ---------- detalhe ---------- */

  var aberto = null;
  function detalhe(r) {
    aberto = r.id;
    var c = $('detalhe-conteudo');
    c.innerHTML = '';
    var e = etapa(r);
    var s = document.createElement('span'); s.className = 'etapa ' + e[0]; s.textContent = e[1];
    c.appendChild(s);
    var h = document.createElement('h2'); h.id = 'detalhe-nome'; h.textContent = r.nome; c.appendChild(h);

    var meta = document.createElement('p'); meta.className = 'meta';
    var linhas = ['Início: ' + DATA_LONGA.format(new Date(r.criado_em))];
    if (r.concluido_em) linhas.push('Concluído: ' + DATA_LONGA.format(new Date(r.concluido_em)));
    else linhas.push('Última resposta: ' + DATA_LONGA.format(new Date(r.atualizado_em)));
    linhas.push('LP: ' + (r.lp ? r.lp.toUpperCase() : 'não informada'));
    var utm = UTM.map(function (u) { return r[u[0]]; }).filter(Boolean);
    if (utm.length) linhas.push('UTM: ' + utm.join(' · '));
    linhas.forEach(function (l, i) { if (i) meta.appendChild(document.createElement('br')); meta.appendChild(document.createTextNode(l)); });
    c.appendChild(meta);

    var dl = document.createElement('dl');
    perguntas.forEach(function (p) {
      var box = document.createElement('div'); box.className = 'qa';
      var dt = document.createElement('dt'); dt.textContent = p.label;
      var dd = document.createElement('dd');
      var v = valor(p, r.respostas);
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) { dd.className = 'sem'; dd.textContent = 'Sem resposta'; }
      else if (Array.isArray(v)) {
        var ul = document.createElement('ul');
        v.forEach(function (x) { var li = document.createElement('li'); li.textContent = x; ul.appendChild(li); });
        dd.appendChild(ul);
      } else {
        var href = link(p, String(v));
        if (href) { var a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = v; a.style.color = 'var(--lima)'; dd.appendChild(a); }
        else dd.textContent = v;
      }
      box.appendChild(dt); box.appendChild(dd); dl.appendChild(box);
    });
    /* Respostas de perguntas que saíram do perguntas.json continuam no banco. */
    Object.keys(r.respostas).forEach(function (k) {
      if (porId[k] || (/_outro$/.test(k) && porId[k.replace(/_outro$/, '')])) return;
      var box = document.createElement('div'); box.className = 'qa';
      var dt = document.createElement('dt'); dt.textContent = k + ' (pergunta antiga)';
      var dd = document.createElement('dd'); dd.textContent = texto(r.respostas[k]);
      box.appendChild(dt); box.appendChild(dd); dl.appendChild(box);
    });
    c.appendChild(dl);
    $('detalhe').hidden = false;
    document.querySelector('.fecha').focus();
  }

  function fechaDetalhe() { aberto = null; $('detalhe').hidden = true; }
  document.querySelectorAll('[data-fecha]').forEach(function (x) { x.addEventListener('click', fechaDetalhe); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('detalhe').hidden) fechaDetalhe(); });

  /* ---------- início ---------- */

  function abrePainel() {
    $('login').hidden = true;
    $('painel').hidden = false;
    return Promise.all([
      fetch('../perguntas.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }),
      api('/checkin/filtros')
    ]).then(function (res) {
      perguntas = res[0].perguntas || [];
      porId = {};
      perguntas.forEach(function (p) { porId[p.id] = p; });
      $('thead').innerHTML = '';
      montaFiltros(res[1]);
      return carrega();
    }).then(function () {
      clearInterval(relogio);
      relogio = setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        carrega().then(function () {
          /* Detalhe aberto acompanha as respostas novas da mesma pessoa. */
          if (aberto) { var r = itens.filter(function (x) { return x.id === aberto; })[0]; if (r) detalhe(r); }
        });
      }, ATUALIZA_MS);
    }).catch(function (e) { if (e.message !== '401') $('atualizado').textContent = 'Falha ao carregar: ' + e.message; });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !$('painel').hidden) carrega();
  });

  fetch(API + '/session', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) { if (r.ok) abrePainel(); else mostraLogin(); })
    .catch(mostraLogin);
})();
