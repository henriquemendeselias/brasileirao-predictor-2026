/**
 * Panorama Multi-Zonas — Rodada 38 (Brasileirão 2026).
 * Analisa combinações para Rebaixamento (Z4), Libertadores (G7 / G5) e Sul-Americana (G13).
 */

let estadoRodada38 = [];
let tabelaBasePorSigla = {};
let palpitesUrl = {};
let zonaAtiva = "z4";

const estadoAbas = {
  z4: { filtro: "TODOS", ordenacao: "matriz" },
  liberta7: { filtro: "TODOS", ordenacao: "matriz" },
  sula: { filtro: "TODOS", ordenacao: "poisson", mostrarTodos: false },
};

const CLUBES_META = {
  CAP: { nome: "Athletico-PR", sigla: "CAP" },
  BAH: { nome: "Bahia", sigla: "BAH" },
  SAN: { nome: "Santos", sigla: "SAN" },
  CAM: { nome: "Atlético-MG", sigla: "CAM" },
  RBB: { nome: "RB Bragantino", sigla: "RBB" },
  VAS: { nome: "Vasco", sigla: "VAS" },
  CFC: { nome: "Coritiba", sigla: "CFC" },
  VIT: { nome: "Vitória", sigla: "VIT" },
  COR: { nome: "Corinthians", sigla: "COR" },
  MIR: { nome: "Mirassol", sigla: "MIR" },
  BOT: { nome: "Botafogo", sigla: "BOT" },
  INT: { nome: "Internacional", sigla: "INT" },
  GRE: { nome: "Grêmio", sigla: "GRE" },
};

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

function formatarSaldo(sg) {
  const n = Number(sg);
  return n > 0 ? `+${n}` : String(n);
}

function compararClubesCBF(a, b) {
  if (b.pontos !== a.pontos) return b.pontos - a.pontos;
  if (b.vitorias !== a.vitorias) return b.vitorias - a.vitorias;
  if (b.saldo_gols !== a.saldo_gols) return b.saldo_gols - a.saldo_gols;
  if (b.gols_pro !== a.gols_pro) return b.gols_pro - a.gols_pro;
  if (a.cartoes_vermelhos !== b.cartoes_vermelhos) {
    return a.cartoes_vermelhos - b.cartoes_vermelhos;
  }
  if (a.cartoes_amarelos !== b.cartoes_amarelos) {
    return a.cartoes_amarelos - b.cartoes_amarelos;
  }
  return a.sigla.localeCompare(b.sigla);
}

function encontrarJogo38(sigla) {
  return estadoRodada38.find(
    (j) => j.sigla_mandante === sigla || j.sigla_visitante === sigla
  ) || null;
}

function obterProbsClube(jogo, sigla) {
  if (!jogo) return { V: 1 / 3, E: 1 / 3, D: 1 / 3 };
  if (jogo.realizado) {
    const gm = Number(jogo.gols_mandante);
    const gv = Number(jogo.gols_visitante);
    if (gm === gv) return { V: 0, E: 1, D: 0 };
    const venceu = jogo.sigla_mandante === sigla ? gm > gv : gv > gm;
    return venceu ? { V: 1, E: 0, D: 0 } : { V: 0, E: 0, D: 1 };
  }
  const pM = Number(jogo.prob_vitoria_mandante || 0) / 100;
  const pE = Number(jogo.prob_empate || 0) / 100;
  const pV = Number(jogo.prob_vitoria_visitante || 0) / 100;
  return jogo.sigla_mandante === sigla
    ? { V: pM, E: pE, D: pV }
    : { V: pV, E: pE, D: pM };
}

function obterPalpiteClube(jogo, sigla) {
  if (!jogo) return null;
  let gm = null;
  let gv = null;
  if (jogo.realizado) {
    gm = Number(jogo.gols_mandante);
    gv = Number(jogo.gols_visitante);
  } else {
    const par = palpitesUrl[Number(jogo.id_jogo_futuro)];
    if (!par) return null;
    gm = Number(par[0]);
    gv = Number(par[1]);
  }
  if (gm === gv) return "E";
  const ehMand = jogo.sigla_mandante === sigla;
  return (ehMand ? gm > gv : gv > gm) ? "V" : "D";
}

function resultadoBateComRegra(palpite, regra) {
  if (!palpite) return false;
  if (regra === "*") return true;
  if (regra === "E/D") return palpite === "E" || palpite === "D";
  return palpite === regra;
}

function aplicarClubeResultado(stats, sigla, res, golsVitoria = 1) {
  if (res === "V") {
    stats[sigla].pontos += 3;
    stats[sigla].vitorias += 1;
    stats[sigla].saldo_gols += golsVitoria;
    stats[sigla].gols_pro += golsVitoria;
  } else if (res === "E") {
    stats[sigla].pontos += 1;
  } else {
    stats[sigla].saldo_gols -= 1;
  }
}

function placarMinimoPara(jogo, siglaClube, resultado) {
  if (!jogo || jogo.realizado || jogo.id_jogo_futuro === null) return null;
  if (resultado === "*") return null;
  const resEfetivo = resultado === "E/D" ? "E" : resultado;
  let placar = [1, 1];
  if (resEfetivo === "V") {
    placar = jogo.sigla_mandante === siglaClube ? [1, 0] : [0, 1];
  } else if (resEfetivo === "D") {
    placar = jogo.sigla_mandante === siglaClube ? [0, 1] : [1, 0];
  }
  return { id: Number(jogo.id_jogo_futuro), gm: placar[0], gv: placar[1] };
}

