/**
 * Frontend Interativo — Preditor do Brasileirão 2026.
 * Simulador de classificação e jogos com Distribuição de Poisson e Monte Carlo.
 */

let estadoCalendario = {};
let rodadaAtual = 38;
let totalJogosRealizados = 370;
let totalJogosFuturos = 10;
let placaresManuais = {};
let placaresSimulados = {};
let impactoPartidas = {};
let timerDebounceSimulacao = null;

const CORES_CLUBES = {
  FLA: "#c52613",
  PAL: "#006437",
  CRU: "#003a94",
  FLU: "#8a1538",
  CAP: "#c4161c",
  BAH: "#005ca9",
  CAM: "#111827",
  RBB: "#d30d2b",
  SAN: "#1e293b",
  SAO: "#cc0000",
  BOT: "#111827",
  CFC: "#005426",
  VAS: "#111827",
  MIR: "#eab308",
  VIT: "#dc2626",
  INT: "#e11d48",
  COR: "#111827",
  GRE: "#0284c7",
  REM: "#1e3a8a",
  CHA: "#15803d",
};

function renderizarEscudoHTML(sigla, nomeClube) {
  const corFundo = CORES_CLUBES[sigla] || "#334155";
  const caminhoImg = `/static/img/escudos/${sigla}.png`;
  return `
    <img
      src="${caminhoImg}"
      alt="${nomeClube}"
      class="club-shield"
      onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';"
    />
    <span class="club-fallback" style="display:none; background:${corFundo}; color:#fff; border-color:${corFundo};">
      ${sigla}
    </span>
  `;
}

function classeZonaPosicao(posicao) {
  if (posicao <= 5) return "zone-liberta";
  if (posicao <= 7) return "zone-preliberta";
  if (posicao <= 13) return "zone-sula";
  if (posicao >= 17) return "zone-z4";
  return "zone-neutra";
}

function formatarSaldoGols(sg) {
  const num = Number(sg);
  if (num > 0) return `+${num}`;
  return String(num);
}

function renderizarMetricaMC(rotulo, valor, tom) {
  const pct = Math.max(0, Math.min(100, Number(valor)));
  return `
    <span class="mc-item mc-tone-${tom}">
      <span class="mc-head">
        <span class="mc-label">${rotulo}</span>
        <strong class="mc-val">${pct.toFixed(1)}%</strong>
      </span>
      <span class="mc-bar" aria-hidden="true">
        <span class="mc-bar-fill" style="width:${pct.toFixed(1)}%"></span>
      </span>
    </span>
  `;
}

