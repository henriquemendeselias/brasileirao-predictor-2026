/**
 * Frontend Interativo — Preditor do Brasileirão 2026.
 * Layout Editorial Esportivo (inspirado no Simulador do ge.globo e Opta Analyst).
 */

let estadoCalendario = {};
let rodadaAtual = 38;
let totalJogosRealizados = 370;
let totalJogosFuturos = 10;
let placaresManuais = {};
let placaresSimulados = {};
let impactoPartidas = {};
let tabelaBaseZ4 = [];
let filtroClubeZ4 = "TODOS";
let ordenacaoZ4 = "matriz";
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
  if (posicao <= 4) return "zone-liberta";
  if (posicao <= 6) return "zone-preliberta";
  if (posicao <= 12) return "zone-sula";
  if (posicao >= 17) return "zone-z4";
  return "zone-neutra";
}

function renderizarMetricaMC(rotulo, valor, tom) {
  const pct = Math.max(0, Math.min(100, Number(valor)));
  return `
    <span class="mc-item mc-tone-${tom}">
      <i class="mc-sq"></i>
      <span class="mc-label">${rotulo}</span>
      <strong class="mc-val">${pct.toFixed(1)}%</strong>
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
      (item.posicao >= 13 && item.posicao <= 16 && (item.prob_sulamericana > 0 || item.prob_rebaixamento > 0)) ||
      (item.prob_sulamericana >= 1.0 && item.prob_rebaixamento >= 1.0);

    let conteudoProjecaoHTML = "";
    if (disputaSulaEZ4) {
      conteudoProjecaoHTML = `
        <div class="mc-inline-dual">
          ${renderizarMetricaMC("Sula", item.prob_sulamericana, "sky")}
          <span class="mc-sep"></span>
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
        <div class="mc-tooltip-row"><span>Libertadores (G6)</span><strong>${item.prob_libertadores.toFixed(2)}%</strong></div>
        <div class="mc-tooltip-row"><span>Sul-Americana (7º–12º)</span><strong>${item.prob_sulamericana.toFixed(2)}%</strong></div>
        <div class="mc-tooltip-row"><span>Risco Z4 (17º–20º)</span><strong>${item.prob_rebaixamento.toFixed(2)}%</strong></div>
      </div>
    `;

    tr.innerHTML = `
      <td class="cell-pos">${item.posicao}º</td>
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
      <td>${item.saldo_gols}</td>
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
  if (modo === "sortear_dinamico") {
    badgeModo.textContent = "Simulação Estocástica via Monte Carlo";
    badgeModo.classList.add("simulated");
  } else if (modo === "preencher_provaveis" || todos38) {
    badgeModo.textContent = "Projeção Mais Provável via Poisson";
    badgeModo.classList.add("simulated");
  } else {
    const qtdManuais = Object.keys(placaresManuais).length;
    badgeModo.textContent =
      qtdManuais > 0
        ? `Classificação Parcial (+${qtdManuais} palpite(s) manual(is))`
        : `Classificação Atual (${totalJogosRealizados}/380 jogos)`;
    badgeModo.classList.remove("simulated");
  }

  const contador = document.getElementById("contador-palpites");
  const nManuais = Object.keys(placaresManuais).length;
  contador.textContent = `${nManuais} de ${totalJogosFuturos} jogos futuros travados manualmente`;
}

