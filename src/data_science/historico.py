"""
Motor de Versionamento de Snapshots e Backtesting (Auditoria Histórica).

Responsabilidades:
1. Congelar fotografias imutáveis (Snapshots) do estado do modelo antes da entrada
   de novos resultados em `BRA.csv`:
   - Previsões da Distribuição de Poisson para todos os jogos pendentes
     (lambdas, placar mais provável, probabilidades 1X2 e tendência favorita).
   - Projeções das 50.000 simulações de Monte Carlo para os 20 clubes
     (posição mais provável, probabilidades de Título/G6/Sul-Americana/Z4 e
     maior probabilidade da Coluna Inteligente).
2. Persistir o histórico em `data/processed/historico_snapshots.json` sem apagar
   snapshots anteriores.
3. Auditar automaticamente um snapshot passado contra a base oficial atual,
   calculando taxa de acerto de desfecho (1X2), placares exatos cravados e
   variação (delta) das probabilidades de Monte Carlo para cada clube.
"""

from datetime import datetime
import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from src.data_science.monte_carlo import (
    N_SIMULACOES_DEFAULT,
    definir_coluna_inteligente,
    executar_simulacao_monte_carlo,
)
from src.data_science.poisson import prever_todos_jogos_restantes


ROOT_DIR = Path(__file__).resolve().parents[2]
SNAPSHOTS_PATH = ROOT_DIR / "data" / "processed" / "historico_snapshots.json"


def _serializar_metricas(metricas_liga: Dict[str, Any]) -> Dict[str, Any]:
    """Converte métricas da liga para tipos nativos Python serializáveis em JSON."""
    saida: Dict[str, Any] = {}
    for chave, valor in metricas_liga.items():
        if isinstance(valor, (np.integer, int)):
            saida[chave] = int(valor)
        elif isinstance(valor, (np.floating, float)):
            saida[chave] = float(valor)
        else:
            saida[chave] = valor
    return saida


def _extrair_tendencia_1x2(
    prob_mandante: float, prob_empate: float, prob_visitante: float
) -> Tuple[str, str, float]:
    """Retorna (codigo_1x2, rotulo_pt, maior_prob) da maior probabilidade 1X2."""
    opcoes = [
        (float(prob_mandante), "H", "Mandante"),
        (float(prob_empate), "D", "Empate"),
        (float(prob_visitante), "A", "Visitante"),
    ]
    maior_prob, codigo, rotulo = max(opcoes, key=lambda item: item[0])
    return codigo, rotulo, round(maior_prob, 2)


def _desfecho_por_placar(gols_mandante: int, gols_visitante: int) -> str:
    """Retorna 'H', 'D' ou 'A' a partir de um placar."""
    if gols_mandante > gols_visitante:
        return "H"
    if gols_mandante < gols_visitante:
        return "A"
    return "D"


def _calcular_metricas_calibracao_jogo(
    prob_mandante: float,
    prob_empate: float,
    prob_visitante: float,
    desfecho_real: str,
) -> Dict[str, float]:
    """
    Calcula métricas estritamente próprias de calibração probabilística:
    - Brier Score multiclasse (0 a 2; menor é melhor; baseline uniforme = 2/3)
    - Ranked Probability Score / RPS (0 a 1; menor é melhor; baseline uniforme = 2/9)
    - Log-Loss / Entropia Cruzada (menor é melhor; baseline uniforme = ln(3))
    - Brier Skill Score (%) relativo ao baseline uniforme
    """
    soma = max(float(prob_mandante) + float(prob_empate) + float(prob_visitante), 1e-9)
    p_h = float(prob_mandante) / soma
    p_d = float(prob_empate) / soma
    p_a = float(prob_visitante) / soma

    y_h = 1.0 if desfecho_real == "H" else 0.0
    y_d = 1.0 if desfecho_real == "D" else 0.0
    y_a = 1.0 if desfecho_real == "A" else 0.0

    brier_score = ((p_h - y_h) ** 2) + ((p_d - y_d) ** 2) + ((p_a - y_a) ** 2)
    rps = 0.5 * (((p_h - y_h) ** 2) + (((p_h + p_d) - (y_h + y_d)) ** 2))

    prob_real = p_h if desfecho_real == "H" else (p_d if desfecho_real == "D" else p_a)
    log_loss = -math.log(max(prob_real, 1e-6))
    brier_skill_jogo = (1.0 - (brier_score / (2.0 / 3.0))) * 100.0

    return {
        "brier_score": round(brier_score, 4),
        "rps": round(rps, 4),
        "log_loss": round(log_loss, 4),
        "brier_skill_jogo": round(brier_skill_jogo, 1),
    }


