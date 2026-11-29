/**
 * Frontend do Histórico do Modelo | Preditor do Brasileirão 2026.
 * Exibe a comparação das previsões de Poisson e Monte Carlo contra os resultados reais.
 */

let auditoriaAtual = null;
let snapshotsDisponiveis = [];
let idSnapshotSelecionado = null;
let filtroStatusAtivo = "all";
let filtroRodadaAtiva = "all";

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

function escaparHTML(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function limparTravessoes(texto) {
  return String(texto ?? "").replace(/\s*[\u2014\u2013]\s*/g, " · ");
}

function classeZonaPosicao(posicao) {
  if (posicao <= 4) return "zone-liberta";
  if (posicao <= 6) return "zone-preliberta";
  if (posicao <= 12) return "zone-sula";
  if (posicao >= 17) return "zone-z4";
  return "zone-neutra";
}

function renderizarEscudoHTML(sigla, nomeClube) {
  const siglaSegura = escaparHTML(sigla);
  const nomeSeguro = escaparHTML(nomeClube);
  const corFundo = CORES_CLUBES[sigla] || "#334155";
  const caminhoImg = `/static/img/escudos/${encodeURIComponent(sigla)}.png`;
  return `
    <img
      src="${caminhoImg}"
      alt="${nomeSeguro}"
      class="club-shield"
      onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-flex';"
    />
    <span class="club-fallback" style="display:none; background:${corFundo}; color:#fff; border-color:${corFundo};">
      ${siglaSegura}
    </span>
  `;
}

function mostrarFeedback(mensagem, tipo = "sucesso") {
  const banner = document.getElementById("feedback-snapshot");
  banner.textContent = limparTravessoes(mensagem);
  banner.className = `feedback-banner ${tipo === "erro" ? "is-error" : "is-success"}`;
  banner.hidden = false;
  window.setTimeout(() => {
    banner.hidden = true;
  }, 5500);
}

function renderizarSeletorSnapshots() {
  const select = document.getElementById("select-snapshot");
  select.innerHTML = "";
  snapshotsDisponiveis.forEach((snap) => {
    const opt = document.createElement("option");
    opt.value = String(snap.id_snapshot);
    opt.textContent = limparTravessoes(snap.rotulo);
    if (Number(snap.id_snapshot) === Number(idSnapshotSelecionado)) {
      opt.selected = true;
    }
    select.appendChild(opt);
  });
}

function renderizarKPIs(kpis) {
  document.getElementById("kpi-jogos-marco").textContent =
    `${kpis.jogos_no_snapshot} → ${kpis.jogos_atuais}`;

  document.getElementById("kpi-data-snapshot").textContent =
    `Salvo em ${kpis.data_criacao}`;

  const mSnap = kpis.metricas_liga_snapshot || {};
  const mAtual = kpis.metricas_liga_atual || {};
  const muMSnap = Number(mSnap.media_gols_mandante || 0).toFixed(2);
  const muVSnap = Number(mSnap.media_gols_visitante || 0).toFixed(2);
  const muMAtual = Number(mAtual.media_gols_mandante || 0).toFixed(2);
  const muVAtual = Number(mAtual.media_gols_visitante || 0).toFixed(2);

  document.getElementById("kpi-medias-liga").textContent =
    `Média liga (M/F): ${muMSnap}/${muVSnap} → ${muMAtual}/${muVAtual}`;

  const totalPrev = kpis.total_previstos_no_snapshot || 0;
  const totalAud = kpis.total_auditados || 0;
  const totalPend = kpis.total_pendentes || 0;
  const pctProgresso = totalPrev > 0 ? Math.round((totalAud / totalPrev) * 100) : 0;

  document.getElementById("kpi-auditados-valor").textContent = `${totalAud} / ${totalPrev}`;
  document.getElementById("kpi-progresso-barra").style.width = `${pctProgresso}%`;
  document.getElementById("kpi-pendentes-texto").textContent =
    `${totalAud} realizados · ${totalPend} pendentes (${pctProgresso}%)`;

  if (totalAud > 0) {
    document.getElementById("kpi-taxa-1x2").textContent = `${Number(kpis.taxa_tendencia_1x2).toFixed(1)}%`;
    document.getElementById("kpi-detalhe-1x2").textContent =
      `${kpis.acertos_tendencia_1x2} de ${totalAud} jogos`;
    document.getElementById("kpi-prob-media-real").textContent =
      `Prob. média no desfecho real: ${Number(kpis.media_prob_desfecho_real).toFixed(1)}%`;

    document.getElementById("kpi-taxa-exato").textContent = `${Number(kpis.taxa_placar_exato).toFixed(1)}%`;
    document.getElementById("kpi-detalhe-exato").textContent =
      `${kpis.acertos_placar_exato} de ${totalAud} jogos`;

    const bs = Number(kpis.media_brier_score);
    const bss = Number(kpis.brier_skill_score);
    const elSkill = document.getElementById("kpi-brier-skill");

    document.getElementById("kpi-brier-valor").textContent = bs.toFixed(3);
    if (bss >= 0) {
      elSkill.innerHTML = `<span class="kpi-skill is-pos">${bss.toFixed(1)}% melhor que chute cego</span>`;
    } else {
      elSkill.innerHTML = `<span class="kpi-skill is-neg">${Math.abs(bss).toFixed(1)}% pior que chute cego</span>`;
    }
    document.getElementById("kpi-rps-logloss").textContent =
      "0.00 = cravou · 0.67 = chute cego · 2.00 = erro total";
  } else {
    document.getElementById("kpi-taxa-1x2").textContent = "-";
    document.getElementById("kpi-detalhe-1x2").textContent =
      "Aguardando novos resultados";
    document.getElementById("kpi-prob-media-real").textContent =
      `${totalPrev} jogos em aberto desde o recorte`;

    document.getElementById("kpi-taxa-exato").textContent = "-";
    document.getElementById("kpi-detalhe-exato").textContent =
      `0 de ${totalPrev} jogos avaliados`;

    document.getElementById("kpi-brier-valor").textContent = "-";
    document.getElementById("kpi-brier-skill").textContent = "Aguardando resultados";
    document.getElementById("kpi-rps-logloss").textContent =
      "0.00 = cravou · 0.67 = chute cego · 2.00 = erro total";
  }
}

function preencherFiltroRodadas(partidas) {
  const selectRodada = document.getElementById("filtro-rodada");
  const valorAnterior = filtroRodadaAtiva;
  const rodadasUnicas = Array.from(new Set(partidas.map((p) => Number(p.rodada)))).sort((a, b) => a - b);

  selectRodada.innerHTML = '<option value="all">Todas as rodadas</option>';
  rodadasUnicas.forEach((r) => {
    const opt = document.createElement("option");
    opt.value = String(r);
    opt.textContent = r === 21 ? "21ª Rodada (Atrasado)" : `${r}ª Rodada`;
    if (String(r) === String(valorAnterior)) {
      opt.selected = true;
    }
    selectRodada.appendChild(opt);
  });

  if (valorAnterior !== "all" && !rodadasUnicas.includes(Number(valorAnterior))) {
    filtroRodadaAtiva = "all";
    selectRodada.value = "all";
  }
}

function statusEditorialHTML(status) {
  if (status === "placar_exato") {
    return '<span class="audit-status is-exact"><i class="mc-sq"></i>Exato</span>';
  }
  if (status === "acertou_1x2") {
    return '<span class="audit-status is-1x2"><i class="mc-sq"></i>Resultado</span>';
  }
  if (status === "erro") {
    return '<span class="audit-status is-error"><i class="mc-sq"></i>Errou</span>';
  }
  return '<span class="audit-status is-pending"><i class="mc-sq"></i>Pendente</span>';
}

function renderizarTabelaPoisson() {
  const tbody = document.getElementById("tbody-auditoria-poisson");
  const partidas = (auditoriaAtual && auditoriaAtual.partidas_auditadas) || [];

  const filtradas = partidas.filter((jogo) => {
    if (filtroRodadaAtiva !== "all" && Number(jogo.rodada) !== Number(filtroRodadaAtiva)) {
      return false;
    }
    if (filtroStatusAtivo === "realizados") return Boolean(jogo.realizado);
    if (filtroStatusAtivo !== "all" && jogo.status_auditoria !== filtroStatusAtivo) {
      return false;
    }
    return true;
  });

  document.getElementById("contador-jogos-filtrados").textContent =
    `${filtradas.length} de ${partidas.length} jogos`;

  tbody.innerHTML = "";
  if (filtradas.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td colspan="8" class="empty-row">
        Nenhuma partida encontrada para os filtros selecionados.
      </td>
    `;
    tbody.appendChild(tr);
    return;
  }

  filtradas.forEach((jogo) => {
    const tr = document.createElement("tr");
    tr.className = `audit-row status-${escaparHTML(jogo.status_auditoria)}`;

    const pM = Number(jogo.prob_vitoria_mandante).toFixed(1);
    const pE = Number(jogo.prob_empate).toFixed(1);
    const pV = Number(jogo.prob_vitoria_visitante).toFixed(1);

    const resultadoRealHTML = jogo.realizado
      ? `
        <span class="score-text is-real">${jogo.gols_mandante_real} x ${jogo.gols_visitante_real}</span>
        <div class="audit-sub">${escaparHTML(jogo.rotulo_desfecho_real)} (${Number(jogo.prob_desfecho_real).toFixed(1)}%)</div>
      `
      : '<span class="pending-text">Pendente</span>';

    const clsC = jogo.tendencia_1x2 === "H" ? "is-fav" : "";
    const clsE = jogo.tendencia_1x2 === "D" ? "is-fav" : "";
    const clsF = jogo.tendencia_1x2 === "A" ? "is-fav" : "";

    let calibracaoHTML = '<span class="pending-text">-</span>';
    if (jogo.realizado && jogo.brier_score !== null && jogo.brier_score !== undefined) {
      const bsVal = Number(jogo.brier_score);
      const tomBs = bsVal <= 0.45 ? "emerald" : bsVal <= 0.667 ? "sky" : "rose";
      const textoQualidade =
        bsVal <= 0.45 ? "Bem calibrado" : bsVal <= 0.667 ? "Melhor que chute" : "Zebra imprevista";
      calibracaoHTML = `
        <div class="calib-cell mc-tone-${tomBs}" title="Erro probabilístico de Brier: ${bsVal.toFixed(3)} (quanto menor, melhor; chute cego = 0.667)">
          <span class="calib-bs"><i class="mc-sq"></i>Erro ${bsVal.toFixed(2)}</span>
          <div class="audit-sub">${textoQualidade}</div>
        </div>
      `;
    }

    tr.innerHTML = `
      <td class="col-left">
        <strong>${jogo.rodada}ª Rodada</strong>
        <div class="audit-sub">${escaparHTML(jogo.data)} · ${escaparHTML(jogo.horario)} | ${escaparHTML(jogo.estadio)}</div>
      </td>
      <td class="col-left">
        <div class="matchup-inline">
          <span class="matchup-team home">
            ${renderizarEscudoHTML(jogo.sigla_mandante, jogo.mandante)}
            <span class="matchup-name">${escaparHTML(jogo.mandante)}</span>
          </span>
          <span class="matchup-x">x</span>
          <span class="matchup-team away">
            <span class="matchup-name">${escaparHTML(jogo.visitante)}</span>
            ${renderizarEscudoHTML(jogo.sigla_visitante, jogo.visitante)}
          </span>
        </div>
      </td>
      <td>
        <span class="lambda-pair">${Number(jogo.lambda_mandante).toFixed(2)} <span class="muted-vs">vs</span> ${Number(jogo.lambda_visitante).toFixed(2)}</span>
      </td>
      <td>
        <span class="score-text">${jogo.gols_mandante_provavel} x ${jogo.gols_visitante_provavel}</span>
        <div class="audit-sub">${Number(jogo.prob_placar_provavel).toFixed(1)}%</div>
      </td>
      <td class="col-left">
        <div class="prob-1x2-line">
          <span class="${clsC}">C ${pM}%</span>
          <span class="muted-sep">·</span>
          <span class="${clsE}">E ${pE}%</span>
          <span class="muted-sep">·</span>
          <span class="${clsF}">F ${pV}%</span>
        </div>
        <div class="prob-bar-1x2" title="Casa ${pM}% | Empate ${pE}% | Visitante ${pV}%">
          <span class="seg-home" style="width:${pM}%"></span>
          <span class="seg-draw" style="width:${pE}%"></span>
          <span class="seg-away" style="width:${pV}%"></span>
        </div>
      </td>
      <td>${resultadoRealHTML}</td>
      <td>${calibracaoHTML}</td>
      <td>${statusEditorialHTML(jogo.status_auditoria)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function formatarDeltaEditorial(valor, unidade = "%", inverterSinal = false, casas = 1) {
  const num = Number(valor);
  if (Math.abs(num) < 0.05) {
    return `<span class="delta-val flat">0.0${unidade}</span>`;
  }
  const bom = inverterSinal ? num < 0 : num > 0;
  const sinal = num > 0 ? "+" : "";
  const classe = bom ? "up" : "down";
  return `<span class="delta-val ${classe}">${sinal}${num.toFixed(casas)}${unidade}</span>`;
}

function renderizarTabelaMonteCarlo() {
  const tbody = document.getElementById("tbody-comparativo-mc");
  const kpis = (auditoriaAtual && auditoriaAtual.kpis) || {};
  const linhas = (auditoriaAtual && auditoriaAtual.comparativo_monte_carlo) || [];
  const rotuloLimpo = limparTravessoes(kpis.rotulo_snapshot || "Snapshot");

  document.getElementById("mc-compare-resumo").textContent =
    `${rotuloLimpo} (${kpis.jogos_no_snapshot || 0}/380) vs. Base atual (${kpis.jogos_atuais || 0}/380) · 50.000 simulações, seed=42`;

  tbody.innerHTML = "";
  linhas.forEach((item) => {
    const tr = document.createElement("tr");
    tr.className = classeZonaPosicao(item.posicao_agora);

    let deltaPosHTML = '<span class="delta-pos flat">=</span>';
    if (item.delta_posicao > 0) {
      deltaPosHTML = `<span class="delta-pos up">+${item.delta_posicao}</span>`;
    } else if (item.delta_posicao < 0) {
      deltaPosHTML = `<span class="delta-pos down">${item.delta_posicao}</span>`;
    }

    const deltaPtsTexto =
      item.delta_pontos > 0
        ? ` <span class="pts-delta">(+${item.delta_pontos})</span>`
        : "";

    tr.innerHTML = `
      <td class="cell-pos-audit">
        <strong>${item.posicao_agora}º</strong>
        <div>${deltaPosHTML}</div>
      </td>
      <td class="col-left">
        <div class="club-wrap">
          ${renderizarEscudoHTML(item.sigla, item.clube)}
          <div>
            <div class="club-name-strong">${escaparHTML(item.clube)}</div>
            <div class="audit-sub">${item.pontos_antes} → ${item.pontos_agora} pts${deltaPtsTexto}</div>
          </div>
        </div>
      </td>
      <td class="col-left">
        <div class="obj-stack">
          <div class="mc-item mc-tone-${escaparHTML(item.cor_inteligente_antes)} obj-before">
            <i class="mc-sq"></i>
            <span class="mc-label">${escaparHTML(item.rotulo_inteligente_antes)}</span>
            <span class="pct-inline">${Number(item.valor_inteligente_antes).toFixed(1)}%</span>
          </div>
          <div class="mc-item mc-tone-${escaparHTML(item.cor_inteligente_agora)} obj-now">
            <i class="mc-sq"></i>
            <span class="mc-label">${escaparHTML(item.rotulo_inteligente_agora)}</span>
            <strong class="mc-val">${Number(item.valor_inteligente_agora).toFixed(1)}%</strong>
          </div>
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${item.posicao_mais_provavel_antes}º (${Number(item.prob_pos_mais_provavel_antes).toFixed(1)}%)</span>
          <strong>→ ${item.posicao_mais_provavel_agora}º (${Number(item.prob_pos_mais_provavel_agora).toFixed(1)}%)</strong>
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${Number(item.prob_titulo_antes).toFixed(1)}% → <strong>${Number(item.prob_titulo_agora).toFixed(1)}%</strong></span>
          ${formatarDeltaEditorial(item.delta_titulo, "%", false, 1)}
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${Number(item.prob_libertadores_antes).toFixed(1)}% → <strong>${Number(item.prob_libertadores_agora).toFixed(1)}%</strong></span>
          ${formatarDeltaEditorial(item.delta_libertadores, "%", false, 1)}
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${Number(item.prob_sulamericana_antes).toFixed(1)}% → <strong>${Number(item.prob_sulamericana_agora).toFixed(1)}%</strong></span>
          ${formatarDeltaEditorial(item.delta_sulamericana, "%", false, 1)}
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${Number(item.prob_rebaixamento_antes).toFixed(1)}% → <strong>${Number(item.prob_rebaixamento_agora).toFixed(1)}%</strong></span>
          ${formatarDeltaEditorial(item.delta_rebaixamento, "%", true, 1)}
        </div>
      </td>
      <td>
        <div class="compare-pair">
          <span class="audit-sub">${Number(item.media_pontos_mc_antes).toFixed(1)} → <strong>${Number(item.media_pontos_mc_agora).toFixed(1)}</strong></span>
          ${formatarDeltaEditorial(item.delta_media_pontos_mc, "", false, 1)}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function carregarAuditoria(idSnapshot = null) {
  const url = idSnapshot ? `/api/controle?id_snapshot=${encodeURIComponent(idSnapshot)}` : "/api/controle";
  try {
    const resp = await fetch(url);
    const dados = await resp.json();
    if (!resp.ok) {
      mostrarFeedback(dados.erro || "Falha ao carregar histórico.", "erro");
      return;
    }

    snapshotsDisponiveis = dados.snapshots_disponiveis || [];
    idSnapshotSelecionado = dados.id_snapshot_selecionado;
    auditoriaAtual = dados.auditoria;

    renderizarSeletorSnapshots();
    renderizarKPIs(auditoriaAtual.kpis);
    preencherFiltroRodadas(auditoriaAtual.partidas_auditadas || []);
    renderizarTabelaPoisson();
    renderizarTabelaMonteCarlo();
  } catch (err) {
    console.error("Erro ao carregar histórico do modelo:", err);
    mostrarFeedback("Erro de comunicação ao carregar os dados.", "erro");
  }
}

async function salvarSnapshotAtual(rotuloCustomizado) {
  const btn = document.getElementById("btn-salvar-snapshot");
  btn.disabled = true;
  try {
    const resp = await fetch("/api/controle/snapshot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rotulo: rotuloCustomizado,
        forcar_novo: true,
      }),
    });
    const dados = await resp.json();
    if (!resp.ok) {
      mostrarFeedback(dados.erro || "Não foi possível salvar o snapshot.", "erro");
      return;
    }

    snapshotsDisponiveis = dados.snapshots_disponiveis || [];
    idSnapshotSelecionado = dados.id_snapshot_selecionado;
    auditoriaAtual = dados.auditoria;

    renderizarSeletorSnapshots();
    renderizarKPIs(auditoriaAtual.kpis);
    preencherFiltroRodadas(auditoriaAtual.partidas_auditadas || []);
    renderizarTabelaPoisson();
    renderizarTabelaMonteCarlo();

    mostrarFeedback(`Snapshot "${limparTravessoes(dados.snapshot_criado.rotulo)}" salvo com sucesso.`, "sucesso");
  } catch (err) {
    console.error("Erro ao salvar snapshot:", err);
    mostrarFeedback("Erro ao gravar novo snapshot.", "erro");
  } finally {
    btn.disabled = false;
  }
}

function sincronizarAlturaTopbar() {
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;
  const altura = Math.ceil(topbar.getBoundingClientRect().height);
  document.documentElement.style.setProperty("--topbar-height", `${altura}px`);
}

document.addEventListener("DOMContentLoaded", () => {
  sincronizarAlturaTopbar();
  const topbar = document.querySelector(".topbar");
  if (topbar && typeof ResizeObserver === "function") {
    new ResizeObserver(sincronizarAlturaTopbar).observe(topbar);
  }
  window.addEventListener("resize", sincronizarAlturaTopbar);

  carregarAuditoria();

  document.getElementById("select-snapshot").addEventListener("change", (e) => {
    carregarAuditoria(Number(e.target.value));
  });

  // Alternância de Abas
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tabAlvo = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const ativo = b.dataset.tab === tabAlvo;
        b.classList.toggle("active", ativo);
        b.setAttribute("aria-selected", String(ativo));
      });
      document.getElementById("tab-poisson").hidden = tabAlvo !== "poisson";
      document.getElementById("tab-montecarlo").hidden = tabAlvo !== "montecarlo";
    });
  });

  // Filtros de Status e Rodada
  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      filtroStatusAtivo = pill.dataset.status;
      document.querySelectorAll(".filter-pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.status === filtroStatusAtivo);
      });
      renderizarTabelaPoisson();
    });
  });

  document.getElementById("filtro-rodada").addEventListener("change", (e) => {
    filtroRodadaAtiva = e.target.value;
    renderizarTabelaPoisson();
  });

  // Modal de Salvar Snapshot
  const modal = document.getElementById("modal-snapshot");
  const inputRotulo = document.getElementById("input-rotulo-snapshot");

  document.getElementById("btn-salvar-snapshot").addEventListener("click", () => {
    inputRotulo.value = "";
    if (typeof modal.showModal === "function") {
      modal.showModal();
    } else {
      salvarSnapshotAtual("");
    }
  });

  document.getElementById("btn-cancelar-snapshot").addEventListener("click", () => {
    modal.close();
  });

  document.getElementById("form-snapshot").addEventListener("submit", (e) => {
    e.preventDefault();
    const rotulo = inputRotulo.value.trim();
    modal.close();
    salvarSnapshotAtual(rotulo);
  });

  // Alternância de tema Claro/Escuro
  document.getElementById("btn-tema").addEventListener("click", () => {
    const atual = document.documentElement.getAttribute("data-theme");
    if (atual === "dark") {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("tema_preditor_2026", "light");
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("tema_preditor_2026", "dark");
    }
  });
});