function renderizarAcessoRapidoRodadas() {
  const containerPills = document.getElementById("round-quick-pills");
  if (!containerPills) return;

  const rodadasAbertas = Object.keys(estadoCalendario)
    .map(Number)
    .sort((a, b) => a - b)
    .filter((r) => (estadoCalendario[String(r)] || []).some((j) => !j.realizado));

  containerPills.innerHTML = "";
  if (rodadasAbertas.length === 0) {
    containerPills.hidden = true;
    return;
  }

  containerPills.hidden = false;
  rodadasAbertas.forEach((r) => {
    const btn = document.createElement("button");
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

function montarConteudoImpactoHTML(jogo, idFut, ehManual) {
  const imp = impactoPartidas[String(idFut)];
  if (!imp) return "";

  const mInfo = imp.mandante || {};
  const vInfo = imp.visitante || {};
  const swingM = Number(mInfo.swing_pp || 0);
  const swingV = Number(vInfo.swing_pp || 0);
  const swingMax = Number(imp.swing_max_partida || 0);

  const usarMandante = swingM >= swingV;
  const infoDestaque = usarMandante ? mInfo : vInfo;
  const siglaDestaque = usarMandante ? jogo.sigla_mandante : jogo.sigla_visitante;

  let textoResumo = "Sem efeito na tabela";
  if (ehManual || imp.travado_manual) {
    textoResumo = "Placar definido";
  } else if (
    swingMax >= 0.5 &&
    infoDestaque.prob_vitoria !== null &&
    infoDestaque.prob_derrota !== null
  ) {
    const pV = Math.round(Number(infoDestaque.prob_vitoria));
    const pD = Math.round(Number(infoDestaque.prob_derrota));
    textoResumo = `${siglaDestaque}: ${pV}% (V) → ${pD}% (D)`;
  }

  const cor = imp.cor_destaque || "slate";
  const rotulo = imp.objetivo_destaque || "Projeção";

  return `
    <span class="leverage-main mc-tone-${cor}">
      <i class="mc-sq"></i>
      <span>Em jogo · ${rotulo}</span>
    </span>
    <span class="leverage-vals">${textoResumo}</span>
    <div class="mc-tooltip leverage-tooltip">
      <div class="mc-tooltip-title">Cenários do jogo (50 mil simulações)</div>
      ${formatarCondicionalClubeHTML(jogo.mandante, mInfo)}
      ${formatarCondicionalClubeHTML(jogo.visitante, vInfo)}
    </div>
  `;
}

function montarImpactoPartidaHTML(jogo, idFut, ehManual) {
  const conteudo = montarConteudoImpactoHTML(jogo, idFut, ehManual);
  if (!conteudo) return "";
  return `<div class="leverage-row" data-leverage-id="${idFut}">${conteudo}</div>`;
}

function atualizarImpactosNaTela() {
  const jogos = estadoCalendario[String(rodadaAtual)] || [];
  jogos.forEach((jogo) => {
    const idFut = jogo.id_jogo_futuro;
    if (idFut === null) return;
    const el = document.querySelector(`.leverage-row[data-leverage-id="${idFut}"]`);
    if (!el) return;
    const palpiteManual = placaresManuais[idFut];
    const ehManual = Array.isArray(palpiteManual) && palpiteManual[0] !== "" && palpiteManual[1] !== "";
    el.innerHTML = montarConteudoImpactoHTML(jogo, idFut, ehManual);
  });
}

function renderizarRodada(numeroRodada) {
  rodadaAtual = Number(numeroRodada);
  const jogos = estadoCalendario[String(rodadaAtual)] || [];

  document.getElementById("titulo-rodada").textContent = `${rodadaAtual}ª Rodada`;
  const pendentesNaRodada = jogos.filter((j) => !j.realizado).length;
  document.getElementById("subtitulo-rodada").textContent =
    pendentesNaRodada === 0
      ? "Resultados Oficiais"
      : `${pendentesNaRodada} partida(s) aberta(s)`;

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
    let rodapePoissonHTML = "";

    if (jogo.realizado) {
      centroPlacarHTML = `
        <div class="score-center">
          <span class="score-fixed">${jogo.gols_mandante}</span>
          <span class="score-x">X</span>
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
            placeholder=""
            value="${valM}"
          />
          <span class="score-x">X</span>
          <input
            type="text"
            inputmode="numeric"
            maxlength="2"
            class="score-input"
            data-id-futuro="${idFut}"
            data-lado="visitante"
            placeholder=""
            value="${valV}"
          />
        </div>
      `;

      rodapePoissonHTML = `
        <div class="poisson-hint">
          <span class="poisson-lambda" title="Expectativa de gols (Lambda Mandante x Lambda Visitante)">
            λ ${jogo.lambda_mandante.toFixed(2)} vs ${jogo.lambda_visitante.toFixed(2)}
          </span>
          <span
            class="poisson-link"
            data-id-futuro="${idFut}"
            data-gm="${jogo.gols_mandante_provavel}"
            data-gv="${jogo.gols_visitante_provavel}"
            title="Aplicar este placar (${jogo.prob_vitoria_mandante.toFixed(0)}% Casa | ${jogo.prob_empate.toFixed(0)}% Empate | ${jogo.prob_vitoria_visitante.toFixed(0)}% Fora)"
          >
            Provável: <strong>${jogo.placar_provavel}</strong>
          </span>
        </div>
        ${montarImpactoPartidaHTML(jogo, idFut, ehManual)}
      `;
    }

    card.innerHTML = `
      <div class="match-meta">${jogo.data} &bull; ${jogo.horario} | ${jogo.estadio}</div>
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
      ${rodapePoissonHTML}
    `;

    container.appendChild(card);
  });

  // Eventos nos inputs de placar
  container.querySelectorAll(".score-input").forEach((input) => {
    input.addEventListener("input", aoEditarPlacarManual);
  });

  // Evento de clique rápido na sugestão de Poisson de um jogo específico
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
    renderizarPanoramaZ4();
  } catch (err) {
    console.error("Erro ao simular:", err);
  }
}

