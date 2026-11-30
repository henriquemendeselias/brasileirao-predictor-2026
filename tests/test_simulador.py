"""
Suíte de Testes Unitários e de Integração para o Simulador do Brasileirão 2026.

Compatível tanto com `python -m unittest` (biblioteca padrão, sem dependências extras)
quanto com `pytest`.

Valida:
1. Engenharia de Dados (ETL):
   - Total de jogos realizados (338) + restantes (42) = 380 jogos (19 rodadas * 2 turnos * 10 jogos).
   - 20 clubes únicos e padronizados, cada um com exatamente 38 jogos na soma total (realizados + restantes).
   - Integridade matemática da tabela: soma de vitórias == soma de derrotas, soma de GP == soma de GC, saldo total == 0.
2. Ciência de Dados (Distribuição de Poisson):
   - Positividade estrita de lambda_mandante e lambda_visitante.
   - Matriz de probabilidades 9x9 (k_max=8) com soma próxima de 1.0 (> 0.999) e soma 1X2 normalizada == 100%.
3. Ciência de Dados (Simulação de Monte Carlo):
   - Soma das probabilidades de título entre os 20 clubes == 100%.
   - Soma das probabilidades de Libertadores (G7) == 700%, Sul-Americana (8º–13º) == 600%, Z4 == 400%.
   - Desempate disciplinar pelos cartões vermelhos (CV) e amarelos (CA).
   - Respeito absoluto aos placares travados manualmente pelo usuário (`placares_manuais`).
"""

import unittest
import numpy as np
import pandas as pd

from src.data_engineering.etl import (
    calcular_metricas_liga,
    carregar_jogos_restantes,
    carregar_partidas_realizadas,
    construir_tabela_e_forcas,
)
from src.data_science.historico import (
    auditar_snapshot_contra_base_atual,
    gerar_snapshot_estado_atual,
)
from src.data_science.monte_carlo import (
    executar_simulacao_monte_carlo,
    projetar_tabela_deterministica,
)
from src.data_science.poisson import (
    K_MAX_DEFAULT,
    prever_confronto_poisson,
    prever_todos_jogos_restantes,
)


