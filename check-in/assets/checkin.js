/* Check-in pós-compra dos 20 funis.
 *
 * Uma pergunta por tela, salva enquanto a pessoa responde: texto ~1 s depois
 * de parar de digitar, opção no clique. O nome cria a linha no banco
 * (POST /api/checkin/inicio, que devolve id + token) e cada resposta depois
 * dele vai para a mesma linha (POST /api/checkin/resposta). Quem desiste no
 * meio fica no dash com o que já respondeu.
 *
 * O estado fica no localStorage: recarregar a página continua de onde parou.
 * As perguntas vêm do perguntas.json, o mesmo arquivo que a API e o dash leem.
 */
(function () {
  'use strict';

  var CHAVE = 'checkin20';
  var API = '/api/checkin';
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign'];

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    formulario: $('formulario'), final: $('final'), carregando: $('carregando'),
    cartao: $('cartao'), pergunta: $('pergunta'), erro: $('erro'), proxima: $('proxima'),
    voltar: $('voltar'), salvo: $('salvo'), passoTexto: $('passo-texto'), passoPct: $('passo-pct'),
    fill: $('progresso-fill'), finalGrupo: $('final-grupo'), botaoGrupo: $('botao-grupo')
  };

  var cfg = null;
  var perguntas = [];
  var est = carrega();

  /* ---------- estado no navegador ---------- */

  function novo() {
    return { passo: 0, nome: '', respostas: {}, id: null, token: null, concluido: false, concluidoEnviado: false, origem: null };
  }
  function carrega() {
    try {
      var s = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (s && typeof s === 'object' && s.respostas) return s;
    } catch (e) {}
    return novo();
  }
  function salva() {
    try { localStorage.setItem(CHAVE, JSON.stringify(est)); } catch (e) {}
  }

  /* LP e UTMs: gravados na primeira visita. Sem UTM no link, vale a da LP
     (guardada por ela no mesmo domínio por 30 dias). */
  function origem() {
    var q = new URLSearchParams(location.search);
    var lp = (q.get('lp') || '').toLowerCase();
    var utm = {}, tem = false;
    UTM.forEach(function (k) { var v = q.get(k); if (v) { utm[k] = v; tem = true; } });
    if (!tem) {
      try {
        var g = JSON.parse(localStorage.getItem('lp20_utm') || 'null');
        if (g && g.v && Date.now() - g.t < 30 * 864e5) utm = g.v;
      } catch (e) {}
    }
    return { lp: lp === 'v1' || lp === 'v2' ? lp : null, utm: utm };
  }
  if (!est.origem) { est.origem = origem(); salva(); }

  /* ---------- envio ao servidor ---------- */

  function post(rota, dados) {
    return fetch(API + rota, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
      /* keepalive: o envio termina mesmo se a aba fechar logo depois. */
      keepalive: true
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  var inicioEmCurso = null;
  function inicio() {
    if (inicioEmCurso) return inicioEmCurso;
    var dados = { nome: est.nome.trim(), lp: est.origem.lp };
    UTM.forEach(function (k) { if (est.origem.utm[k]) dados[k] = est.origem.utm[k]; });
    if (est.id) { dados.id = est.id; dados.token = est.token; }
    inicioEmCurso = post('/inicio', dados).then(function (j) {
      est.id = j.id; est.token = j.token; salva();
    }).finally(function () { inicioEmCurso = null; });
    return inicioEmCurso;
  }

  /* Pendências por campo ('__nome' é o nome): cada uma com seu relógio. O
     valor mais recente é o que vai; se mudou durante o envio, vai de novo. */
  var pendentes = {};
  var relogios = {};
  var falhas = 0;

  function agenda(campo, valor, atraso) {
    pendentes[campo] = valor;
    clearTimeout(relogios[campo]);
    status('salvando');
    relogios[campo] = setTimeout(function () { envia(campo); }, atraso);
  }

  function envia(campo) {
    if (!(campo in pendentes)) return Promise.resolve();
    clearTimeout(relogios[campo]);
    var valor = pendentes[campo];
    var p;
    if (campo === '__nome') {
      if (valor.trim().length < 2) { delete pendentes[campo]; status(); return Promise.resolve(); }
      p = inicio();
    } else {
      p = (est.id ? Promise.resolve() : inicio()).then(function () {
        return post('/resposta', { id: est.id, token: est.token, campo: campo, valor: valor });
      });
    }
    return p.then(function () {
      falhas = 0;
      if (pendentes[campo] === valor) delete pendentes[campo];
      else return envia(campo);
      status();
    }).catch(function (e) {
      /* A linha não existe mais (ou o token não bate): começa outra e manda
         tudo de novo, para não perder nada. */
      if (e.status === 404) { est.id = null; est.token = null; salva(); reenviaTudo(); return; }
      /* 400 é resposta recusada (não adianta repetir); o resto, tenta de novo. */
      if (e.status === 400) { delete pendentes[campo]; status(); return; }
      falhas++;
      status('erro');
      relogios[campo] = setTimeout(function () { envia(campo); }, Math.min(30000, 2000 * falhas));
    });
  }

  function enviaTudo() {
    return Promise.all(Object.keys(pendentes).map(envia));
  }

  function reenviaTudo() {
    if (est.nome.trim().length >= 2) pendentes.__nome = est.nome;
    Object.keys(est.respostas).forEach(function (k) { pendentes[k] = est.respostas[k]; });
    Object.keys(pendentes).forEach(function (k) { agenda(k, pendentes[k], 0); });
  }

  /* Fechou a aba ou trocou de app no celular: manda o que estiver pendente. */
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') enviaTudo(); });
  window.addEventListener('pagehide', enviaTudo);

  var statusRelogio;
  function status(tipo) {
    clearTimeout(statusRelogio);
    var pendente = Object.keys(pendentes).length > 0;
    if (tipo === 'erro') el.salvo.textContent = 'Sem conexão. Tentando salvar de novo…';
    else if (tipo === 'salvando' || pendente) el.salvo.textContent = 'Salvando…';
    else {
      el.salvo.textContent = '✓ Respostas salvas';
      statusRelogio = setTimeout(function () { el.salvo.textContent = ''; }, 2500);
    }
  }

  /* ---------- telas ---------- */

  function totalPassos() { return perguntas.length + 1; }

  function render(animar) {
    if (est.concluido) return mostraFinal();
    el.carregando.hidden = true;
    el.final.hidden = true;
    el.formulario.hidden = false;
    el.erro.textContent = '';

    var passo = Math.min(est.passo, perguntas.length);
    var total = totalPassos();
    el.passoTexto.textContent = 'Pergunta ' + (passo + 1) + ' de ' + total;
    el.passoPct.textContent = Math.round(passo / total * 100) + '%';
    el.fill.style.width = (passo / total * 100) + '%';
    el.voltar.hidden = passo === 0;
    el.formulario.classList.toggle('compacto', passo > 0);
    el.proxima.textContent = passo === perguntas.length ? 'Concluir check-in' : 'Próxima';

    var box = el.pergunta;
    box.innerHTML = '';
    var foco = null;

    if (passo === 0) {
      box.appendChild(label('Qual o seu nome?', 'campo-0'));
      foco = campoTexto('campo-0', { placeholder: 'Seu nome completo', autocomplete: 'name' }, est.nome, function (v) {
        est.nome = v; salva();
        if (v.trim().length >= 2) agenda('__nome', v, 900);
      });
      box.appendChild(foco);
    } else {
      var p = perguntas[passo - 1];
      var id = 'campo-' + passo;
      box.appendChild(label(p.label, p.tipo === 'texto' ? id : null));
      if (p.hint) { var h = document.createElement('p'); h.className = 'hint'; h.textContent = p.hint; box.appendChild(h); }

      if (p.tipo === 'texto') {
        var attrs = { placeholder: p.placeholder || '' };
        if (p.formato === 'telefone') { attrs.type = 'tel'; attrs.inputmode = 'tel'; attrs.autocomplete = 'tel'; }
        if (p.formato === 'email') { attrs.type = 'email'; attrs.inputmode = 'email'; attrs.autocomplete = 'email'; attrs.autocapitalize = 'off'; }
        if (p.formato === 'instagram') { attrs.autocapitalize = 'off'; attrs.autocorrect = 'off'; }
        foco = campoTexto(id, attrs, est.respostas[p.id] || '', function (v) {
          est.respostas[p.id] = v; salva();
          agenda(p.id, v.trim(), 900);
        });
        box.appendChild(foco);
      } else {
        box.appendChild(opcoes(p));
      }
    }

    if (animar) { box.classList.remove('entra'); void box.offsetWidth; box.classList.add('entra'); }
    /* No celular, focar abre o teclado: só nas perguntas de digitar. */
    if (foco) setTimeout(function () { try { foco.focus({ preventScroll: true }); } catch (e) {} }, animar ? 250 : 0);
  }

  function label(texto, para) {
    var l = document.createElement(para ? 'label' : 'p');
    l.className = 'label';
    l.textContent = texto;
    if (para) l.htmlFor = para;
    return l;
  }

  function campoTexto(id, attrs, valor, aoMudar) {
    var i = document.createElement('input');
    i.id = id; i.className = 'campo'; i.type = attrs.type || 'text'; i.value = valor; i.maxLength = 300;
    Object.keys(attrs).forEach(function (k) { if (k !== 'type' && attrs[k]) i.setAttribute(k, attrs[k]); });
    i.addEventListener('input', function () { el.erro.textContent = ''; aoMudar(i.value); });
    return i;
  }

  var travaAvanco = false;
  function opcoes(p) {
    var multi = p.tipo === 'varias';
    var wrap = document.createElement('div');
    wrap.className = 'opcoes' + (multi ? ' varias' : '');
    wrap.setAttribute('role', 'group');
    var atual = est.respostas[p.id];

    p.opcoes.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'opcao';
      var marcado = multi ? (Array.isArray(atual) && atual.indexOf(o) >= 0) : atual === o;
      b.setAttribute('aria-pressed', marcado ? 'true' : 'false');
      var m = document.createElement('span'); m.className = 'marca';
      var t = document.createElement('span'); t.textContent = o;
      b.appendChild(m); b.appendChild(t);

      b.addEventListener('click', function () {
        el.erro.textContent = '';
        if (multi) {
          var lista = Array.isArray(est.respostas[p.id]) ? est.respostas[p.id].slice() : [];
          var i = lista.indexOf(o);
          if (i >= 0) lista.splice(i, 1); else lista.push(o);
          /* Na ordem da pergunta, como a API grava. */
          lista = p.opcoes.filter(function (x) { return lista.indexOf(x) >= 0; });
          est.respostas[p.id] = lista; salva();
          b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
          agenda(p.id, lista, 500);
        } else {
          est.respostas[p.id] = o; salva();
          Array.prototype.forEach.call(wrap.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          agenda(p.id, o, 0);
          /* Uma opção só: escolheu, segue (o Voltar corrige). */
          if (!travaAvanco) { travaAvanco = true; setTimeout(function () { travaAvanco = false; avanca(); }, 280); }
        }
      });
      wrap.appendChild(b);
    });
    return wrap;
  }

  function valida() {
    var passo = est.passo;
    if (passo === 0) return est.nome.trim().length >= 2 ? '' : 'Informe seu nome completo.';
    var p = perguntas[passo - 1];
    var v = est.respostas[p.id];
    if (p.tipo === 'varias') return Array.isArray(v) && v.length ? '' : 'Marque pelo menos uma opção.';
    if (p.tipo === 'opcao') return v ? '' : 'Escolha uma opção para continuar.';
    v = (v || '').trim();
    if (!v) return 'Preencha esta pergunta para continuar.';
    if (p.formato === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Confira o e-mail: parece incompleto.';
    if (p.formato === 'telefone' && v.replace(/\D/g, '').length < 10) return 'Confira o número: inclua o DDD.';
    return '';
  }

  function avanca() {
    var erro = valida();
    if (erro) { el.erro.textContent = erro; return; }
    /* Manda já a resposta desta tela, sem esperar o relógio. */
    var campo = est.passo === 0 ? '__nome' : perguntas[est.passo - 1].id;
    envia(campo);
    if (est.passo >= perguntas.length) return conclui();
    est.passo++; salva();
    render(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function conclui() {
    est.concluido = true; salva();
    mostraFinal();
    enviaConclusao();
  }

  /* Depois de tudo o que estava pendente. Sem conexão, tenta de novo (e de
     novo na próxima visita, se a pessoa fechar antes). */
  function enviaConclusao(tentativa) {
    tentativa = tentativa || 0;
    enviaTudo().then(function () {
      return (est.id ? Promise.resolve() : inicio());
    }).then(function () {
      return post('/concluir', { id: est.id, token: est.token });
    }).then(function () {
      est.concluidoEnviado = true; salva();
    }).catch(function (e) {
      if (e && e.status === 404) { est.id = null; est.token = null; salva(); reenviaTudo(); }
      setTimeout(function () { enviaConclusao(tentativa + 1); }, Math.min(30000, 2000 * (tentativa + 1)));
    });
  }

  function mostraFinal() {
    el.carregando.hidden = true;
    el.formulario.hidden = true;
    el.final.hidden = false;
    var grupo = cfg && cfg.final && cfg.final.grupo_whatsapp;
    if (grupo) { el.botaoGrupo.href = grupo; el.finalGrupo.hidden = false; }
    window.scrollTo(0, 0);
  }

  el.cartao.addEventListener('submit', function (e) { e.preventDefault(); avanca(); });
  el.voltar.addEventListener('click', function () {
    if (est.passo === 0) return;
    est.passo--; salva();
    render(true);
  });

  /* ---------- início ---------- */

  fetch('perguntas.json', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (j) {
    cfg = j;
    perguntas = j.perguntas || [];
    if (est.passo > perguntas.length) est.passo = perguntas.length;
    render(false);
    /* Visita anterior que não chegou a confirmar algo no servidor. */
    if (est.concluido && !est.concluidoEnviado) enviaConclusao();
    else if (!est.id && est.nome.trim().length >= 2) reenviaTudo();
  }).catch(function () {
    el.carregando.innerHTML = '<p class="sub2">Não foi possível carregar o check-in. Confira sua conexão e recarregue a página.</p>';
  });
})();