async function carregarEstadoInicial(ignorarUrl = false) {
  const resp = await fetch("/api/estado");
  const dados = await resp.json();
  estadoCalendario = dados.rodadas;
  impactoPartidas = dados.impacto_partidas || {};
  tabelaBaseZ4 = Array.isArray(dados.tabela) ? dados.tabela : [];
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
  renderizarPanoramaZ4();
}

/* ================================
 * PANORAMA DO Z4 - RODADA 38
 * ================================ */

const CLUBES_Z4_META = {
  MIR: { nome: "Mirassol", sigla: "MIR" },
  GRE: { nome: "Grêmio", sigla: "GRE" },
  BOT: { nome: "Botafogo", sigla: "BOT" },
  INT: { nome: "Internacional", sigla: "INT" },
};

function encontrarJogoRodada38(sigla) {
  const jogos38 = estadoCalendario["38"] || [];
  return jogos38.find((j) => j.sigla_mandante === sigla || j.sigla_visitante === sigla) || null;
}

function obterProbResultadoClube(jogo, sigla) {
  if (!jogo) return { V: 1 / 3, E: 1 / 3, D: 1 / 3 };
  if (jogo.realizado) {
    const gm = Number(jogo.gols_mandante);
    const gv = Number(jogo.gols_visitante);
    const ehMand = jogo.sigla_mandante === sigla;
    if (gm === gv) return { V: 0, E: 1, D: 0 };
    const venceu = ehMand ? gm > gv : gv > gm;
    return venceu ? { V: 1, E: 0, D: 0 } : { V: 0, E: 0, D: 1 };
  }
  const pM = Number(jogo.prob_vitoria_mandante || 0) / 100;
  const pE = Number(jogo.prob_empate || 0) / 100;
  const pV = Number(jogo.prob_vitoria_visitante || 0) / 100;
  return jogo.sigla_mandante === sigla
    ? { V: pM, E: pE, D: pV }
    : { V: pV, E: pE, D: pM };
}

function obterPalpiteClubeRodada38(jogo, sigla) {
  if (!jogo) return null;
  let gm = null;
  let gv = null;
  if (jogo.realizado) {
    gm = Number(jogo.gols_mandante);
    gv = Number(jogo.gols_visitante);
  } else {
    const idFut = jogo.id_jogo_futuro;
    const manual = placaresManuais[idFut];
    const sim = placaresSimulados[idFut];
    const ativo = Array.isArray(manual) && manual[0] !== "" && manual[1] !== "" ? manual
      : Array.isArray(sim) && sim[0] !== "" && sim[1] !== "" ? sim : null;
    if (!ativo) return null;
    gm = Number(ativo[0]);
    gv = Number(ativo[1]);
  }
  if (gm === gv) return "E";
  const ehMand = jogo.sigla_mandante === sigla;
  return (ehMand ? gm > gv : gv > gm) ? "V" : "D";
}