function renderizarTabela(linhasTabela, modo = "manual") {
  const tbody = document.getElementById("tbody-classificacao");
  tbody.innerHTML = "";

  linhasTabela.forEach((item) => {
    const tr = document.createElement("tr");
    tr.className = classeZonaPosicao(item.posicao);

    const disputaSulaEZ4 =
      (item.posicao >= 14 && item.posicao <= 16 && (item.prob_sulamericana > 0 || item.prob_rebaixamento > 0)) ||
      (item.prob_sulamericana >= 1.0 && item.prob_rebaixamento >= 1.0);

    let conteudoProjecaoHTML = "";
    if (disputaSulaEZ4) {
      conteudoProjecaoHTML = `
        <div class="mc-inline-dual">
          ${renderizarMetricaMC("Sula", item.prob_sulamericana, "sky")}
          ${renderizarMetricaMC("Z4", item.prob_rebaixamento, "rose")}
        </div>
      `;
    } else {
      const tom = item.cor_coluna_inteligente || "slate";
      conteudoProjecaoHTML = `
        <div class="mc-inline-single">
          ${renderizarMetricaMC(item.rotulo_coluna_inteligente, item.valor_coluna_inteligente, tom)}
        </div>
      `;
    }

    const popoverMC = `
      <div class="mc-tooltip">
        <div class="mc-tooltip-title">${item.clube} — 50.000x Monte Carlo</div>
        <div class="mc-tooltip-row"><span>Título (1º)</span><strong>${item.prob_titulo.toFixed(2)}%</strong></div>
        <div class="mc-tooltip-row"><span>Libertadores (G7)</span><strong>${item.prob_libertadores.toFixed(2)}%</strong></div>
        <div class="mc-tooltip-row"><span>Sul-Americana (8º–13º)</span><strong>${item.prob_sulamericana.toFixed(2)}%</strong></div>
        <div class="mc-tooltip-row"><span>Risco Z4 (17º–20º)</span><strong>${item.prob_rebaixamento.toFixed(2)}%</strong></div>
      </div>
    `;

    let deltaPosHTML = "";
    if (item.delta_posicao !== undefined && item.delta_posicao !== null && Number(item.delta_posicao) !== 0) {
      const delta = Number(item.delta_posicao);
      const clsDelta = delta > 0 ? "up" : "down";
      const seta = delta > 0 ? `▲${delta}` : `▼${Math.abs(delta)}`;
      deltaPosHTML = `<span class="pos-delta ${clsDelta}" title="Variação vs. classificação atual">${seta}</span>`;
    }

    const cv = item.cartoes_vermelhos ?? 0;
    const ca = item.cartoes_amarelos ?? 0;

    tr.innerHTML = `
      <td class="cell-pos">
        <span class="pos-stack">
          <span class="pos-num">${item.posicao}º</span>
          ${deltaPosHTML}
        </span>
      </td>
      <td class="cell-club">
        <div class="club-wrap">
          ${renderizarEscudoHTML(item.sigla, item.clube)}
          <span class="club-name-full">${item.clube}</span>
          <span class="club-name-short">${item.sigla}</span>
        </div>
      </td>
      <td class="cell-pts">${item.pontos}</td>
      <td>${item.jogos}</td>
      <td>${item.vitorias}</td>
      <td class="col-mobile-opt">${item.empates}</td>
      <td class="col-mobile-opt">${item.derrotas}</td>
      <td class="col-mobile-opt">${item.gols_pro}</td>
      <td class="col-mobile-opt">${item.gols_contra}</td>
      <td>${formatarSaldoGols(item.saldo_gols)}</td>
      <td class="col-mobile-opt cell-card-stat">${cv}</td>
      <td class="col-mobile-opt cell-card-stat">${ca}</td>
      <td class="col-mobile-opt">${Math.round(item.aproveitamento)}</td>
      <td class="cell-smart">
        <div class="smart-cell-wrap">
          ${conteudoProjecaoHTML}
          ${popoverMC}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  const badgeModo = document.getElementById("status-modo-badge");
  const todos38 = linhasTabela.every((r) => r.jogos === 38);
  const qtdManuais = Object.keys(placaresManuais).length;

  if (modo === "sortear_dinamico") {
    badgeModo.textContent = "Sorteio Monte Carlo";
    badgeModo.classList.add("simulated");
  } else if (modo === "preencher_provaveis" || todos38) {
    badgeModo.textContent = "Projeção Poisson";
    badgeModo.classList.add("simulated");
  } else if (qtdManuais > 0) {
    badgeModo.textContent = `Com seus palpites (${qtdManuais})`;
    badgeModo.classList.add("simulated");
  } else {
    badgeModo.textContent = `Atual · ${totalJogosRealizados}/380 jogos`;
    badgeModo.classList.remove("simulated");
  }

  const contador = document.getElementById("contador-palpites");
  if (contador) {
    contador.textContent = `${qtdManuais}/${totalJogosFuturos} palpites seus`;
  }
}

function renderizarAcessoRapidoRodadas() {
  const containerPills = document.getElementById("round-quick-pills");
  if (!containerPills) return;

  const rodadasAbertas = Object.keys(estadoCalendario)
    .map(Number)
    .sort((a, b) => a - b)
    .filter((r) => (estadoCalendario[String(r)] || []).some((j) => !j.realizado));

  containerPills.innerHTML = "";
  if (rodadasAbertas.length <= 1) {
    containerPills.hidden = true;
    return;
  }

  containerPills.hidden = false;
  rodadasAbertas.forEach((r) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-pill";
    btn.dataset.round = String(r);
    btn.textContent = `${r}ª`;
    if (r === rodadaAtual) {
      btn.classList.add("active");
    }
    containerPills.appendChild(btn);
  });
}

function formatarCondicionalClubeHTML(nomeClube, info) {
  if (!info) return "";
  const pV = info.prob_vitoria !== null && info.prob_vitoria !== undefined ? `${Number(info.prob_vitoria).toFixed(1)}%` : "-";
  const pE = info.prob_empate !== null && info.prob_empate !== undefined ? `${Number(info.prob_empate).toFixed(1)}%` : "-";
  const pD = info.prob_derrota !== null && info.prob_derrota !== undefined ? `${Number(info.prob_derrota).toFixed(1)}%` : "-";
  const prefixo = info.objetivo === "Risco Z4" ? "Risco Z4" : `Chance de ${info.objetivo}`;
  return `
    <div class="leverage-tooltip-block">
      <div class="leverage-tooltip-head">
        <span><strong>${nomeClube}</strong> · ${prefixo}</span>
      </div>
      <div class="mc-tooltip-row"><span>Se vencer</span><strong>${pV}</strong></div>
      <div class="mc-tooltip-row"><span>Se empatar</span><strong>${pE}</strong></div>
      <div class="mc-tooltip-row"><span>Se perder</span><strong>${pD}</strong></div>
    </div>
  `;
}

function montarPilulaImpactoHTML(jogo, idFut, ehManual) {
  const imp = impactoPartidas[String(idFut)];
  if (!imp) return "";

  if (ehManual || imp.travado_manual) {
    return `<span class="impact-pill is-locked">Placar definido</span>`;
  }

  const mInfo = imp.mandante || {};
  const vInfo = imp.visitante || {};
  const swingM = Number(mInfo.swing_pp || 0);
  const swingV = Number(vInfo.swing_pp || 0);
  const swingMax = Number(imp.swing_max_partida || 0);

  const usarMandante = swingM >= swingV;
  const infoDestaque = usarMandante ? mInfo : vInfo;
  const siglaDestaque = usarMandante ? jogo.sigla_mandante : jogo.sigla_visitante;

  if (
    swingMax < 0.5 ||
    infoDestaque.prob_vitoria === null ||
    infoDestaque.prob_vitoria === undefined ||
    infoDestaque.prob_derrota === null ||
    infoDestaque.prob_derrota === undefined
  ) {
    return "";
  }

  const pV = Math.round(Number(infoDestaque.prob_vitoria));
  const pD = Math.round(Number(infoDestaque.prob_derrota));
  const cor = imp.cor_destaque || "slate";
  const rotulo = imp.objetivo_destaque || "Projeção";

  return `
    <span class="impact-pill mc-tone-${cor}">
      <i class="impact-dot" aria-hidden="true"></i>
      <span>${rotulo}</span>
      <span class="impact-vals">${siglaDestaque} ${pV}→${pD}%</span>
    </span>
  `;
}

function montarCenariosImpactoHTML(jogo, idFut) {
  const imp = impactoPartidas[String(idFut)];
  if (!imp) return "";
  const mInfo = imp.mandante || {};
  const vInfo = imp.visitante || {};
  return `
    <div class="mc-tooltip-title match-scenarios-title">Cenários (50 mil simulações)</div>
    ${formatarCondicionalClubeHTML(jogo.mandante, mInfo)}
    ${formatarCondicionalClubeHTML(jogo.visitante, vInfo)}
  `;
}

function atualizarImpactosNaTela() {
  const jogos = estadoCalendario[String(rodadaAtual)] || [];
  jogos.forEach((jogo) => {
    const idFut = jogo.id_jogo_futuro;
    if (idFut === null) return;
    const palpiteManual = placaresManuais[idFut];
    const ehManual = Array.isArray(palpiteManual) && palpiteManual[0] !== "" && palpiteManual[1] !== "";

    const elPilula = document.querySelector(`.leverage-row[data-leverage-id="${idFut}"]`);
    if (elPilula) {
      elPilula.innerHTML = montarPilulaImpactoHTML(jogo, idFut, ehManual);
    }

    const elCenarios = document.querySelector(`.match-scenarios[data-scenarios-id="${idFut}"]`);
    if (elCenarios) {
      elCenarios.innerHTML = montarCenariosImpactoHTML(jogo, idFut);
    }
  });
}

function renderizarRodada(numeroRodada) {
  rodadaAtual = Number(numeroRodada);
  const jogos = estadoCalendario[String(rodadaAtual)] || [];

  document.getElementById("titulo-rodada").textContent = `${rodadaAtual}ª Rodada`;
  const pendentesNaRodada = jogos.filter((j) => !j.realizado).length;
  document.getElementById("subtitulo-rodada").textContent =
    pendentesNaRodada === 0
      ? "Encerrada"
      : `${pendentesNaRodada} jogos em aberto`;

  document.getElementById("btn-rodada-ant").disabled = rodadaAtual <= 1;
  document.getElementById("btn-rodada-prox").disabled = rodadaAtual >= 38;

  document.querySelectorAll(".quick-pill").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.round) === rodadaAtual);
  });

  const container = document.getElementById("lista-partidas-rodada");
  container.innerHTML = "";

  jogos.forEach((jogo) => {
    const card = document.createElement("div");
    const idFut = jogo.id_jogo_futuro;

    const palpiteManual = idFut !== null ? placaresManuais[idFut] : null;
    const palpiteSim = idFut !== null ? placaresSimulados[idFut] : null;

    const ehManual = Array.isArray(palpiteManual) && palpiteManual[0] !== "" && palpiteManual[1] !== "";
    const ehSimulado = !ehManual && Array.isArray(palpiteSim) && palpiteSim[0] !== "" && palpiteSim[1] !== "";

    let classeCard = "match-card";
    if (ehManual) classeCard += " user-edited";
    else if (ehSimulado) classeCard += " sim-filled";
    card.className = classeCard;

    let centroPlacarHTML = "";
    let rodapeHTML = "";
    let detalhesPopoverHTML = `<div class="match-pop-meta">${jogo.data} · ${jogo.horario} · ${jogo.estadio}</div>`;

    if (jogo.realizado) {
      centroPlacarHTML = `
        <div class="score-center">
          <span class="score-fixed">${jogo.gols_mandante}</span>
          <span class="score-x">x</span>
          <span class="score-fixed">${jogo.gols_visitante}</span>
        </div>
      `;
    } else {
      const valM = ehManual ? palpiteManual[0] : ehSimulado ? palpiteSim[0] : "";
      const valV = ehManual ? palpiteManual[1] : ehSimulado ? palpiteSim[1] : "";

      centroPlacarHTML = `
        <div class="score-center">
          <input
            type="text"
            inputmode="numeric"
            maxlength="2"
            class="score-input"
            data-id-futuro="${idFut}"
            data-lado="mandante"
            aria-label="Gols ${jogo.mandante}"
            placeholder=""
            value="${valM}"
          />
          <span class="score-x">x</span>
          <input
            type="text"
            inputmode="numeric"
            maxlength="2"
            class="score-input"
            data-id-futuro="${idFut}"
            data-lado="visitante"
            aria-label="Gols ${jogo.visitante}"
            placeholder=""
            value="${valV}"
          />
        </div>
      `;

      rodapeHTML = `
        <div class="match-foot">
          <button
            type="button"
            class="poisson-link"
            data-id-futuro="${idFut}"
            data-gm="${jogo.gols_mandante_provavel}"
            data-gv="${jogo.gols_visitante_provavel}"
            title="Aplicar placar mais provável segundo Poisson"
          >
            Poisson <strong>${jogo.placar_provavel}</strong>
          </button>
          <span class="leverage-row" data-leverage-id="${idFut}">
            ${montarPilulaImpactoHTML(jogo, idFut, ehManual)}
          </span>
        </div>
      `;

      detalhesPopoverHTML += `
        <div class="match-pop-stats">
          <div class="mc-tooltip-row"><span>Gols esperados (λ)</span><strong>${jogo.lambda_mandante.toFixed(2)} – ${jogo.lambda_visitante.toFixed(2)}</strong></div>
          <div class="mc-tooltip-row"><span>Casa (${jogo.sigla_mandante})</span><strong>${jogo.prob_vitoria_mandante.toFixed(1)}%</strong></div>
          <div class="mc-tooltip-row"><span>Empate</span><strong>${jogo.prob_empate.toFixed(1)}%</strong></div>
          <div class="mc-tooltip-row"><span>Fora (${jogo.sigla_visitante})</span><strong>${jogo.prob_vitoria_visitante.toFixed(1)}%</strong></div>
        </div>
        <div class="match-scenarios" data-scenarios-id="${idFut}">
          ${montarCenariosImpactoHTML(jogo, idFut)}
        </div>
      `;
    }

    card.innerHTML = `
      <span class="match-info">
        <button type="button" class="match-info-btn" aria-label="Detalhes da partida ${jogo.mandante} x ${jogo.visitante}">i</button>
        <div class="mc-tooltip match-tooltip">
          ${detalhesPopoverHTML}
        </div>
      </span>
      <div class="match-row">
        <div class="team-side home" title="${jogo.mandante}">
          ${renderizarEscudoHTML(jogo.sigla_mandante, jogo.mandante)}
          <span class="team-sigla">${jogo.sigla_mandante}</span>
        </div>
        ${centroPlacarHTML}
        <div class="team-side away" title="${jogo.visitante}">
          <span class="team-sigla">${jogo.sigla_visitante}</span>
          ${renderizarEscudoHTML(jogo.sigla_visitante, jogo.visitante)}
        </div>
      </div>
      ${rodapeHTML}
    `;

    container.appendChild(card);
  });

  container.querySelectorAll(".score-input").forEach((input) => {
    input.addEventListener("input", aoEditarPlacarManual);
  });

  container.querySelectorAll(".poisson-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idFut = Number(btn.dataset.idFuturo);
      const gm = Number(btn.dataset.gm);
      const gv = Number(btn.dataset.gv);
      placaresManuais[idFut] = [gm, gv];
      renderizarRodada(rodadaAtual);
      enviarSimulacaoServidor("manual");
    });
  });
}

function aoEditarPlacarManual(e) {
  e.target.value = e.target.value.replace(/[^0-9]/g, "");

  const idFut = Number(e.target.dataset.idFuturo);
  const inputsDoJogo = document.querySelectorAll(`.score-input[data-id-futuro="${idFut}"]`);
  let valM = "";
  let valV = "";
  inputsDoJogo.forEach((inp) => {
    if (inp.dataset.lado === "mandante") valM = inp.value.trim();
    if (inp.dataset.lado === "visitante") valV = inp.value.trim();
  });

  const card = e.target.closest(".match-card");
  if (valM !== "" && valV !== "") {
    placaresManuais[idFut] = [Number(valM), Number(valV)];
    delete placaresSimulados[idFut];
    if (card) {
      card.classList.remove("sim-filled");
      card.classList.add("user-edited");
    }
    agendarSimulacaoManual();
  } else if (valM === "" && valV === "") {
    delete placaresManuais[idFut];
    delete placaresSimulados[idFut];
    if (card) {
      card.classList.remove("user-edited");
      card.classList.remove("sim-filled");
    }
    agendarSimulacaoManual();
  }
}

function agendarSimulacaoManual() {
  if (timerDebounceSimulacao) clearTimeout(timerDebounceSimulacao);
  timerDebounceSimulacao = setTimeout(() => {
    enviarSimulacaoServidor("manual");
  }, 100);
}

function sincronizarURLComPlacares() {
  const url = new URL(window.location.href);
  const chaves = Object.keys(placaresManuais)
    .map(Number)
    .filter((id) => {
      const val = placaresManuais[id];
      return (
        Array.isArray(val) &&
        val[0] !== "" &&
        val[1] !== "" &&
        val[0] !== undefined &&
        val[1] !== undefined
      );
    })
    .sort((a, b) => a - b);

  if (chaves.length > 0) {
    const serializado = chaves
      .map((id) => `${id}:${placaresManuais[id][0]}-${placaresManuais[id][1]}`)
      .join(",");
    url.searchParams.set("p", serializado);
  } else {
    url.searchParams.delete("p");
  }
  window.history.replaceState(null, "", url.toString());
}

function restaurarPlacaresDaURL() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("p");
  if (!raw) return false;

  const idsValidos = new Set();
  Object.values(estadoCalendario).forEach((jogos) => {
    (jogos || []).forEach((j) => {
      if (!j.realizado && j.id_jogo_futuro !== null) {
        idsValidos.add(Number(j.id_jogo_futuro));
      }
    });
  });

  let restaurou = false;
  raw.split(",").forEach((par) => {
    const m = par.trim().match(/^(\d+):(\d+)-(\d+)$/);
    if (!m) return;
    const idFut = Number(m[1]);
    const gm = Math.max(0, Math.min(20, Number(m[2])));
    const gv = Math.max(0, Math.min(20, Number(m[3])));
    if (idsValidos.has(idFut)) {
      placaresManuais[idFut] = [gm, gv];
      restaurou = true;
    }
  });
  return restaurou;
}

async function enviarSimulacaoServidor(modo = "manual") {
  sincronizarURLComPlacares();
  try {
    const resp = await fetch("/api/simular", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        placares_manuais: placaresManuais,
        placares_simulados: placaresSimulados,
        modo: modo,
      }),
    });
    const dados = await resp.json();

    if (dados.impacto_partidas) {
      impactoPartidas = dados.impacto_partidas;
    }

    if (modo === "sortear_dinamico" || modo === "preencher_provaveis") {
      placaresSimulados = {};
      const exibidos = dados.placares_exibidos || {};
      Object.keys(exibidos).forEach((k) => {
        const idNum = Number(k);
        if (!(idNum in placaresManuais)) {
          placaresSimulados[idNum] = exibidos[k];
        }
      });
      renderizarRodada(rodadaAtual);
    } else {
      atualizarImpactosNaTela();
    }

    renderizarTabela(dados.tabela, modo);
  } catch (err) {
    console.error("Erro ao simular:", err);
  }
}

async function carregarEstadoInicial(ignorarUrl = false) {
  const resp = await fetch("/api/estado");
  const dados = await resp.json();
  estadoCalendario = dados.rodadas;
  impactoPartidas = dados.impacto_partidas || {};
  totalJogosRealizados = Number(dados.metricas_liga?.total_jogos_realizados ?? 370);
  totalJogosFuturos = 380 - totalJogosRealizados;
  rodadaAtual = dados.rodada_inicial || 38;
  renderizarAcessoRapidoRodadas();

  if (!ignorarUrl && restaurarPlacaresDaURL()) {
    renderizarRodada(rodadaAtual);
    await enviarSimulacaoServidor("manual");
    return;
  }

  renderizarTabela(dados.tabela, "manual");
  renderizarRodada(rodadaAtual);
}

document.addEventListener("DOMContentLoaded", () => {
  carregarEstadoInicial();

  document.getElementById("btn-rodada-ant").addEventListener("click", () => {
    if (rodadaAtual > 1) renderizarRodada(rodadaAtual - 1);
  });

  document.getElementById("btn-rodada-prox").addEventListener("click", () => {
    if (rodadaAtual < 38) renderizarRodada(rodadaAtual + 1);
  });

  document.getElementById("round-quick-pills").addEventListener("click", (e) => {
    const btn = e.target.closest(".quick-pill");
    if (btn) renderizarRodada(Number(btn.dataset.round));
  });

  document.getElementById("btn-preencher-poisson").addEventListener("click", () => {
    enviarSimulacaoServidor("preencher_provaveis");
  });

  document.getElementById("btn-simular-mc").addEventListener("click", () => {
    enviarSimulacaoServidor("sortear_dinamico");
  });

  document.getElementById("btn-limpar").addEventListener("click", () => {
    placaresManuais = {};
    placaresSimulados = {};
    sincronizarURLComPlacares();
    carregarEstadoInicial(true);
  });

  const btnCompartilhar = document.getElementById("btn-compartilhar");
  if (btnCompartilhar) {
    btnCompartilhar.addEventListener("click", async () => {
      sincronizarURLComPlacares();
      const urlTexto = window.location.href;
      try {
        await navigator.clipboard.writeText(urlTexto);
      } catch (_) {
        const tmp = document.createElement("textarea");
        tmp.value = urlTexto;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        document.body.removeChild(tmp);
      }
      btnCompartilhar.classList.add("is-copied");
      btnCompartilhar.title = "Link copiado!";
      setTimeout(() => {
        btnCompartilhar.classList.remove("is-copied");
        btnCompartilhar.title = "Copiar link da simulação com seus palpites";
      }, 2000);
    });
  }

  const btnTema = document.getElementById("btn-tema");
  if (btnTema) {
    btnTema.addEventListener("click", () => {
      const atual = document.documentElement.getAttribute("data-theme");
      if (atual === "dark") {
        document.documentElement.removeAttribute("data-theme");
        localStorage.setItem("tema_preditor_2026", "light");
      } else {
        document.documentElement.setAttribute("data-theme", "dark");
        localStorage.setItem("tema_preditor_2026", "dark");
      }
    });
  }

  const btnColsMobile = document.getElementById("btn-toggle-colunas-mobile");
  const tabelaClassif = document.getElementById("tabela-classificacao");
  if (btnColsMobile && tabelaClassif) {
    btnColsMobile.addEventListener("click", () => {
      const expandido = tabelaClassif.classList.toggle("show-all-cols");
      btnColsMobile.setAttribute("aria-expanded", String(expandido));
      btnColsMobile.textContent = expandido ? "Compactar" : "+ Colunas";
    });
  }

  document.querySelectorAll(".mobile-nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".mobile-nav-link").forEach((l) => l.classList.remove("active"));
      link.classList.add("active");
    });
  });

  // Suporte a toque nos tooltips em telas touch/mobile
  document.addEventListener("click", (e) => {
    const alvoTooltip = e.target.closest(".smart-cell-wrap, .match-info");
    document.querySelectorAll(".tooltip-open").forEach((el) => {
      if (el !== alvoTooltip) el.classList.remove("tooltip-open");
    });
    if (alvoTooltip) {
      alvoTooltip.classList.toggle("tooltip-open");
    }
  });
});