function abrirCenarioNoSimulador(specs) {
  const mapa = {};
  specs.forEach(({ sigla, res }) => {
    const jogo = encontrarJogo38(sigla);
    const p = placarMinimoPara(jogo, sigla, res);
    if (p) {
      mapa[p.id] = `${p.id}:${p.gm}-${p.gv}`;
    }
  });
  const ids = Object.keys(mapa)
    .map(Number)
    .sort((a, b) => a - b)
    .map((id) => mapa[id]);
  if (ids.length > 0) {
    window.location.href = `/?p=${encodeURIComponent(ids.join(","))}`;
  } else {
    window.location.href = "/";
  }
}

function renderizarBadgeResultado(codigo) {
  if (codigo === "V") {
    return `<span class="pan-badge pan-badge-v"><span class="pan-text-full">Vitória</span><span class="pan-text-short">VIT</span></span>`;
  }
  if (codigo === "E") {
    return `<span class="pan-badge pan-badge-e"><span class="pan-text-full">Empate</span><span class="pan-text-short">EMP</span></span>`;
  }
  if (codigo === "D") {
    return `<span class="pan-badge pan-badge-d"><span class="pan-text-full">Derrota</span><span class="pan-text-short">DER</span></span>`;
  }
  if (codigo === "E/D") {
    return `<span class="pan-badge pan-badge-n"><span class="pan-text-full">Não vence</span><span class="pan-text-short">E/D</span></span>`;
  }
  return `<span class="pan-badge pan-badge-n"><span class="pan-text-full">Qualquer</span><span class="pan-text-short">—</span></span>`;
}

function renderizarBarraProb(prob, maxProb, toneClass) {
  const pctBarra = maxProb > 0 ? Math.max(2, Math.min(100, (prob / maxProb) * 100)) : 0;
  return `
    <div class="pan-prob-wrap">
      <span class="pan-prob-val">${prob.toFixed(1)}%</span>
      <span class="pan-prob-bar" aria-hidden="true">
        <span class="pan-prob-fill ${toneClass}" style="width:${pctBarra.toFixed(1)}%"></span>
      </span>
    </div>
  `;
}

function renderizarThClube(sigla, extraClass = "") {
  const nome = CLUBES_META[sigla]?.nome || sigla;
  return `
    <th class="pan-th-club ${extraClass}">
      <span class="pan-th-head">
        ${renderizarEscudoHTML(sigla, nome)}
        <span class="club-name-full">${nome}</span>
        <span class="club-name-short">${sigla}</span>
      </span>
    </th>
  `;
}

function renderizarStripCard(sigla, opts) {
  const st = tabelaBasePorSigla[sigla];
  const nome = CLUBES_META[sigla]?.nome || sigla;
  const jogo = encontrarJogo38(sigla);
  const adversario = jogo
    ? jogo.sigla_mandante === sigla
      ? `vs ${jogo.sigla_visitante} (C)`
      : `vs ${jogo.sigla_mandante} (F)`
    : "Rodada 38";
  const sinalSg = formatarSaldo(st.saldo_gols);

  return `
    <article class="pan-strip-item ${opts.accentClass || ""}">
      <div class="pan-strip-top">
        <div class="pan-strip-club">
          ${renderizarEscudoHTML(sigla, nome)}
          <div>
            <div class="pan-strip-name">${st.posicao}º ${nome}</div>
            <div class="pan-strip-meta">${st.pontos} pts · ${st.vitorias}V · SG ${sinalSg}</div>
          </div>
        </div>
        <div class="pan-strip-prob">
          <strong>${opts.probValor.toFixed(1)}%</strong>
          <span>${opts.probRotulo}</span>
        </div>
      </div>
      <div class="pan-strip-foot">
        <span>${adversario}</span>
        ${opts.tagExtra ? `<span class="pan-strip-tag">${opts.tagExtra}</span>` : `<span class="pan-strip-cards">CV ${st.cartoes_vermelhos} · CA ${st.cartoes_amarelos}</span>`}
      </div>
    </article>
  `;
}

/* ============================================================================
 * ABA 1 — REBAIXAMENTO (Z4: 17º E 18º)
 * ============================================================================ */

function avaliarRebaixadosZ4(resGreMir, resBot, resInt) {
  const st = {
    MIR: { ...tabelaBasePorSigla.MIR },
    GRE: { ...tabelaBasePorSigla.GRE },
    BOT: { ...tabelaBasePorSigla.BOT },
    INT: { ...tabelaBasePorSigla.INT },
  };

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
          ["Grêmio vence por 1 gol", `Empata SG (-8) e GP (42) → Cartões (MIR ${st.MIR.cartoes_amarelos} CA vs GRE ${st.GRE.cartoes_amarelos} CA)`],
        ],
        todosEnvolvidos: [fixo, "MIR", "GRE"],
      };
    }
  }

  if (resGreMir === "MIR_V") {
    aplicarClubeResultado(st, "MIR", "V");
    aplicarClubeResultado(st, "GRE", "D");
  } else if (resGreMir === "EMP") {
    aplicarClubeResultado(st, "MIR", "E");
    aplicarClubeResultado(st, "GRE", "E");
  } else {
    aplicarClubeResultado(st, "GRE", "V");
    aplicarClubeResultado(st, "MIR", "D");
  }
  aplicarClubeResultado(st, "BOT", resBot);
  aplicarClubeResultado(st, "INT", resInt);

  const ord = Object.values(st).sort(compararClubesCBF);
  const reb = [ord[2].sigla, ord[3].sigla];

  return {
    fixos: reb,
    disputadoSaldo: false,
    disputadoEntre: [],
    rotuloDisputa: "",
    tooltipTitulo: "",
    tooltipLinhas: [],
    todosEnvolvidos: reb,
  };
}