def _calcular_maior_prob_zona(
    prob_titulo: float,
    prob_libertadores: float,
    prob_sulamericana: float,
    prob_permanencia: float,
    prob_rebaixamento: float,
) -> Tuple[str, float]:
    """
    Identifica a faixa de classificação com maior probabilidade para o clube
    entre Título/Libertadores (G7), Sul-Americana, Permanência (14º–16º) e Z4.
    """
    faixas = [
        (prob_libertadores, "Libertadores (G7)"),
        (prob_sulamericana, "Sul-Americana"),
        (prob_permanencia, "Permanência (14º–16º)"),
        (prob_rebaixamento, "Rebaixamento (Z4)"),
    ]
    maior_valor, rotulo = max(faixas, key=lambda item: item[0])
    if rotulo == "Libertadores (G7)" and prob_titulo >= 50.0:
        return "Título", round(prob_titulo, 2)
    return rotulo, round(maior_valor, 2)


def _calcular_projecoes_clubes_mc(
    df_tabela: pd.DataFrame,
    df_restantes: pd.DataFrame,
    metricas_liga: Dict[str, float],
    n_simulacoes: int = N_SIMULACOES_DEFAULT,
    seed: Optional[int] = 42,
) -> Tuple[pd.DataFrame, List[Dict[str, Any]]]:
    """
    Executa Poisson + Monte Carlo (ou usa a tabela final se não houver jogos restantes)
    e retorna (df_previstos, lista_projecao_20_clubes_ordenada_por_tabela_atual).
    """
    n_clubes = len(df_tabela)

    if len(df_restantes) > 0:
        df_previstos = prever_todos_jogos_restantes(df_restantes, df_tabela, metricas_liga)
        resultado_mc = executar_simulacao_monte_carlo(
            df_tabela_atual=df_tabela,
            df_jogos_previstos=df_previstos,
            placares_manuais={},
            n_simulacoes=n_simulacoes,
            seed=seed,
            incluir_resumo_df=True,
        )
        df_resumo = resultado_mc["df_resumo"]
        probs_posicoes = resultado_mc["matriz_posicoes_prob"]
        mapa_idx_mc = {c: i for i, c in enumerate(resultado_mc["clubes_ordem"])}
        mapa_resumo = {row["clube"]: row for _, row in df_resumo.iterrows()}
    else:
        df_previstos = pd.DataFrame()
        clubes_ordem = sorted(df_tabela["clube"].tolist())
        mapa_idx_mc = {c: i for i, c in enumerate(clubes_ordem)}
        probs_posicoes = np.zeros((n_clubes, n_clubes), dtype=np.float64)
        mapa_resumo = {}
        for _, row in df_tabela.iterrows():
            clube = row["clube"]
            pos = int(row["posicao"])
            c_idx = mapa_idx_mc[clube]
            probs_posicoes[c_idx, pos - 1] = 100.0

            p_tit = 100.0 if pos == 1 else 0.0
            p_g4 = 100.0 if pos <= 5 else 0.0
            p_lib = 100.0 if pos <= 7 else 0.0
            p_sul = 100.0 if 8 <= pos <= 13 else 0.0
            p_z4 = 100.0 if pos >= 17 else 0.0
            col_int = definir_coluna_inteligente(
                posicao=pos,
                prob_titulo=p_tit,
                prob_libertadores=p_lib,
                prob_sulamericana=p_sul,
                prob_rebaixamento=p_z4,
                prob_posicao_exata=100.0,
            )
            mapa_resumo[clube] = {
                "posicao": pos,
                "pontos": int(row["pontos"]),
                "media_pontos_mc": float(row["pontos"]),
                "prob_titulo": p_tit,
                "prob_g4": p_g4,
                "prob_libertadores": p_lib,
                "prob_sulamericana": p_sul,
                "prob_rebaixamento": p_z4,
                "rotulo_coluna_inteligente": col_int["rotulo_objetivo"],
                "valor_coluna_inteligente": col_int["prob_objetivo"],
                "cor_coluna_inteligente": col_int["cor_badge"],
            }

    projecoes: List[Dict[str, Any]] = []
    for _, row_tab in df_tabela.iterrows():
        clube = row_tab["clube"]
        c_idx = mapa_idx_mc[clube]
        res = mapa_resumo[clube]

        dist_pos = probs_posicoes[c_idx, :]
        p_permanencia = round(float(np.sum(dist_pos[13:16])), 2)
        pos_mais_provavel = int(np.argmax(dist_pos) + 1)
        prob_pos_mais_provavel = round(float(np.max(dist_pos)), 2)

        p_tit = round(float(res["prob_titulo"]), 2)
        p_g4 = round(float(res["prob_g4"]), 2)
        p_lib = round(float(res["prob_libertadores"]), 2)
        p_sul = round(float(res["prob_sulamericana"]), 2)
        p_z4 = round(float(res["prob_rebaixamento"]), 2)

        zona_rotulo, zona_valor = _calcular_maior_prob_zona(
            prob_titulo=p_tit,
            prob_libertadores=p_lib,
            prob_sulamericana=p_sul,
            prob_permanencia=p_permanencia,
            prob_rebaixamento=p_z4,
        )

        projecoes.append(
            {
                "posicao_atual": int(row_tab["posicao"]),
                "clube": clube,
                "sigla": str(row_tab["sigla"]),
                "pontos_atuais": int(row_tab["pontos"]),
                "jogos_atuais": int(row_tab["jogos"]),
                "vitorias_atuais": int(row_tab["vitorias"]),
                "saldo_gols_atual": int(row_tab["saldo_gols"]),
                "posicao_projetada": int(res["posicao"]),
                "pontos_projetados_poisson": int(res["pontos"]),
                "media_pontos_mc": round(float(res["media_pontos_mc"]), 1),
                "prob_titulo": p_tit,
                "prob_g4": p_g4,
                "prob_libertadores": p_lib,
                "prob_sulamericana": p_sul,
                "prob_permanencia_neutra": p_permanencia,
                "prob_rebaixamento": p_z4,
                "posicao_mais_provavel_mc": pos_mais_provavel,
                "prob_posicao_mais_provavel_mc": prob_pos_mais_provavel,
                "rotulo_coluna_inteligente": str(res["rotulo_coluna_inteligente"]),
                "valor_coluna_inteligente": round(float(res["valor_coluna_inteligente"]), 2),
                "cor_coluna_inteligente": str(res["cor_coluna_inteligente"]),
                "maior_prob_zona_rotulo": zona_rotulo,
                "maior_prob_zona_valor": zona_valor,
            }
        )

    return df_previstos, projecoes