class TestSimuladorBrasileirao(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.df_partidas = carregar_partidas_realizadas()
        cls.df_restantes = carregar_jogos_restantes()
        cls.metricas = calcular_metricas_liga(cls.df_partidas)
        cls.df_tabela = construir_tabela_e_forcas(cls.df_partidas, cls.metricas)

    def test_01_integridade_campeonato_380_jogos(self):
        """Garante que os jogos realizados (370) + restantes (10) fecham os 380 jogos de 20 clubes."""
        self.assertEqual(len(self.df_partidas), 370)
        self.assertEqual(len(self.df_restantes), 10)
        self.assertEqual(len(self.df_partidas) + len(self.df_restantes), 380)
        self.assertEqual(len(self.df_tabela), 20)

        for _, row in self.df_tabela.iterrows():
            clube = row["clube"]
            jogos_realizados = int(row["jogos"])
            jogos_futuros = int(
                (self.df_restantes["mandante"] == clube).sum()
                + (self.df_restantes["visitante"] == clube).sum()
            )
            self.assertEqual(
                jogos_realizados + jogos_futuros,
                38,
                f"Clube {clube} não soma 38 jogos!",
            )

    def test_02_consistencia_matematica_tabela(self):
        """Valida invariantes da tabela de classificação (V == D, GP == GC, Soma SG == 0, P == 3V + E)."""
        self.assertEqual(
            int(self.df_tabela["vitorias"].sum()),
            int(self.df_tabela["derrotas"].sum()),
        )
        self.assertEqual(int(self.df_tabela["empates"].sum()) % 2, 0)
        self.assertEqual(
            int(self.df_tabela["gols_pro"].sum()),
            int(self.df_tabela["gols_contra"].sum()),
        )
        self.assertEqual(
            int(self.df_tabela["gols_pro"].sum()),
            self.metricas["total_gols_campeonato"],
        )
        self.assertEqual(int(self.df_tabela["saldo_gols"].sum()), 0)

        pontos_calculados = (self.df_tabela["vitorias"] * 3) + self.df_tabela["empates"]
        self.assertTrue((self.df_tabela["pontos"] == pontos_calculados).all())

    def test_03_modelo_poisson_propriedades_probabilisticas(self):
        """Valida que os lambdas são positivos, a matriz é 9x9 e as probabilidades somam 100%."""
        res = prever_confronto_poisson(
            "Flamengo", "Grêmio", self.df_tabela, self.metricas, k_max=K_MAX_DEFAULT
        )
        self.assertGreater(res["lambda_mandante"], 0.0)
        self.assertGreater(res["lambda_visitante"], 0.0)

        matriz = res["matriz_placares"]
        self.assertEqual(matriz.shape, (K_MAX_DEFAULT + 1, K_MAX_DEFAULT + 1))
        self.assertTrue(np.all(matriz >= 0.0))
        self.assertGreater(res["soma_prob_matriz"], 0.999)

        soma_1x2 = (
            res["prob_vitoria_mandante"]
            + res["prob_empate"]
            + res["prob_vitoria_visitante"]
        )
        self.assertAlmostEqual(soma_1x2, 100.0, delta=0.05)

    def test_04_monte_carlo_invariantes_e_placares_manuais(self):
        """Valida invariantes estocásticos de Monte Carlo e o travamento de placares manuais."""
        df_previstos = prever_todos_jogos_restantes(
            self.df_restantes, self.df_tabela, self.metricas
        )
        resultado = executar_simulacao_monte_carlo(
            df_tabela_atual=self.df_tabela,
            df_jogos_previstos=df_previstos,
            n_simulacoes=2000,
            seed=42,
        )
        df_res = resultado["df_resumo"]

        self.assertTrue((df_res["jogos"] == 38).all())
        self.assertAlmostEqual(float(df_res["prob_titulo"].sum()), 100.0, delta=0.1)
        self.assertAlmostEqual(float(df_res["prob_libertadores"].sum()), 700.0, delta=0.1)
        self.assertAlmostEqual(float(df_res["prob_sulamericana"].sum()), 600.0, delta=0.1)
        self.assertAlmostEqual(float(df_res["prob_rebaixamento"].sum()), 400.0, delta=0.1)

        impactos = resultado["impacto_partidas"]
        self.assertEqual(len(impactos), len(df_previstos))
        for item in impactos.values():
            self.assertGreaterEqual(float(item["swing_max_partida"]), 0.0)
            for lado in ("mandante", "visitante"):
                for k_prob in ("prob_vitoria", "prob_empate", "prob_derrota"):
                    val = item[lado][k_prob]
                    if val is not None:
                        self.assertGreaterEqual(float(val), 0.0)
                        self.assertLessEqual(float(val), 100.0)

        # Teste de travamento total: se todos os 42 jogos forem fixados manualmente, a probabilidade do 1º é 100%
        todos_travados = {
            int(row["id_jogo"]): (1, 0) for _, row in df_previstos.iterrows()
        }
        res_travado = executar_simulacao_monte_carlo(
            df_tabela_atual=self.df_tabela,
            df_jogos_previstos=df_previstos,
            placares_manuais=todos_travados,
            n_simulacoes=500,
            seed=42,
        )
        df_travado = res_travado["df_resumo"]
        self.assertEqual(float(df_travado.iloc[0]["prob_titulo"]), 100.0)

    def test_05_snapshot_e_auditoria_backtesting(self):
        """Valida geração de snapshot e cruzamento histórico (Poisson exato/zebra + deltas MC)."""
        snapshot = gerar_snapshot_estado_atual(
            df_partidas=self.df_partidas,
            df_restantes=self.df_restantes,
            df_tabela=self.df_tabela,
            metricas_liga=self.metricas,
            n_simulacoes=2000,
            seed=42,
        )
        self.assertEqual(snapshot["jogos_realizados_na_epoca"], 370)
        self.assertEqual(len(snapshot["previsoes_poisson"]), 10)
        self.assertEqual(len(snapshot["projecao_monte_carlo"]), 20)

        # Seleciona 2 partidas futuras: uma com placar exato alinhado à tendência 1X2 e outra com zebra
        prev_exato = next(
            p
            for p in snapshot["previsoes_poisson"]
            if p["desfecho_placar_provavel"] == p["tendencia_1x2"]
        )
        prev_zebra = next(
            p
            for p in snapshot["previsoes_poisson"]
            if p["chave_jogo"] != prev_exato["chave_jogo"]
        )

        gm_exato = int(prev_exato["gols_mandante_provavel"])
        gv_exato = int(prev_exato["gols_visitante_provavel"])
        res_exato = "H" if gm_exato > gv_exato else ("A" if gm_exato < gv_exato else "D")

        desfecho_zebra = next(
            d
            for d in ("A", "H", "D")
            if d not in (prev_zebra["tendencia_1x2"], prev_zebra["desfecho_placar_provavel"])
        )
        if desfecho_zebra == "H":
            gm_zebra, gv_zebra = 3, 0
        elif desfecho_zebra == "A":
            gm_zebra, gv_zebra = 0, 3
        else:
            gm_zebra, gv_zebra = 2, 2

        novas_linhas = pd.DataFrame(
            [
                {
                    "rodada": int(prev_exato["rodada"]),
                    "data": prev_exato["data"],
                    "horario": prev_exato["horario"],
                    "mandante": prev_exato["mandante"],
                    "visitante": prev_exato["visitante"],
                    "gols_mandante": gm_exato,
                    "gols_visitante": gv_exato,
                    "resultado": res_exato,
                    "sigla_mandante": prev_exato["sigla_mandante"],
                    "sigla_visitante": prev_exato["sigla_visitante"],
                    "estadio": prev_exato["estadio"],
                },
                {
                    "rodada": int(prev_zebra["rodada"]),
                    "data": prev_zebra["data"],
                    "horario": prev_zebra["horario"],
                    "mandante": prev_zebra["mandante"],
                    "visitante": prev_zebra["visitante"],
                    "gols_mandante": gm_zebra,
                    "gols_visitante": gv_zebra,
                    "resultado": desfecho_zebra,
                    "sigla_mandante": prev_zebra["sigla_mandante"],
                    "sigla_visitante": prev_zebra["sigla_visitante"],
                    "estadio": prev_zebra["estadio"],
                },
            ]
        )

        df_partidas_novo = pd.concat([self.df_partidas, novas_linhas], ignore_index=True)
        chaves_realizadas = {
            (int(prev_exato["rodada"]), prev_exato["mandante"], prev_exato["visitante"]),
            (int(prev_zebra["rodada"]), prev_zebra["mandante"], prev_zebra["visitante"]),
        }
        mascara_restantes = [
            (int(r["rodada"]), r["mandante"], r["visitante"]) not in chaves_realizadas
            for _, r in self.df_restantes.iterrows()
        ]
        df_restantes_novo = self.df_restantes.loc[mascara_restantes].reset_index(drop=True)

        self.assertEqual(len(df_partidas_novo), 372)
        self.assertEqual(len(df_restantes_novo), 8)

        metricas_novas = calcular_metricas_liga(df_partidas_novo)
        df_tabela_nova = construir_tabela_e_forcas(df_partidas_novo, metricas_novas)

        auditoria = auditar_snapshot_contra_base_atual(
            snapshot=snapshot,
            df_partidas_atuais=df_partidas_novo,
            df_tabela_atual=df_tabela_nova,
            df_restantes_atuais=df_restantes_novo,
            metricas_atuais=metricas_novas,
        )

        kpis = auditoria["kpis"]
        self.assertEqual(kpis["total_auditados"], 2)
        self.assertEqual(kpis["acertos_placar_exato"], 1)
        self.assertEqual(kpis["total_pendentes"], 8)
        self.assertIsNotNone(kpis["media_brier_score"])
        self.assertIsNotNone(kpis["brier_skill_score"])
        self.assertIsNotNone(kpis["media_rps"])
        self.assertIsNotNone(kpis["media_log_loss"])

        mapa_jogos_aud = {
            p["chave_jogo"]: p for p in auditoria["partidas_auditadas"]
        }
        self.assertEqual(mapa_jogos_aud[prev_exato["chave_jogo"]]["status_auditoria"], "placar_exato")
        self.assertEqual(mapa_jogos_aud[prev_zebra["chave_jogo"]]["status_auditoria"], "erro")
        self.assertLess(
            float(mapa_jogos_aud[prev_exato["chave_jogo"]]["brier_score"]),
            float(mapa_jogos_aud[prev_zebra["chave_jogo"]]["brier_score"]),
        )
        self.assertGreaterEqual(float(mapa_jogos_aud[prev_exato["chave_jogo"]]["rps"]), 0.0)
        self.assertLessEqual(float(mapa_jogos_aud[prev_zebra["chave_jogo"]]["rps"]), 1.0)

        comparativo = auditoria["comparativo_monte_carlo"]
        self.assertEqual(len(comparativo), 20)
        for item in comparativo:
            self.assertIn("delta_titulo", item)
            self.assertIn("delta_libertadores", item)
            self.assertIn("delta_rebaixamento", item)
            self.assertIn("delta_pontos", item)

    def test_06_rotas_flask_controle(self):
        """Valida respostas HTTP e estrutura JSON das rotas Flask do Painel de Controle."""
        from web.app import app

        client = app.test_client()

        resp_controle = client.get("/controle")
        self.assertEqual(resp_controle.status_code, 200)

        resp_estado = client.get("/api/estado")
        self.assertEqual(resp_estado.status_code, 200)
        dados_estado = resp_estado.get_json()
        self.assertIn("impacto_partidas", dados_estado)
        self.assertEqual(len(dados_estado["impacto_partidas"]), 10)

        resp_api_controle = client.get("/api/controle")
        self.assertEqual(resp_api_controle.status_code, 200)

        dados = resp_api_controle.get_json()
        self.assertIn("snapshots_disponiveis", dados)
        self.assertGreaterEqual(len(dados["snapshots_disponiveis"]), 1)
        self.assertIn("auditoria", dados)
        self.assertIn("kpis", dados["auditoria"])
        self.assertIn("media_brier_score", dados["auditoria"]["kpis"])
        self.assertIn("partidas_auditadas", dados["auditoria"])
        self.assertEqual(len(dados["auditoria"]["comparativo_monte_carlo"]), 20)
        self.assertIn("trajetoria_snapshots", dados)
        self.assertGreaterEqual(len(dados["trajetoria_snapshots"]["marcos"]), 1)
        self.assertEqual(len(dados["trajetoria_snapshots"]["clubes"]), 20)

    def test_07_desempate_cartoes_g7_e_deltas_api(self):
        """Valida desempate oficial por CV/CA (Grêmio 1x0 Mirassol), G7 e campos da API."""
        from web.app import app

        df_previstos = prever_todos_jogos_restantes(
            self.df_restantes, self.df_tabela, self.metricas
        )
        jogo_gre_mir = df_previstos[
            (df_previstos["mandante"] == "Grêmio")
            & (df_previstos["visitante"] == "Mirassol")
        ].iloc[0]
        id_gre_mir = int(jogo_gre_mir["id_jogo"])

        # Vitória do Grêmio por 1x0 iguala ambos em 44 pts, 11V, -8 SG e 42 GP:
        # Mirassol (10 CV, 95 CA) deve ficar à frente de Grêmio (10 CV, 96 CA).
        df_proj = projetar_tabela_deterministica(
            df_tabela_atual=self.df_tabela,
            df_jogos_previstos=df_previstos,
            placares_manuais={id_gre_mir: (1, 0)},
            preencher_restantes_com_provavel=False,
        )
        pos_mir = int(df_proj[df_proj["sigla"] == "MIR"].iloc[0]["posicao"])
        pos_gre = int(df_proj[df_proj["sigla"] == "GRE"].iloc[0]["posicao"])
        self.assertLess(pos_mir, pos_gre)

        # Valida também o desempate por CV/CA dentro da chave vetorizada de Monte Carlo
        todos_travados = {
            int(row["id_jogo"]): (1, 0) if int(row["id_jogo"]) == id_gre_mir else (0, 0)
            for _, row in df_previstos.iterrows()
        }
        res_mc_travado = executar_simulacao_monte_carlo(
            df_tabela_atual=self.df_tabela,
            df_jogos_previstos=df_previstos,
            placares_manuais=todos_travados,
            n_simulacoes=200,
            seed=42,
        )
        df_mc_trav = res_mc_travado["df_resumo"]
        mc_pos_mir = int(df_mc_trav[df_mc_trav["sigla"] == "MIR"].iloc[0]["posicao"])
        mc_pos_gre = int(df_mc_trav[df_mc_trav["sigla"] == "GRE"].iloc[0]["posicao"])
        self.assertLess(mc_pos_mir, mc_pos_gre)

        client = app.test_client()
        resp_estado = client.get("/api/estado")
        self.assertEqual(resp_estado.status_code, 200)
        tab_estado = resp_estado.get_json()["tabela"]
        self.assertEqual(len(tab_estado), 20)
        for item in tab_estado:
            self.assertIn("posicao_base", item)
            self.assertIn("delta_posicao", item)
            self.assertIn("cartoes_vermelhos", item)
            self.assertIn("cartoes_amarelos", item)
            self.assertEqual(item["delta_posicao"], 0)
        self.assertAlmostEqual(sum(r["prob_libertadores"] for r in tab_estado), 700.0, delta=0.5)
        self.assertAlmostEqual(sum(r["prob_sulamericana"] for r in tab_estado), 600.0, delta=0.5)

        resp_sim = client.post(
            "/api/simular",
            json={
                "placares_manuais": {str(id_gre_mir): [1, 0]},
                "placares_simulados": {},
                "modo": "manual",
            },
        )
        self.assertEqual(resp_sim.status_code, 200)
        tab_sim = resp_sim.get_json()["tabela"]
        for item in tab_sim:
            self.assertEqual(item["delta_posicao"], item["posicao_base"] - item["posicao"])
        self.assertTrue(any(item["delta_posicao"] != 0 for item in tab_sim))

    def test_08_paginas_home_e_panorama(self):
        """Valida renderização da nova Topbar, remoção do Panorama da Home e rota /panorama."""
        from web.app import app

        client = app.test_client()

        resp_home = client.get("/")
        self.assertEqual(resp_home.status_code, 200)
        html_home = resp_home.get_data(as_text=True)
        self.assertIn('class="topnav"', html_home)
        self.assertIn('id="btn-simular-mc"', html_home)
        self.assertIn('id="contador-palpites"', html_home)
        self.assertNotIn('id="secao-panorama-z4"', html_home)

        resp_panorama = client.get("/panorama")
        self.assertEqual(resp_panorama.status_code, 200)
        html_panorama = resp_panorama.get_data(as_text=True)
        self.assertIn('aria-current="page"', html_panorama)
        self.assertIn('data-zona="z4"', html_panorama)
        self.assertIn('data-zona="liberta"', html_panorama)
        self.assertIn('data-zona="sula"', html_panorama)
        self.assertIn('js/panorama.js', html_panorama)

        resp_controle = client.get("/controle")
        self.assertEqual(resp_controle.status_code, 200)
        html_controle = resp_controle.get_data(as_text=True)
        self.assertIn('class="topnav"', html_controle)
        self.assertIn('aria-current="page"', html_controle)
        self.assertIn('Libertadores (G7)', html_controle)
        self.assertIn('id="select-snapshot"', html_controle)


if __name__ == "__main__":
    unittest.main(verbosity=2)