function montarHTMLAbaZ4() {
  const jogoGreMir = encontrarJogo38("GRE");
  const jogoBot = encontrarJogo38("BOT");
  const jogoInt = encontrarJogo38("INT");

  const probMir = obterProbsClube(jogoGreMir, "MIR");
  const probBot = obterProbsClube(jogoBot, "BOT");
  const probInt = obterProbsClube(jogoInt, "INT");

  const palMir = obterPalpiteClube(jogoGreMir, "MIR");
  const palBot = obterPalpiteClube(jogoBot, "BOT");
  const palInt = obterPalpiteClube(jogoInt, "INT");

  const estadosMirGre = [
    { key: "MIR_V", mir: "V", gre: "D", prob: probMir.V },
    { key: "EMP", mir: "E", gre: "E", prob: probMir.E },
    { key: "GRE_V", mir: "D", gre: "V", prob: probMir.D },
  ];
  const desfechos = ["V", "E", "D"];

  const linhas = [];
  const riscoPorClube = { MIR: 0, GRE: 0, BOT: 0, INT: 0 };

  estadosMirGre.forEach((mg) => {
    desfechos.forEach((bot) => {
      desfechos.forEach((intl) => {
        const res = avaliarRebaixadosZ4(mg.key, bot, intl);
        const prob = mg.prob * probBot[bot] * probInt[intl] * 100;
        res.fixos.forEach((s) => {
          riscoPorClube[s] += prob;
        });
        if (res.disputadoSaldo) {
          // Na simulação mínima (1x0), o 2º rebaixado é GRE
          riscoPorClube.GRE += prob;
        }
        linhas.push({
          mir: mg.mir,
          gre: mg.gre,
          bot,
          intl,
          prob,
          res,
          ativo: palMir === mg.mir && palBot === bot && palInt === intl,
        });
      });
    });
  });

  const stripHTML = ["MIR", "BOT", "INT", "GRE"]
    .map((s) =>
      renderizarStripCard(s, {
        accentClass: "is-zone-z4",
        probValor: riscoPorClube[s],
        probRotulo: "risco Z4",
        tagExtra: s === "MIR" || s === "GRE" ? "Confronto direto" : "",
      })
    )
    .join("");

  const agregadoDuplas = {};
  linhas.forEach((l) => {
    const chave = l.res.disputadoSaldo
      ? "A definir no saldo / cartões"
      : l.res.fixos
          .map((s) => CLUBES_META[s].nome)
          .sort((a, b) => a.localeCompare(b))
          .join(" + ");
    agregadoDuplas[chave] = (agregadoDuplas[chave] || 0) + l.prob;
  });

  const duplasHTML = Object.entries(agregadoDuplas)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([rotulo, p]) =>
        `<span class="pan-summary-chip"><span>${rotulo}</span><strong>${p.toFixed(1)}%</strong></span>`
    )
    .join("");

  const { filtro, ordenacao } = estadoAbas.z4;
  const filtradas =
    filtro === "TODOS"
      ? [...linhas]
      : linhas.filter((l) => l.res.todosEnvolvidos.includes(filtro));

  if (ordenacao === "poisson") {
    filtradas.sort((a, b) => b.prob - a.prob);
  }

  const maxProb = Math.max(...filtradas.map((l) => l.prob), 1);
  const probFiltrada = filtradas.reduce((acc, l) => acc + l.prob, 0);
  const subtitulo =
    filtro === "TODOS"
      ? "27 cenários combinatórios · 2 vagas abertas (17º e 18º) *"
      : `${CLUBES_META[filtro].nome} cai em ${filtradas.length} de 27 cenários (${probFiltrada.toFixed(1)}% Poisson) *`;

  const tbodyHTML = filtradas
    .map((l, idx) => {
      const fixosHTML = l.res.fixos
        .map(
          (s) => `
          <span class="pan-outcome-club">
            ${renderizarEscudoHTML(s, CLUBES_META[s].nome)}
            <span class="club-name-full">${CLUBES_META[s].nome}</span>
            <span class="club-name-short">${s}</span>
          </span>
        `
        )
        .join(`<span class="pan-club-sep">+</span>`);

      const escudosDisp = (l.res.disputadoEntre || [])
        .map((s) => renderizarEscudoHTML(s, CLUBES_META[s].nome))
        .join("");

      const tooltipLinhas = (l.res.tooltipLinhas || [])
        .map(([k, v]) => `<div class="mc-tooltip-row"><span>${k}</span><strong>${v}</strong></div>`)
        .join("");

      const disputaHTML = l.res.disputadoSaldo
        ? `
          <span class="pan-club-sep">+</span>
          <span class="smart-cell-wrap pan-tie-wrap">
            <span class="pan-outcome-club">
              ${escudosDisp}
              <span class="club-name-full">${l.res.rotuloDisputa}</span>
              <span class="club-name-short">${l.res.disputadoEntre.join("/")}</span>
              <span class="pan-tie-tag">saldo/cartões</span>
            </span>
            <div class="mc-tooltip">
              <div class="mc-tooltip-title">${l.res.tooltipTitulo}</div>
              ${tooltipLinhas}
            </div>
          </span>
        `
        : "";

      const payloadSpecs = JSON.stringify([
        { sigla: "MIR", res: l.mir },
        { sigla: "BOT", res: l.bot },
        { sigla: "INT", res: l.intl },
      ]).replace(/"/g, "&quot;");

      return `
        <tr class="pan-clickable-row ${l.ativo ? "is-row-active" : ""}" data-specs="${payloadSpecs}" data-row-idx="${idx}">
          <td class="pan-cell-direct-l">${renderizarBadgeResultado(l.mir)}</td>
          <td class="pan-cell-direct-r">${renderizarBadgeResultado(l.gre)}</td>
          <td>${renderizarBadgeResultado(l.bot)}</td>
          <td>${renderizarBadgeResultado(l.intl)}</td>
          <td class="pan-cell-prob">${renderizarBarraProb(l.prob, maxProb, "fill-z4")}</td>
          <td class="pan-cell-result">
            <div class="pan-result-line">${fixosHTML}${disputaHTML}</div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <section class="left-panel">
      <div class="panel-header">
        <div class="title-group">
          <h2>Luta contra o Z4 (17º e 18º)</h2>
          <span class="mode-status-text mode-chip">${subtitulo}</span>
        </div>
        <div class="pan-toolbar">
          <div class="filter-pills" role="group" aria-label="Filtrar rebaixamento por clube">
            ${["TODOS", "MIR", "GRE", "BOT", "INT"]
              .map((c) => {
                const label = c === "TODOS" ? "Todos (27)" : CLUBES_META[c].nome;
                return `<button type="button" class="filter-pill ${filtro === c ? "active" : ""}" data-tab-action="z4-filtro" data-val="${c}">${label}</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="filter-pill ${ordenacao === "poisson" ? "active" : ""}" data-tab-action="z4-ordem">
            ${ordenacao === "poisson" ? "Ordenar: Mais Prováveis" : "Ordenar: Matriz"}
          </button>
        </div>
      </div>

      <div class="pan-strip-bar pan-strip-4">${stripHTML}</div>
      <div class="pan-summary-bar"><span class="pan-summary-label">Duplas mais prováveis:</span>${duplasHTML}</div>

      <div class="table-wrapper">
        <table class="standings-table pan-table">
          <thead>
            <tr>
              ${renderizarThClube("MIR", "pan-th-direct-l")}
              ${renderizarThClube("GRE", "pan-th-direct-r")}
              ${renderizarThClube("BOT")}
              ${renderizarThClube("INT")}
              <th class="pan-th-prob">Poisson</th>
              <th class="pan-th-result">Rebaixados (17º e 18º)</th>
            </tr>
          </thead>
          <tbody>${tbodyHTML}</tbody>
        </table>
      </div>

      <div class="legend-footer pan-legend-footer">
        <div class="legend-item">${renderizarBadgeResultado("V")} Vitória</div>
        <div class="legend-item">${renderizarBadgeResultado("E")} Empate</div>
        <div class="legend-item">${renderizarBadgeResultado("D")} Derrota</div>
        <div class="legend-item pan-legend-note">
          <strong>Confronto direto:</strong> Grêmio x Mirassol define resultados espelhados. Se o Grêmio vencer por <strong>2+ gols</strong>, derruba o Mirassol no SG; por <strong>1 gol</strong>, empatam em SG (-8) e GP (42) e decide nos cartões (MIR 10 CV / 95 CA vs GRE 10 CV / 96 CA).
        </div>
        <div class="legend-item pan-legend-note">
          <strong>*</strong> Remo (19º) e Chapecoense (20º) já estão matematicamente rebaixados. O Corinthians (14º, 44 pts, SG 0) só cairia com reversão improvável de 8+ gols de saldo.
        </div>
      </div>
    </section>
  `;
}

/* ============================================================================
 * ABA 2 — LIBERTADORES (G7: 7ª VAGA E G5 DIRETO)
 * ============================================================================ */

function avaliarProbRegra(probs, regra) {
  if (regra === "*") return 1.0;
  if (regra === "E/D") return probs.E + probs.D;
  return probs[regra];
}

function montarHTMLAbaLiberta() {
  // Parte A: 7ª vaga (SAN, CAM, RBB, VAS)
  const jSan = encontrarJogo38("SAN");
  const jCam = encontrarJogo38("CAM");
  const jRbb = encontrarJogo38("RBB");
  const jVas = encontrarJogo38("VAS");

  const pSan = obterProbsClube(jSan, "SAN");
  const pCam = obterProbsClube(jCam, "CAM");
  const pRbb = obterProbsClube(jRbb, "RBB");
  const pVas = obterProbsClube(jVas, "VAS");

  const palSan = obterPalpiteClube(jSan, "SAN");
  const palCam = obterPalpiteClube(jCam, "CAM");
  const palRbb = obterPalpiteClube(jRbb, "RBB");
  const palVas = obterPalpiteClube(jVas, "VAS");

  const regrasG7 = [
    { san: "V", cam: "*", rbb: "*", vas: "*", vencedor: "SAN", nota: "56 pts" },
    { san: "E", cam: "V", rbb: "*", vas: "*", vencedor: "CAM", nota: "55 pts" },
    { san: "E", cam: "E/D", rbb: "*", vas: "*", vencedor: "SAN", nota: "54 pts" },
    { san: "D", cam: "V", rbb: "*", vas: "*", vencedor: "CAM", nota: "55 pts" },
    { san: "D", cam: "E", rbb: "V", vas: "*", vencedor: "RBB", nota: "53 pts, 15V (SG +5)" },
    { san: "D", cam: "E", rbb: "E/D", vas: "V", vencedor: "VAS", nota: "53 pts, 15V" },
    { san: "D", cam: "E", rbb: "E/D", vas: "E/D", vencedor: "CAM", nota: "53 pts, SG +2 vs ≤ 0" },
    { san: "D", cam: "D", rbb: "V", vas: "*", vencedor: "RBB", nota: "53 pts, 15V (SG +5)" },
    { san: "D", cam: "D", rbb: "E/D", vas: "V", vencedor: "VAS", nota: "53 pts, 15V" },
    { san: "D", cam: "D", rbb: "E/D", vas: "E/D", vencedor: "SAN", nota: "53 pts vs 52 CAM" },
  ];

  const probPorVencedor = { SAN: 0, CAM: 0, RBB: 0, VAS: 0 };
  const cenariosG7 = regrasG7.map((r) => {
    const prob =
      avaliarProbRegra(pSan, r.san) *
      avaliarProbRegra(pCam, r.cam) *
      avaliarProbRegra(pRbb, r.rbb) *
      avaliarProbRegra(pVas, r.vas) *
      100;
    probPorVencedor[r.vencedor] += prob;

    const ativo =
      resultadoBateComRegra(palSan, r.san) &&
      resultadoBateComRegra(palCam, r.cam) &&
      resultadoBateComRegra(palRbb, r.rbb) &&
      resultadoBateComRegra(palVas, r.vas);

    return { ...r, prob, ativo };
  });

  const strip7HTML = ["SAN", "CAM", "RBB", "VAS"]
    .map((s) =>
      renderizarStripCard(s, {
        accentClass: "is-zone-liberta",
        probValor: probPorVencedor[s],
        probRotulo: "vaga no G7",
      })
    )
    .join("");

  const { filtro, ordenacao } = estadoAbas.liberta7;
  const filtradosG7 =
    filtro === "TODOS"
      ? [...cenariosG7]
      : cenariosG7.filter((c) => c.vencedor === filtro);

  if (ordenacao === "poisson") {
    filtradosG7.sort((a, b) => b.prob - a.prob);
  }

  const maxProbG7 = Math.max(...filtradosG7.map((c) => c.prob), 1);

  const rowsG7HTML = filtradosG7
    .map((c) => {
      const specs = [
        { sigla: "SAN", res: c.san },
        { sigla: "CAM", res: c.cam },
        { sigla: "RBB", res: c.rbb },
        { sigla: "VAS", res: c.vas },
      ];
      const payloadSpecs = JSON.stringify(specs).replace(/"/g, "&quot;");
      return `
        <tr class="pan-clickable-row ${c.ativo ? "is-row-active" : ""}" data-specs="${payloadSpecs}">
          <td>${renderizarBadgeResultado(c.san)}</td>
          <td>${renderizarBadgeResultado(c.cam)}</td>
          <td>${renderizarBadgeResultado(c.rbb)}</td>
          <td>${renderizarBadgeResultado(c.vas)}</td>
          <td class="pan-cell-prob">${renderizarBarraProb(c.prob, maxProbG7, "fill-liberta")}</td>
          <td class="pan-cell-result">
            <div class="pan-result-line">
              <span class="pan-outcome-club">
                ${renderizarEscudoHTML(c.vencedor, CLUBES_META[c.vencedor].nome)}
                <span class="club-name-full">${CLUBES_META[c.vencedor].nome}</span>
                <span class="club-name-short">${c.vencedor}</span>
              </span>
              <span class="pan-note-muted">${c.nota}</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  const resumoG7HTML = ["SAN", "CAM", "RBB", "VAS"]
    .sort((a, b) => probPorVencedor[b] - probPorVencedor[a])
    .map(
      (s) =>
        `<span class="pan-summary-chip"><span>${CLUBES_META[s].nome}</span><strong>${probPorVencedor[s].toFixed(1)}%</strong></span>`
    )
    .join("");

  // Parte B: G5 Direto (CAP x BAH)
  const jCap = encontrarJogo38("CAP");
  const jBah = encontrarJogo38("BAH");
  const pCap = obterProbsClube(jCap, "CAP");
  const pBah = obterProbsClube(jBah, "BAH");
  const palCap = obterPalpiteClube(jCap, "CAP");
  const palBah = obterPalpiteClube(jBah, "BAH");

  const desfechos = ["V", "E", "D"];
  const cenariosG5 = [];
  const probG5PorClube = { CAP: 0, BAH: 0 };

  desfechos.forEach((capRes) => {
    desfechos.forEach((bahRes) => {
      const st = {
        CAP: { ...tabelaBasePorSigla.CAP },
        BAH: { ...tabelaBasePorSigla.BAH },
      };
      aplicarClubeResultado(st, "CAP", capRes);
      aplicarClubeResultado(st, "BAH", bahRes);
      const ord = [st.CAP, st.BAH].sort(compararClubesCBF);
      const quinto = ord[0].sigla;
      const sexto = ord[1].sigla;
      const prob = pCap[capRes] * pBah[bahRes] * 100;
      probG5PorClube[quinto] += prob;

      cenariosG5.push({
        cap: capRes,
        bah: bahRes,
        quinto,
        sexto,
        ptsQuinto: st[quinto].pontos,
        prob,
        ativo: palCap === capRes && palBah === bahRes,
      });
    });
  });

  const maxProbG5 = Math.max(...cenariosG5.map((c) => c.prob), 1);
  const rowsG5HTML = cenariosG5
    .map((c) => {
      const payloadSpecs = JSON.stringify([
        { sigla: "CAP", res: c.cap },
        { sigla: "BAH", res: c.bah },
      ]).replace(/"/g, "&quot;");
      return `
        <tr class="pan-clickable-row ${c.ativo ? "is-row-active" : ""}" data-specs="${payloadSpecs}">
          <td>${renderizarBadgeResultado(c.cap)}</td>
          <td>${renderizarBadgeResultado(c.bah)}</td>
          <td class="pan-cell-prob">${renderizarBarraProb(c.prob, maxProbG5, "fill-liberta")}</td>
          <td class="pan-cell-result">
            <div class="pan-result-line">
              <span class="pan-outcome-club">
                ${renderizarEscudoHTML(c.quinto, CLUBES_META[c.quinto].nome)}
                <span class="club-name-full">${CLUBES_META[c.quinto].nome} (5º)</span>
                <span class="club-name-short">${c.quinto} 5º</span>
              </span>
              <span class="pan-note-muted">${c.ptsQuinto} pts · ${CLUBES_META[c.sexto].sigla} vai à Pré</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <section class="left-panel">
      <div class="panel-header">
        <div class="title-group">
          <h2>Última vaga no G7 (7º lugar · Pré-Libertadores)</h2>
          <span class="mode-status-text mode-chip">10 cenários condensados · 100% do espaço amostral</span>
        </div>
        <div class="pan-toolbar">
          <div class="filter-pills" role="group" aria-label="Filtrar G7 por clube">
            ${["TODOS", "SAN", "CAM", "RBB", "VAS"]
              .map((c) => {
                const label = c === "TODOS" ? "Todos (10)" : CLUBES_META[c].nome;
                return `<button type="button" class="filter-pill ${filtro === c ? "active" : ""}" data-tab-action="lib7-filtro" data-val="${c}">${label}</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="filter-pill ${ordenacao === "poisson" ? "active" : ""}" data-tab-action="lib7-ordem">
            ${ordenacao === "poisson" ? "Ordenar: Mais Prováveis" : "Ordenar: Matriz"}
          </button>
        </div>
      </div>

      <div class="pan-strip-bar pan-strip-4">${strip7HTML}</div>
      <div class="pan-summary-bar"><span class="pan-summary-label">Chance de 7º lugar:</span>${resumoG7HTML}</div>

      <div class="table-wrapper">
        <table class="standings-table pan-table">
          <thead>
            <tr>
              ${renderizarThClube("SAN")}
              ${renderizarThClube("CAM")}
              ${renderizarThClube("RBB")}
              ${renderizarThClube("VAS")}
              <th class="pan-th-prob">Poisson</th>
              <th class="pan-th-result">Classificado (7º lugar)</th>
            </tr>
          </thead>
          <tbody>${rowsG7HTML}</tbody>
        </table>
      </div>
    </section>

    <section class="left-panel">
      <div class="panel-header">
        <div class="title-group">
          <h2>Vaga direta no G5 (5º lugar · Fase de Grupos)</h2>
          <span class="mode-status-text mode-chip">Athletico-PR (${probG5PorClube.CAP.toFixed(1)}%) vs Bahia (${probG5PorClube.BAH.toFixed(1)}%)</span>
        </div>
      </div>

      <div class="pan-strip-bar pan-strip-2">
        ${renderizarStripCard("CAP", {
          accentClass: "is-zone-liberta",
          probValor: probG5PorClube.CAP,
          probRotulo: "5º direto",
          tagExtra: "Vantagem no nº de vitórias (16 vs 15)",
        })}
        ${renderizarStripCard("BAH", {
          accentClass: "is-zone-preliberta",
          probValor: probG5PorClube.BAH,
          probRotulo: "5º direto",
          tagExtra: "Precisa vencer e torcer por tropeço do CAP",
        })}
      </div>

      <div class="table-wrapper">
        <table class="standings-table pan-table">
          <thead>
            <tr>
              ${renderizarThClube("CAP")}
              ${renderizarThClube("BAH")}
              <th class="pan-th-prob">Poisson</th>
              <th class="pan-th-result">5º colocado (Fase de Grupos)</th>
            </tr>
          </thead>
          <tbody>${rowsG5HTML}</tbody>
        </table>
      </div>
    </section>
  `;
}

/* ============================================================================
 * ABA 3 — SUL-AMERICANA (G13: 243 COMBINAÇÕES PARA 12º E 13º)
 * ============================================================================ */

function montarHTMLAbaSula() {
  const clubesSula = ["CFC", "VIT", "COR", "MIR", "BOT"];
  const jogos = {
    CFC: encontrarJogo38("CFC"),
    VIT: encontrarJogo38("VIT"),
    COR: encontrarJogo38("COR"),
    MIR: encontrarJogo38("MIR"),
    BOT: encontrarJogo38("BOT"),
  };
  const probs = {
    CFC: obterProbsClube(jogos.CFC, "CFC"),
    VIT: obterProbsClube(jogos.VIT, "VIT"),
    COR: obterProbsClube(jogos.COR, "COR"),
    MIR: obterProbsClube(jogos.MIR, "MIR"),
    BOT: obterProbsClube(jogos.BOT, "BOT"),
  };
  const pals = {
    CFC: obterPalpiteClube(jogos.CFC, "CFC"),
    VIT: obterPalpiteClube(jogos.VIT, "VIT"),
    COR: obterPalpiteClube(jogos.COR, "COR"),
    MIR: obterPalpiteClube(jogos.MIR, "MIR"),
    BOT: obterPalpiteClube(jogos.BOT, "BOT"),
  };

  const desfechos = ["V", "E", "D"];
  const linhas = [];
  const probSulaPorClube = { CFC: 0, VIT: 0, COR: 0, MIR: 0, BOT: 0 };
  const agregadoDuplas = {};

  desfechos.forEach((cfc) => {
    desfechos.forEach((vit) => {
      desfechos.forEach((cor) => {
        desfechos.forEach((mir) => {
          desfechos.forEach((bot) => {
            const st = {
              CFC: { ...tabelaBasePorSigla.CFC },
              VIT: { ...tabelaBasePorSigla.VIT },
              COR: { ...tabelaBasePorSigla.COR },
              MIR: { ...tabelaBasePorSigla.MIR },
              BOT: { ...tabelaBasePorSigla.BOT },
            };
            aplicarClubeResultado(st, "CFC", cfc);
            aplicarClubeResultado(st, "VIT", vit);
            aplicarClubeResultado(st, "COR", cor);
            aplicarClubeResultado(st, "MIR", mir);
            aplicarClubeResultado(st, "BOT", bot);

            const ord = Object.values(st).sort(compararClubesCBF);
            const classificados = [ord[0].sigla, ord[1].sigla];
            const prob =
              probs.CFC[cfc] *
              probs.VIT[vit] *
              probs.COR[cor] *
              probs.MIR[mir] *
              probs.BOT[bot] *
              100;

            classificados.forEach((s) => {
              probSulaPorClube[s] += prob;
            });

            const chaveDupla = classificados
              .map((s) => CLUBES_META[s].nome)
              .sort((a, b) => a.localeCompare(b))
              .join(" + ");
            agregadoDuplas[chaveDupla] = (agregadoDuplas[chaveDupla] || 0) + prob;

            const ativo =
              pals.CFC === cfc &&
              pals.VIT === vit &&
              pals.COR === cor &&
              pals.MIR === mir &&
              pals.BOT === bot;

            linhas.push({
              cfc,
              vit,
              cor,
              mir,
              bot,
              classificados,
              prob,
              ativo,
            });
          });
        });
      });
    });
  });

  const stripHTML = clubesSula
    .map((s) =>
      renderizarStripCard(s, {
        accentClass: "is-zone-sula",
        probValor: probSulaPorClube[s],
        probRotulo: "Sul-Americana",
      })
    )
    .join("");

  const topDuplasHTML = Object.entries(agregadoDuplas)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(
      ([rotulo, p]) =>
        `<span class="pan-summary-chip"><span>${rotulo}</span><strong>${p.toFixed(1)}%</strong></span>`
    )
    .join("");

  const { filtro, ordenacao, mostrarTodos } = estadoAbas.sula;
  const filtradas =
    filtro === "TODOS"
      ? [...linhas]
      : linhas.filter((l) => l.classificados.includes(filtro));

  if (ordenacao === "poisson") {
    filtradas.sort((a, b) => b.prob - a.prob);
  }

  const limitePadrao = 25;
  const visiveis = mostrarTodos ? filtradas : filtradas.slice(0, limitePadrao);
  const maxProb = Math.max(...visiveis.map((l) => l.prob), 1);
  const probFiltrada = filtradas.reduce((acc, l) => acc + l.prob, 0);

  const subtitulo =
    filtro === "TODOS"
      ? `243 cenários combinatórios · 2 vagas abertas (até 13º) *`
      : `${CLUBES_META[filtro].nome} vai à Sula em ${filtradas.length} de 243 cenários (${probFiltrada.toFixed(1)}% Poisson)`;

  const rowsHTML = visiveis
    .map((l) => {
      const specs = [
        { sigla: "CFC", res: l.cfc },
        { sigla: "VIT", res: l.vit },
        { sigla: "COR", res: l.cor },
        { sigla: "MIR", res: l.mir },
        { sigla: "BOT", res: l.bot },
      ];
      const payloadSpecs = JSON.stringify(specs).replace(/"/g, "&quot;");
      const classifHTML = l.classificados
        .map(
          (s) => `
          <span class="pan-outcome-club">
            ${renderizarEscudoHTML(s, CLUBES_META[s].nome)}
            <span class="club-name-full">${CLUBES_META[s].nome}</span>
            <span class="club-name-short">${s}</span>
          </span>
        `
        )
        .join(`<span class="pan-club-sep">+</span>`);

      return `
        <tr class="pan-clickable-row ${l.ativo ? "is-row-active" : ""}" data-specs="${payloadSpecs}">
          <td>${renderizarBadgeResultado(l.cfc)}</td>
          <td>${renderizarBadgeResultado(l.vit)}</td>
          <td>${renderizarBadgeResultado(l.cor)}</td>
          <td>${renderizarBadgeResultado(l.mir)}</td>
          <td>${renderizarBadgeResultado(l.bot)}</td>
          <td class="pan-cell-prob">${renderizarBarraProb(l.prob, maxProb, "fill-sula")}</td>
          <td class="pan-cell-result"><div class="pan-result-line">${classifHTML}</div></td>
        </tr>
      `;
    })
    .join("");

  const loadMoreHTML =
    filtradas.length > limitePadrao
      ? `
        <div class="pan-load-more">
          <span>Mostrando ${visiveis.length} de ${filtradas.length} cenários</span>
          <button type="button" class="btn btn-outline btn-sm" data-tab-action="sula-expand">
            ${mostrarTodos ? "Mostrar Top 25" : `Ver todos os ${filtradas.length} cenários`}
          </button>
        </div>
      `
      : "";

  return `
    <section class="left-panel">
      <div class="panel-header">
        <div class="title-group">
          <h2>Disputa pela Sul-Americana (vagas finais até 13º)</h2>
          <span class="mode-status-text mode-chip">${subtitulo}</span>
        </div>
        <div class="pan-toolbar">
          <div class="filter-pills" role="group" aria-label="Filtrar Sul-Americana por clube">
            ${["TODOS", ...clubesSula]
              .map((c) => {
                const label = c === "TODOS" ? "Todos (243)" : CLUBES_META[c].nome;
                return `<button type="button" class="filter-pill ${filtro === c ? "active" : ""}" data-tab-action="sula-filtro" data-val="${c}">${label}</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="filter-pill ${ordenacao === "poisson" ? "active" : ""}" data-tab-action="sula-ordem">
            ${ordenacao === "poisson" ? "Ordenar: Mais Prováveis" : "Ordenar: Matriz"}
          </button>
        </div>
      </div>

      <div class="pan-strip-bar pan-strip-5">${stripHTML}</div>
      <div class="pan-summary-bar"><span class="pan-summary-label">Top duplas na Sula:</span>${topDuplasHTML}</div>

      <div class="table-wrapper">
        <table class="standings-table pan-table">
          <thead>
            <tr>
              ${renderizarThClube("CFC")}
              ${renderizarThClube("VIT")}
              ${renderizarThClube("COR")}
              ${renderizarThClube("MIR")}
              ${renderizarThClube("BOT")}
              <th class="pan-th-prob">Poisson</th>
              <th class="pan-th-result">Vagas na Sul-Americana</th>
            </tr>
          </thead>
          <tbody>${rowsHTML}</tbody>
        </table>
      </div>
      ${loadMoreHTML}
      <div class="legend-footer pan-legend-footer">
        <div class="legend-item pan-legend-note">
          <strong>*</strong> São Paulo (11º, 48 pts) já está garantido até o 12º lugar. Caso o Coritiba vença e o São Paulo perca, o Coritiba assume o 11º lugar (ainda na Sul-Americana) e o 2º colocado deste grupo fica com a 13ª vaga.
        </div>
      </div>
    </section>
  `;
}

/* ============================================================================
 * ORQUESTRAÇÃO E EVENTOS
 * ============================================================================ */

function sincronizarZonaNaURL(zona) {
  const url = new URL(window.location.href);
  url.searchParams.set("zona", zona);
  window.history.replaceState(null, "", url.toString());
}

function renderizarZonaAtiva() {
  document.querySelectorAll(".zone-tab").forEach((btn) => {
    const ativo = btn.dataset.zona === zonaAtiva;
    btn.classList.toggle("is-active", ativo);
    btn.setAttribute("aria-selected", String(ativo));
  });

  const container = document.getElementById("panorama-conteudo");
  if (!container) return;

  if (zonaAtiva === "liberta") {
    container.innerHTML = montarHTMLAbaLiberta();
  } else if (zonaAtiva === "sula") {
    container.innerHTML = montarHTMLAbaSula();
  } else {
    container.innerHTML = montarHTMLAbaZ4();
  }
}

function restaurarEstadoInicialDaURL() {
  const params = new URLSearchParams(window.location.search);
  const zonaParam = params.get("zona");
  if (zonaParam === "liberta" || zonaParam === "sula" || zonaParam === "z4") {
    zonaAtiva = zonaParam;
  }

  const pRaw = params.get("p");
  if (pRaw) {
    pRaw.split(",").forEach((par) => {
      const m = par.trim().match(/^(\d+):(\d+)-(\d+)$/);
      if (!m) return;
      palpitesUrl[Number(m[1])] = [Number(m[2]), Number(m[3])];
    });
  }
}

async function inicializarPanorama() {
  restaurarEstadoInicialDaURL();
  const container = document.getElementById("panorama-conteudo");

  try {
    const resp = await fetch("/api/estado");
    const dados = await resp.json();
    estadoRodada38 = (dados.rodadas && dados.rodadas["38"]) || [];
    tabelaBasePorSigla = {};
    (dados.tabela || []).forEach((item) => {
      tabelaBasePorSigla[item.sigla] = {
        posicao: Number(item.posicao),
        sigla: item.sigla,
        clube: item.clube,
        pontos: Number(item.pontos),
        vitorias: Number(item.vitorias),
        saldo_gols: Number(item.saldo_gols),
        gols_pro: Number(item.gols_pro),
        cartoes_vermelhos: Number(item.cartoes_vermelhos ?? 0),
        cartoes_amarelos: Number(item.cartoes_amarelos ?? 0),
      };
    });
    renderizarZonaAtiva();
  } catch (err) {
    console.error("Erro ao carregar panorama:", err);
    if (container) {
      container.innerHTML = `
        <section class="left-panel pan-loading-card">
          <p>Não foi possível carregar os cenários da 38ª rodada. Recarregue a página para tentar novamente.</p>
        </section>
      `;
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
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

  document.querySelectorAll(".zone-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      zonaAtiva = btn.dataset.zona || "z4";
      sincronizarZonaNaURL(zonaAtiva);
      renderizarZonaAtiva();
    });
  });

  const conteudo = document.getElementById("panorama-conteudo");
  if (conteudo) {
    conteudo.addEventListener("click", (e) => {
      const btnAcao = e.target.closest("[data-tab-action]");
      if (btnAcao) {
        const acao = btnAcao.dataset.tabAction;
        if (acao === "z4-filtro") {
          estadoAbas.z4.filtro = btnAcao.dataset.val || "TODOS";
        } else if (acao === "z4-ordem") {
          estadoAbas.z4.ordenacao = estadoAbas.z4.ordenacao === "matriz" ? "poisson" : "matriz";
        } else if (acao === "lib7-filtro") {
          estadoAbas.liberta7.filtro = btnAcao.dataset.val || "TODOS";
        } else if (acao === "lib7-ordem") {
          estadoAbas.liberta7.ordenacao =
            estadoAbas.liberta7.ordenacao === "matriz" ? "poisson" : "matriz";
        } else if (acao === "sula-filtro") {
          estadoAbas.sula.filtro = btnAcao.dataset.val || "TODOS";
          estadoAbas.sula.mostrarTodos = false;
        } else if (acao === "sula-ordem") {
          estadoAbas.sula.ordenacao =
            estadoAbas.sula.ordenacao === "poisson" ? "matriz" : "poisson";
        } else if (acao === "sula-expand") {
          estadoAbas.sula.mostrarTodos = !estadoAbas.sula.mostrarTodos;
        }
        renderizarZonaAtiva();
        return;
      }

      const alvoTooltip = e.target.closest(".smart-cell-wrap");
      if (alvoTooltip) {
        document.querySelectorAll(".tooltip-open").forEach((el) => {
          if (el !== alvoTooltip) el.classList.remove("tooltip-open");
        });
        alvoTooltip.classList.toggle("tooltip-open");
        return;
      }

      const tr = e.target.closest("tr.pan-clickable-row");
      if (tr && tr.dataset.specs) {
        try {
          const specs = JSON.parse(tr.dataset.specs);
          abrirCenarioNoSimulador(specs);
        } catch (err) {
          console.error("Erro ao abrir cenário:", err);
        }
      }
    });
  }

  inicializarPanorama();
});