def carregar_historico_snapshots(caminho: Path = SNAPSHOTS_PATH) -> Dict[str, Any]:
    """Carrega o arquivo JSON de snapshots históricos ou inicializa uma estrutura vazia."""
    if not caminho.exists():
        return {"snapshots": []}
    with open(caminho, "r", encoding="utf-8") as f:
        dados = json.load(f)
    if not isinstance(dados, dict) or not isinstance(dados.get("snapshots"), list):
        return {"snapshots": []}
    return dados


def gerar_snapshot_estado_atual(
    df_partidas: pd.DataFrame,
    df_restantes: pd.DataFrame,
    df_tabela: pd.DataFrame,
    metricas_liga: Dict[str, float],
    rotulo: Optional[str] = None,
    id_snapshot: int = 1,
    n_simulacoes: int = N_SIMULACOES_DEFAULT,
    seed: Optional[int] = 42,
) -> Dict[str, Any]:
    """
    Gera um snapshot completo e imutável das previsões de Poisson (para os jogos em aberto)
    e da simulação de Monte Carlo (para os 20 clubes) no estado atual da base.
    """
    df_previstos, projecao_mc = _calcular_projecoes_clubes_mc(
        df_tabela=df_tabela,
        df_restantes=df_restantes,
        metricas_liga=metricas_liga,
        n_simulacoes=n_simulacoes,
        seed=seed,
    )

    previsoes_poisson: List[Dict[str, Any]] = []
    if len(df_previstos) > 0:
        for _, row in df_previstos.iterrows():
            gm_prov = int(row["gols_mandante_provavel"])
            gv_prov = int(row["gols_visitante_provavel"])
            p_m = round(float(row["prob_vitoria_mandante"]), 2)
            p_e = round(float(row["prob_empate"]), 2)
            p_v = round(float(row["prob_vitoria_visitante"]), 2)

            tendencia, rotulo_tendencia, maior_prob_1x2 = _extrair_tendencia_1x2(p_m, p_e, p_v)
            desfecho_placar = _desfecho_por_placar(gm_prov, gv_prov)

            previsoes_poisson.append(
                {
                    "chave_jogo": f"{int(row['rodada'])}|{row['mandante']}|{row['visitante']}",
                    "id_jogo": int(row["id_jogo"]),
                    "rodada": int(row["rodada"]),
                    "data": str(row["data"]),
                    "horario": str(row["horario"]),
                    "estadio": str(row["estadio"]),
                    "mandante": str(row["mandante"]),
                    "sigla_mandante": str(row["sigla_mandante"]),
                    "visitante": str(row["visitante"]),
                    "sigla_visitante": str(row["sigla_visitante"]),
                    "lambda_mandante": round(float(row["lambda_mandante"]), 4),
                    "lambda_visitante": round(float(row["lambda_visitante"]), 4),
                    "gols_mandante_provavel": gm_prov,
                    "gols_visitante_provavel": gv_prov,
                    "placar_provavel": str(row["placar_provavel"]),
                    "prob_placar_provavel": round(float(row["prob_placar_provavel"]), 2),
                    "prob_vitoria_mandante": p_m,
                    "prob_empate": p_e,
                    "prob_vitoria_visitante": p_v,
                    "tendencia_1x2": tendencia,
                    "rotulo_tendencia_1x2": rotulo_tendencia,
                    "maior_prob_1x2": maior_prob_1x2,
                    "desfecho_placar_provavel": desfecho_placar,
                }
            )

    jogos_realizados = int(len(df_partidas))
    if not rotulo:
        if jogos_realizados == 339:
            rotulo = f"Snapshot #{id_snapshot} · Pós-34ª Rodada (339/380)"
        elif jogos_realizados == 370:
            rotulo = f"Snapshot #{id_snapshot} · Pós-37ª Rodada (370/380)"
        elif jogos_realizados == 380:
            rotulo = f"Snapshot #{id_snapshot} · Pós-38ª Rodada (380/380)"
        else:
            rotulo = f"Snapshot #{id_snapshot} · {jogos_realizados}/380 jogos"

    return {
        "id_snapshot": int(id_snapshot),
        "rotulo": rotulo,
        "data_criacao": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "jogos_realizados_na_epoca": jogos_realizados,
        "jogos_restantes_na_epoca": int(len(df_restantes)),
        "n_simulacoes": int(n_simulacoes),
        "seed": seed,
        "metricas_liga": _serializar_metricas(metricas_liga),
        "previsoes_poisson": previsoes_poisson,
        "projecao_monte_carlo": projecao_mc,
    }