function obterBaseStatsZ4() {
  const defaults = {
    MIR: { posicao: 15, pontos: 44, vitorias: 11, saldo_gols: -7, gols_pro: 42 },
    BOT: { posicao: 16, pontos: 43, vitorias: 11, saldo_gols: -12, gols_pro: 48 },
    INT: { posicao: 17, pontos: 41, vitorias: 10, saldo_gols: -7, gols_pro: 42 },
    GRE: { posicao: 18, pontos: 41, vitorias: 10, saldo_gols: -9, gols_pro: 41 },
  };
  const mapa = {};
  Object.keys(CLUBES_Z4_META).forEach((sigla) => {
    const encontrado = tabelaBaseZ4.find((r) => r.sigla === sigla);
    mapa[sigla] = encontrado
      ? {
          posicao: Number(encontrado.posicao),
          pontos: Number(encontrado.pontos),
          vitorias: Number(encontrado.vitorias),
          saldo_gols: Number(encontrado.saldo_gols),
          gols_pro: Number(encontrado.gols_pro),
        }
      : { ...defaults[sigla] };
  });
  return mapa;
}

function simularOrdem4Clubes(baseStats, resGreMir, resBot, resInt, golsGreWin = 1) {
  const st = {};
  Object.keys(baseStats).forEach((s) => {
    st[s] = { ...baseStats[s], sigla: s };
  });

  if (resGreMir === "MIR_V") {
    st.MIR.pontos += 3;
    st.MIR.vitorias += 1;
    st.MIR.saldo_gols += 1;
    st.MIR.gols_pro += 1;
    st.GRE.saldo_gols -= 1;
  } else if (resGreMir === "EMP") {
    st.MIR.pontos += 1;
    st.GRE.pontos += 1;
  } else {
    st.GRE.pontos += 3;
    st.GRE.vitorias += 1;
    st.GRE.saldo_gols += golsGreWin;
    st.GRE.gols_pro += golsGreWin;
    st.MIR.saldo_gols -= golsGreWin;
  }

  const aplicarJogo = (sigla, res) => {
    if (res === "V") {
      st[sigla].pontos += 3;
      st[sigla].vitorias += 1;
      st[sigla].saldo_gols += 1;
      st[sigla].gols_pro += 1;
    } else if (res === "E") {
      st[sigla].pontos += 1;
    } else {
      st[sigla].saldo_gols -= 1;
    }
  };

  aplicarJogo("BOT", resBot);
  aplicarJogo("INT", resInt);

  return Object.values(st).sort((a, b) => {
    if (b.pontos !== a.pontos) return b.pontos - a.pontos;
    if (b.vitorias !== a.vitorias) return b.vitorias - a.vitorias;
    if (b.saldo_gols !== a.saldo_gols) return b.saldo_gols - a.saldo_gols;
    if (b.gols_pro !== a.gols_pro) return b.gols_pro - a.gols_pro;
    return a.sigla.localeCompare(b.sigla);
  });
}

function avaliarRebaixadosZ4(baseStats, resGreMir, resBot, resInt) {
  if (resGreMir === "GRE_V") {
    if (resBot === "V" && resInt === "V") {
      return {
        fixos: ["MIR"],
        disputadoSaldo: true,
        disputadoEntre: ["GRE", "INT"],
        rotuloDisputa: "Grêmio ou Inter",
        tooltipTitulo: "Triplo empate em 44 pts, 11V (MIR × GRE × INT)",
        tooltipLinhas: [
          ["GRE vence por 1–2 gols", "Cai o Grêmio (INT SG -6)"],
          ["GRE vence por 3+ gols", "Pode empatar/passar o Inter"],
        ],
        todosEnvolvidos: ["MIR", "GRE", "INT"],
      };
    }

    if ((resBot === "V") !== (resInt === "V")) {
      const fixo = resBot === "V" ? "INT" : "BOT";
      return {
        fixos: [fixo],
        disputadoSaldo: true,
        disputadoEntre: ["MIR", "GRE"],
        rotuloDisputa: "Mirassol ou Grêmio",
        tooltipTitulo: "Desempate Mirassol × Grêmio (44 pts, 11V)",
        tooltipLinhas: [
          ["Grêmio vence por 2+ gols", "Cai o Mirassol (SG)"],
          ["Grêmio vence por 1 gol", "Empata SG (-8) e GP → Cartões"],
        ],
        todosEnvolvidos: [fixo, "MIR", "GRE"],
      };
    }
  }

  const ord1 = simularOrdem4Clubes(baseStats, resGreMir, resBot, resInt, 1);
  const reb1 = [ord1[2].sigla, ord1[3].sigla];

  return {
    fixos: reb1,
    disputadoSaldo: false,
    disputadoEntre: [],
    rotuloDisputa: "",
    tooltipTitulo: "",
    tooltipLinhas: [],
    todosEnvolvidos: reb1,
  };
}

function renderizarDesfechoEditorialHTML(codigo) {
  if (codigo === "V") {
    return `<span class="z4-outcome-rect z4-outcome-v"><span class="z4-text-full">Vitória</span><span class="z4-text-short">VIT</span></span>`;
  }
  if (codigo === "E") {
    return `<span class="z4-outcome-rect z4-outcome-e"><span class="z4-text-full">Empate</span><span class="z4-text-short">EMP</span></span>`;
  }
  return `<span class="z4-outcome-rect z4-outcome-d"><span class="z4-text-full">Derrota</span><span class="z4-text-short">DER</span></span>`;
}

function renderizarCabecalhoEStripZ4(baseStats, jogos38) {
  const strip = document.getElementById("z4-clubs-strip");
  if (!strip) return;

  const ordemStrip = ["MIR", "BOT", "INT", "GRE"];
  strip.innerHTML = ordemStrip
    .map((sigla) => {
      const st = baseStats[sigla];
      const meta = CLUBES_Z4_META[sigla];
      const jogo = jogos38[sigla];
      const adversario = jogo
        ? jogo.sigla_mandante === sigla
          ? `vs ${jogo.sigla_visitante} (C)`
          : `vs ${jogo.sigla_mandante} (F)`
        : "Rodada 38";
      const ehDireto = sigla === "MIR" || sigla === "GRE";
      const sinalSg = st.saldo_gols > 0 ? `+${st.saldo_gols}` : `${st.saldo_gols}`;

      return `
        <div class="z4-strip-item ${st.posicao >= 17 ? "is-z4" : ""}">
          <div class="z4-strip-left">
            ${renderizarEscudoHTML(sigla, meta.nome)}
            <div>
              <div class="z4-strip-name">${st.posicao}º ${meta.nome}</div>
              <div class="z4-strip-meta">${st.pontos} pts &bull; ${st.vitorias}V &bull; SG ${sinalSg}</div>
            </div>
          </div>
          <div class="z4-strip-match">
            <span>${adversario}</span>
            ${ehDireto ? `<span class="z4-strip-direct">Confronto direto</span>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  const thIds = {
    MIR: "z4-th-mir",
    GRE: "z4-th-gre",
    BOT: "z4-th-bot",
    INT: "z4-th-int",
  };
  Object.keys(thIds).forEach((sigla) => {
    const el = document.getElementById(thIds[sigla]);
    if (!el) return;
    const meta = CLUBES_Z4_META[sigla];
    el.innerHTML = `
      <span class="z4-th-head">
        ${renderizarEscudoHTML(sigla, meta.nome)}
        <span class="club-name-full">${meta.nome.toUpperCase()}</span>
        <span class="club-name-short">${sigla}</span>
      </span>
    `;
  });
}

function renderizarPanoramaZ4() {
  const tbody = document.getElementById("tbody-matriz-z4");
  if (!tbody) return;

  const jogoGreMir = encontrarJogoRodada38("GRE");
  const jogoBot = encontrarJogoRodada38("BOT");
  const jogoInt = encontrarJogoRodada38("INT");

  const jogosPorSigla = {
    MIR: jogoGreMir,
    GRE: jogoGreMir,
    BOT: jogoBot,
    INT: jogoInt,
  };

  const baseStats = obterBaseStatsZ4();
  renderizarCabecalhoEStripZ4(baseStats, jogosPorSigla);

  const probMir = obterProbResultadoClube(jogoGreMir, "MIR");
  const probBot = obterProbResultadoClube(jogoBot, "BOT");
  const probInt = obterProbResultadoClube(jogoInt, "INT");

  const palpiteMir = obterPalpiteClubeRodada38(jogoGreMir, "MIR");
  const palpiteBot = obterPalpiteClubeRodada38(jogoBot, "BOT");
  const palpiteInt = obterPalpiteClubeRodada38(jogoInt, "INT");

  const estadosMirGre = [
    { key: "MIR_V", mir: "V", gre: "D", prob: probMir.V },
    { key: "EMP", mir: "E", gre: "E", prob: probMir.E },
    { key: "GRE_V", mir: "D", gre: "V", prob: probMir.D },
  ];
  const desfechos = ["V", "E", "D"];

  const linhas = [];
  estadosMirGre.forEach((mg) => {
    desfechos.forEach((bot) => {
      desfechos.forEach((intl) => {
        const res = avaliarRebaixadosZ4(baseStats, mg.key, bot, intl);
        const prob = mg.prob * probBot[bot] * probInt[intl] * 100;
        const ativo =
          palpiteMir === mg.mir &&
          palpiteBot === bot &&
          palpiteInt === intl;
        linhas.push({
          mir: mg.mir,
          gre: mg.gre,
          bot,
          intl,
          prob,
          res,
          ativo,
        });
      });
    });
  });

  const duplasEl = document.getElementById("z4-duplas-resumo");
  if (duplasEl) {
    const agregado = {};
    linhas.forEach((l) => {
      const chave = l.res.disputadoSaldo
        ? "A definir no saldo (44 pts)"
        : l.res.fixos
            .map((s) => CLUBES_Z4_META[s].nome)
            .sort((a, b) => a.localeCompare(b))
            .join(" + ");
      agregado[chave] = (agregado[chave] || 0) + l.prob;
    });
    const itensDuplas = Object.entries(agregado)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([rotulo, p]) =>
          `<span class="z4-dupla-item"><span>${rotulo}:</span> <strong>${p.toFixed(1)}%</strong></span>`
      )
      .join(`<span class="z4-rel-sep"></span>`);
    duplasEl.innerHTML = `<span class="z4-dupla-item"><strong>Poisson por dupla:</strong></span> ${itensDuplas}`;
  }

  const filtradas =
    filtroClubeZ4 === "TODOS"
      ? [...linhas]
      : linhas.filter((l) => l.res.todosEnvolvidos.includes(filtroClubeZ4));

  if (ordenacaoZ4 === "poisson") {
    filtradas.sort((a, b) => b.prob - a.prob);
  }

  const probFiltradaTotal = filtradas.reduce((acc, l) => acc + l.prob, 0);
  const statusEl = document.getElementById("z4-status-texto");
  if (statusEl) {
    const temAtivo = filtradas.some((l) => l.ativo);
    if (filtroClubeZ4 === "TODOS") {
      statusEl.textContent = temAtivo
        ? "27 cenários combinatórios • Cenário dos seus palpites destacado *"
        : "27 cenários combinatórios • Clique em uma linha para simular *";
    } else {
      statusEl.textContent = `${CLUBES_Z4_META[filtroClubeZ4].nome} cai em ${filtradas.length} de 27 cenários (${probFiltradaTotal.toFixed(1)}% Poisson) *`;
    }
    statusEl.classList.toggle("simulated", temAtivo);
  }

  tbody.innerHTML = filtradas
    .map((l) => {
      const clubesFixosHTML = l.res.fixos
        .map(
          (sigla) => `
          <span class="z4-rel-club">
            ${renderizarEscudoHTML(sigla, CLUBES_Z4_META[sigla].nome)}
            <span class="club-name-full">${CLUBES_Z4_META[sigla].nome}</span>
            <span class="club-name-short">${sigla}</span>
          </span>
        `
        )
        .join(`<span class="z4-rel-sep"></span>`);

      const escudosDisputa = (l.res.disputadoEntre || [])
        .map((s) => renderizarEscudoHTML(s, CLUBES_Z4_META[s].nome))
        .join("");

      const rotuloDisputaCurto = (l.res.disputadoEntre || []).join("/");

      const linhasTooltip = (l.res.tooltipLinhas || [])
        .map(([k, v]) => `<div class="mc-tooltip-row"><span>${k}</span><strong>${v}</strong></div>`)
        .join("");

      const disputadoHTML = l.res.disputadoSaldo
        ? `
          <span class="z4-rel-sep"></span>
          <span class="smart-cell-wrap">
            <span class="z4-rel-club">
              ${escudosDisputa}
              <span class="z4-rel-tie club-name-full">${l.res.rotuloDisputa}</span>
              <span class="z4-rel-tie club-name-short">${rotuloDisputaCurto}</span>
              <span class="mc-item mc-tone-amber z4-saldo-note">
                <i class="mc-sq"></i>
                <span class="z4-text-full">a definir no saldo</span>
                <span class="z4-text-short">saldo</span>
              </span>
            </span>
            <div class="mc-tooltip">
              <div class="mc-tooltip-title">${l.res.tooltipTitulo}</div>
              ${linhasTooltip}
            </div>
          </span>
        `
        : "";

      return `
        <tr
          class="z4-clickable-row ${l.ativo ? "z4-row-active" : ""}"
          data-mir="${l.mir}"
          data-bot="${l.bot}"
          data-intl="${l.intl}"
          title="Clique para preencher os jogos da 38ª rodada com este cenário"
        >
          <td class="z4-cell-direct-left">${renderizarDesfechoEditorialHTML(l.mir)}</td>
          <td class="z4-cell-direct-right">${renderizarDesfechoEditorialHTML(l.gre)}</td>
          <td>${renderizarDesfechoEditorialHTML(l.bot)}</td>
          <td>${renderizarDesfechoEditorialHTML(l.intl)}</td>
          <td class="z4-prob-cell">${l.prob.toFixed(1)}%</td>
          <td class="z4-relegated-cell">
            <div class="z4-rel-line">
              ${clubesFixosHTML}
              ${disputadoHTML}
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function definirPlacarMinimoParaClube(jogo, siglaClube, resultado) {
  if (!jogo || jogo.realizado || jogo.id_jogo_futuro === null) return;
  let placar = [1, 1];
  if (resultado === "V") {
    placar = jogo.sigla_mandante === siglaClube ? [1, 0] : [0, 1];
  } else if (resultado === "D") {
    placar = jogo.sigla_mandante === siglaClube ? [0, 1] : [1, 0];
  }
  const idFut = Number(jogo.id_jogo_futuro);
  placaresManuais[idFut] = placar;
  delete placaresSimulados[idFut];
}

function aplicarCenarioZ4NoSimulador(mirRes, botRes, intlRes) {
  definirPlacarMinimoParaClube(encontrarJogoRodada38("GRE"), "MIR", mirRes);
  definirPlacarMinimoParaClube(encontrarJogoRodada38("BOT"), "BOT", botRes);
  definirPlacarMinimoParaClube(encontrarJogoRodada38("INT"), "INT", intlRes);
  renderizarRodada(38);
  enviarSimulacaoServidor("manual");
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

  document.querySelectorAll(".filter-pill[data-z4-clube]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filtroClubeZ4 = btn.dataset.z4Clube || "TODOS";
      document.querySelectorAll(".filter-pill[data-z4-clube]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderizarPanoramaZ4();
    });
  });

  const btnZ4Ordenar = document.getElementById("btn-z4-ordenar");
  if (btnZ4Ordenar) {
    btnZ4Ordenar.addEventListener("click", () => {
      ordenacaoZ4 = ordenacaoZ4 === "matriz" ? "poisson" : "matriz";
      btnZ4Ordenar.classList.toggle("active", ordenacaoZ4 === "poisson");
      btnZ4Ordenar.textContent =
        ordenacaoZ4 === "poisson" ? "Ordenar: Mais Prováveis" : "Ordenar: Matriz";
      renderizarPanoramaZ4();
    });
  }

  const tbodyZ4 = document.getElementById("tbody-matriz-z4");
  if (tbodyZ4) {
    tbodyZ4.addEventListener("click", (e) => {
      if (e.target.closest(".smart-cell-wrap")) return;
      const tr = e.target.closest("tr.z4-clickable-row");
      if (!tr) return;
      aplicarCenarioZ4NoSimulador(tr.dataset.mir, tr.dataset.bot, tr.dataset.intl);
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
    const alvoTooltip = e.target.closest(".smart-cell-wrap, .leverage-row");
    document.querySelectorAll(".tooltip-open").forEach((el) => {
      if (el !== alvoTooltip) el.classList.remove("tooltip-open");
    });
    if (alvoTooltip) {
      alvoTooltip.classList.toggle("tooltip-open");
    }
  });
});