def salvar_ou_atualizar_snapshot(
    df_partidas: pd.DataFrame,
    df_restantes: pd.DataFrame,
    df_tabela: pd.DataFrame,
    metricas_liga: Dict[str, float],
    rotulo: Optional[str] = None,
    forcar_novo: bool = False,
    caminho: Path = SNAPSHOTS_PATH,
) -> Dict[str, Any]:
    """
    Persiste um novo snapshot no histórico apenas ao fim de uma rodada completa
    (todos os clubes com o mesmo número de jogos) e quando ainda não existir registro
    para a quantidade atual de jogos realizados (ou sempre que `forcar_novo=True`).
    """
    historico = carregar_historico_snapshots(caminho)
    snapshots = historico["snapshots"]
    jogos_atuais = int(len(df_partidas))

    if not forcar_novo:
        for snap in snapshots:
            if int(snap.get("jogos_realizados_na_epoca", -1)) == jogos_atuais:
                return snap

        rodada_completa = int(df_tabela["jogos"].nunique()) == 1
        if not rodada_completa and snapshots:
            return snapshots[-1]

    novo_id = max((int(s.get("id_snapshot", 0)) for s in snapshots), default=0) + 1
    novo_snapshot = gerar_snapshot_estado_atual(
        df_partidas=df_partidas,
        df_restantes=df_restantes,
        df_tabela=df_tabela,
        metricas_liga=metricas_liga,
        rotulo=rotulo,
        id_snapshot=novo_id,
    )

    snapshots.append(novo_snapshot)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(historico, f, indent=2, ensure_ascii=False)

    return novo_snapshot


def auditar_snapshot_contra_base_atual(
    snapshot: Dict[str, Any],
    df_partidas_atuais: pd.DataFrame,
    df_tabela_atual: pd.DataFrame,
    df_restantes_atuais: pd.DataFrame,
    metricas_atuais: Dict[str, float],
) -> Dict[str, Any]:
    """
    Cruza as previsões salvas em um snapshot passado com os resultados reais
    presentes na base atual (`df_partidas_atuais`) e compara a evolução das
    probabilidades de Monte Carlo para os 20 clubes.
    """
    mapa_partidas_reais: Dict[Tuple[int, str, str], Dict[str, Any]] = {}
    for _, row in df_partidas_atuais.iterrows():
        chave = (int(row["rodada"]), str(row["mandante"]), str(row["visitante"]))
        mapa_partidas_reais[chave] = {
            "gols_mandante": int(row["gols_mandante"]),
            "gols_visitante": int(row["gols_visitante"]),
            "resultado": str(row["resultado"]),
            "data": str(row["data"]),
            "horario": str(row["horario"]),
            "estadio": str(row["estadio"]),
        }

    mapa_restantes_atuais: Dict[Tuple[int, str, str], Dict[str, str]] = {}
    for _, row in df_restantes_atuais.iterrows():
        chave = (int(row["rodada"]), str(row["mandante"]), str(row["visitante"]))
        mapa_restantes_atuais[chave] = {
            "data": str(row["data"]),
            "horario": str(row["horario"]),
            "estadio": str(row["estadio"]),
        }

    rotulos_desfecho = {"H": "Mandante", "D": "Empate", "A": "Visitante"}
    partidas_auditadas: List[Dict[str, Any]] = []

    for prev in snapshot.get("previsoes_poisson", []):
        chave = (int(prev["rodada"]), str(prev["mandante"]), str(prev["visitante"]))
        item = dict(prev)

        if chave in mapa_partidas_reais:
            real = mapa_partidas_reais[chave]
            item["data"] = real["data"]
            item["horario"] = real["horario"]
            item["estadio"] = real["estadio"]
            gm_real = int(real["gols_mandante"])
            gv_real = int(real["gols_visitante"])
            desfecho_real = _desfecho_por_placar(gm_real, gv_real)

            acertou_exato = (
                gm_real == int(prev["gols_mandante_provavel"])
                and gv_real == int(prev["gols_visitante_provavel"])
            )
            acertou_1x2_estrito = desfecho_real == prev["tendencia_1x2"]
            acertou_desfecho_placar = desfecho_real == prev["desfecho_placar_provavel"]

            if acertou_exato:
                status_auditoria = "placar_exato"
            elif acertou_1x2_estrito or acertou_desfecho_placar:
                status_auditoria = "acertou_1x2"
            else:
                status_auditoria = "erro"

            if desfecho_real == "H":
                prob_desfecho_real = float(prev["prob_vitoria_mandante"])
            elif desfecho_real == "D":
                prob_desfecho_real = float(prev["prob_empate"])
            else:
                prob_desfecho_real = float(prev["prob_vitoria_visitante"])

            calibracao = _calcular_metricas_calibracao_jogo(
                prob_mandante=float(prev["prob_vitoria_mandante"]),
                prob_empate=float(prev["prob_empate"]),
                prob_visitante=float(prev["prob_vitoria_visitante"]),
                desfecho_real=desfecho_real,
            )

            item.update(
                {
                    "realizado": True,
                    "data_real": real["data"],
                    "horario_real": real["horario"],
                    "gols_mandante_real": gm_real,
                    "gols_visitante_real": gv_real,
                    "placar_real": f"{gm_real}x{gv_real}",
                    "desfecho_real": desfecho_real,
                    "rotulo_desfecho_real": rotulos_desfecho[desfecho_real],
                    "acertou_placar_exato": acertou_exato,
                    "acertou_tendencia_1x2": acertou_1x2_estrito,
                    "acertou_desfecho_placar_provavel": acertou_desfecho_placar,
                    "status_auditoria": status_auditoria,
                    "prob_desfecho_real": round(prob_desfecho_real, 2),
                    **calibracao,
                }
            )
        else:
            if chave in mapa_restantes_atuais:
                rest = mapa_restantes_atuais[chave]
                item["data"] = rest["data"]
                item["horario"] = rest["horario"]
                item["estadio"] = rest["estadio"]
            item.update(
                {
                    "realizado": False,
                    "data_real": None,
                    "horario_real": None,
                    "gols_mandante_real": None,
                    "gols_visitante_real": None,
                    "placar_real": None,
                    "desfecho_real": None,
                    "rotulo_desfecho_real": None,
                    "acertou_placar_exato": False,
                    "acertou_tendencia_1x2": False,
                    "acertou_desfecho_placar_provavel": False,
                    "status_auditoria": "pendente",
                    "prob_desfecho_real": None,
                    "brier_score": None,
                    "rps": None,
                    "log_loss": None,
                    "brier_skill_jogo": None,
                }
            )

        partidas_auditadas.append(item)

    realizadas = [p for p in partidas_auditadas if p["realizado"]]
    total_previstos = len(partidas_auditadas)
    total_auditados = len(realizadas)
    total_pendentes = total_previstos - total_auditados

    acertos_exatos = sum(1 for p in realizadas if p["acertou_placar_exato"])
    acertos_tendencia = sum(
        1 for p in realizadas if p["status_auditoria"] in ("placar_exato", "acertou_1x2")
    )
    acertos_estritos_1x2 = sum(1 for p in realizadas if p["acertou_tendencia_1x2"])

    if total_auditados > 0:
        media_bs = sum(float(p["brier_score"]) for p in realizadas) / total_auditados
        media_rps = sum(float(p["rps"]) for p in realizadas) / total_auditados
        media_ll = sum(float(p["log_loss"]) for p in realizadas) / total_auditados
        brier_skill_score = round((1.0 - (media_bs / (2.0 / 3.0))) * 100.0, 1)
        rps_skill_score = round((1.0 - (media_rps / (2.0 / 9.0))) * 100.0, 1)
    else:
        media_bs = None
        media_rps = None
        media_ll = None
        brier_skill_score = None
        rps_skill_score = None

    kpis = {
        "id_snapshot": int(snapshot["id_snapshot"]),
        "rotulo_snapshot": str(snapshot["rotulo"]),
        "data_criacao": str(snapshot["data_criacao"]),
        "jogos_no_snapshot": int(snapshot["jogos_realizados_na_epoca"]),
        "jogos_atuais": int(len(df_partidas_atuais)),
        "total_previstos_no_snapshot": total_previstos,
        "total_auditados": total_auditados,
        "total_pendentes": total_pendentes,
        "acertos_placar_exato": acertos_exatos,
        "taxa_placar_exato": round((acertos_exatos / total_auditados) * 100.0, 1)
        if total_auditados > 0
        else 0.0,
        "acertos_tendencia_1x2": acertos_tendencia,
        "taxa_tendencia_1x2": round((acertos_tendencia / total_auditados) * 100.0, 1)
        if total_auditados > 0
        else 0.0,
        "acertos_estritos_maior_prob_1x2": acertos_estritos_1x2,
        "taxa_estrita_maior_prob_1x2": round((acertos_estritos_1x2 / total_auditados) * 100.0, 1)
        if total_auditados > 0
        else 0.0,
        "media_prob_desfecho_real": round(
            sum(float(p["prob_desfecho_real"]) for p in realizadas) / total_auditados, 1
        )
        if total_auditados > 0
        else 0.0,
        "media_brier_score": round(media_bs, 4) if media_bs is not None else None,
        "brier_skill_score": brier_skill_score,
        "media_rps": round(media_rps, 4) if media_rps is not None else None,
        "rps_skill_score": rps_skill_score,
        "media_log_loss": round(media_ll, 4) if media_ll is not None else None,
        "brier_baseline_uniforme": 0.6667,
        "rps_baseline_uniforme": 0.2222,
        "logloss_baseline_uniforme": 1.0986,
        "metricas_liga_snapshot": snapshot.get("metricas_liga", {}),
        "metricas_liga_atual": _serializar_metricas(metricas_atuais),
    }

    _, projecao_agora = _calcular_projecoes_clubes_mc(
        df_tabela=df_tabela_atual,
        df_restantes=df_restantes_atuais,
        metricas_liga=metricas_atuais,
        n_simulacoes=N_SIMULACOES_DEFAULT,
        seed=42,
    )
    mapa_antes = {item["clube"]: item for item in snapshot.get("projecao_monte_carlo", [])}

    comparativo_monte_carlo: List[Dict[str, Any]] = []
    for agora in projecao_agora:
        clube = agora["clube"]
        antes = mapa_antes.get(clube, agora)

        comparativo_monte_carlo.append(
            {
                "clube": clube,
                "sigla": agora["sigla"],
                "posicao_antes": int(antes["posicao_atual"]),
                "posicao_agora": int(agora["posicao_atual"]),
                "delta_posicao": int(antes["posicao_atual"]) - int(agora["posicao_atual"]),
                "pontos_antes": int(antes["pontos_atuais"]),
                "pontos_agora": int(agora["pontos_atuais"]),
                "delta_pontos": int(agora["pontos_atuais"]) - int(antes["pontos_atuais"]),
                "rotulo_inteligente_antes": antes["rotulo_coluna_inteligente"],
                "valor_inteligente_antes": round(float(antes["valor_coluna_inteligente"]), 2),
                "cor_inteligente_antes": antes["cor_coluna_inteligente"],
                "rotulo_inteligente_agora": agora["rotulo_coluna_inteligente"],
                "valor_inteligente_agora": round(float(agora["valor_coluna_inteligente"]), 2),
                "cor_inteligente_agora": agora["cor_coluna_inteligente"],
                "maior_prob_zona_rotulo_antes": antes.get(
                    "maior_prob_zona_rotulo", antes["rotulo_coluna_inteligente"]
                ),
                "maior_prob_zona_valor_antes": round(
                    float(antes.get("maior_prob_zona_valor", antes["valor_coluna_inteligente"])), 2
                ),
                "maior_prob_zona_rotulo_agora": agora["maior_prob_zona_rotulo"],
                "maior_prob_zona_valor_agora": round(float(agora["maior_prob_zona_valor"]), 2),
                "posicao_mais_provavel_antes": int(antes["posicao_mais_provavel_mc"]),
                "prob_pos_mais_provavel_antes": round(
                    float(antes["prob_posicao_mais_provavel_mc"]), 2
                ),
                "posicao_mais_provavel_agora": int(agora["posicao_mais_provavel_mc"]),
                "prob_pos_mais_provavel_agora": round(
                    float(agora["prob_posicao_mais_provavel_mc"]), 2
                ),
                "prob_titulo_antes": round(float(antes["prob_titulo"]), 2),
                "prob_titulo_agora": round(float(agora["prob_titulo"]), 2),
                "delta_titulo": round(float(agora["prob_titulo"]) - float(antes["prob_titulo"]), 2),
                "prob_libertadores_antes": round(float(antes["prob_libertadores"]), 2),
                "prob_libertadores_agora": round(float(agora["prob_libertadores"]), 2),
                "delta_libertadores": round(
                    float(agora["prob_libertadores"]) - float(antes["prob_libertadores"]), 2
                ),
                "prob_sulamericana_antes": round(float(antes["prob_sulamericana"]), 2),
                "prob_sulamericana_agora": round(float(agora["prob_sulamericana"]), 2),
                "delta_sulamericana": round(
                    float(agora["prob_sulamericana"]) - float(antes["prob_sulamericana"]), 2
                ),
                "prob_rebaixamento_antes": round(float(antes["prob_rebaixamento"]), 2),
                "prob_rebaixamento_agora": round(float(agora["prob_rebaixamento"]), 2),
                "delta_rebaixamento": round(
                    float(agora["prob_rebaixamento"]) - float(antes["prob_rebaixamento"]), 2
                ),
                "media_pontos_mc_antes": round(float(antes["media_pontos_mc"]), 1),
                "media_pontos_mc_agora": round(float(agora["media_pontos_mc"]), 1),
                "delta_media_pontos_mc": round(
                    float(agora["media_pontos_mc"]) - float(antes["media_pontos_mc"]), 1
                ),
            }
        )

    return {
        "kpis": kpis,
        "partidas_auditadas": partidas_auditadas,
        "comparativo_monte_carlo": comparativo_monte_carlo,
    }


if __name__ == "__main__":
    from src.data_engineering.etl import (
        calcular_metricas_liga,
        carregar_jogos_restantes,
        carregar_partidas_realizadas,
        construir_tabela_e_forcas,
    )

    partidas = carregar_partidas_realizadas()
    restantes = carregar_jogos_restantes()
    metricas = calcular_metricas_liga(partidas)
    tabela = construir_tabela_e_forcas(partidas, metricas)

    snapshot = salvar_ou_atualizar_snapshot(partidas, restantes, tabela, metricas)
    historico = carregar_historico_snapshots()
    print("=== HISTÓRICO DE SNAPSHOTS ATUALIZADO ===")
    print(f"Arquivo: {SNAPSHOTS_PATH}")
    print(f"Total de snapshots salvos: {len(historico['snapshots'])}")
    print(f"Snapshot ativo: #{snapshot['id_snapshot']} - {snapshot['rotulo']}")
    print(f"Previsões de Poisson congeladas: {len(snapshot['previsoes_poisson'])} jogos")
    print(f"Projeções de Monte Carlo congeladas: {len(snapshot['projecao_monte_carlo'])} clubes")
