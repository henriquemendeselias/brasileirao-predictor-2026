"""
Dicionário mestre de padronização dos 20 clubes da Série A 2026.

Mapeia a nomenclatura bruta presente em `data/raw/BRA.csv` e `data/raw/jogos_restantes.csv`
para:
- nome: Nome oficial em português com acentuação (padrão ge.globo)
- sigla: Sigla oficial de 3 letras
- estadio: Estádio sede padrão do clube como mandante
"""

from typing import Dict, TypedDict


class InfoClube(TypedDict):
    nome: str
    sigla: str
    estadio: str
    cartoes_vermelhos: int
    cartoes_amarelos: int


MAPA_CLUBES: Dict[str, InfoClube] = {
    "Athletico-PR": {
        "nome": "Athletico-PR",
        "sigla": "CAP",
        "estadio": "Arena da Baixada",
        "cartoes_vermelhos": 4,
        "cartoes_amarelos": 85,
    },
    "Atletico-MG": {
        "nome": "Atlético-MG",
        "sigla": "CAM",
        "estadio": "Arena MRV",
        "cartoes_vermelhos": 6,
        "cartoes_amarelos": 62,
    },
    "Bahia": {
        "nome": "Bahia",
        "sigla": "BAH",
        "estadio": "Arena Fonte Nova",
        "cartoes_vermelhos": 5,
        "cartoes_amarelos": 90,
    },
    "Botafogo RJ": {
        "nome": "Botafogo",
        "sigla": "BOT",
        "estadio": "Engenhão",
        "cartoes_vermelhos": 7,
        "cartoes_amarelos": 95,
    },
    "Bragantino": {
        "nome": "Red Bull Bragantino",
        "sigla": "RBB",
        "estadio": "Cícero de Souza Marques",
        "cartoes_vermelhos": 6,
        "cartoes_amarelos": 99,
    },
    "Chapecoense-SC": {
        "nome": "Chapecoense",
        "sigla": "CHA",
        "estadio": "Arena Condá",
        "cartoes_vermelhos": 4,
        "cartoes_amarelos": 87,
    },
    "Corinthians": {
        "nome": "Corinthians",
        "sigla": "COR",
        "estadio": "Neo Química Arena",
        "cartoes_vermelhos": 9,
        "cartoes_amarelos": 102,
    },
    "Coritiba": {
        "nome": "Coritiba",
        "sigla": "CFC",
        "estadio": "Couto Pereira",
        "cartoes_vermelhos": 11,
        "cartoes_amarelos": 76,
    },
    "Cruzeiro": {
        "nome": "Cruzeiro",
        "sigla": "CRU",
        "estadio": "Mineirão",
        "cartoes_vermelhos": 5,
        "cartoes_amarelos": 93,
    },
    "Flamengo RJ": {
        "nome": "Flamengo",
        "sigla": "FLA",
        "estadio": "Maracanã",
        "cartoes_vermelhos": 7,
        "cartoes_amarelos": 74,
    },
    "Fluminense": {
        "nome": "Fluminense",
        "sigla": "FLU",
        "estadio": "Maracanã",
        "cartoes_vermelhos": 5,
        "cartoes_amarelos": 98,
    },
    "Gremio": {
        "nome": "Grêmio",
        "sigla": "GRE",
        "estadio": "Arena do Grêmio",
        "cartoes_vermelhos": 10,
        "cartoes_amarelos": 96,
    },
    "Internacional": {
        "nome": "Internacional",
        "sigla": "INT",
        "estadio": "Beira-Rio",
        "cartoes_vermelhos": 10,
        "cartoes_amarelos": 106,
    },
    "Mirassol": {
        "nome": "Mirassol",
        "sigla": "MIR",
        "estadio": "Campos Maia",
        "cartoes_vermelhos": 10,
        "cartoes_amarelos": 95,
    },
    "Palmeiras": {
        "nome": "Palmeiras",
        "sigla": "PAL",
        "estadio": "Allianz Parque",
        "cartoes_vermelhos": 7,
        "cartoes_amarelos": 81,
    },
    "Remo": {
        "nome": "Remo",
        "sigla": "REM",
        "estadio": "Mangueirão",
        "cartoes_vermelhos": 7,
        "cartoes_amarelos": 81,
    },
    "Santos": {
        "nome": "Santos",
        "sigla": "SAN",
        "estadio": "Vila Belmiro",
        "cartoes_vermelhos": 10,
        "cartoes_amarelos": 109,
    },
    "Sao Paulo": {
        "nome": "São Paulo",
        "sigla": "SAO",
        "estadio": "Morumbis",
        "cartoes_vermelhos": 5,
        "cartoes_amarelos": 84,
    },
    "Vasco": {
        "nome": "Vasco da Gama",
        "sigla": "VAS",
        "estadio": "São Januário",
        "cartoes_vermelhos": 4,
        "cartoes_amarelos": 70,
    },
    "Vitoria": {
        "nome": "Vitória",
        "sigla": "VIT",
        "estadio": "Barradão",
        "cartoes_vermelhos": 4,
        "cartoes_amarelos": 89,
    },
}


# Índices auxiliares por Nome Oficial (pós-padronização)
SIGLA_POR_NOME: Dict[str, str] = {info["nome"]: info["sigla"] for info in MAPA_CLUBES.values()}
ESTADIO_POR_NOME: Dict[str, str] = {info["nome"]: info["estadio"] for info in MAPA_CLUBES.values()}
CARTOES_VERMELHOS_POR_NOME: Dict[str, int] = {
    info["nome"]: info["cartoes_vermelhos"] for info in MAPA_CLUBES.values()
}
CARTOES_AMARELOS_POR_NOME: Dict[str, int] = {
    info["nome"]: info["cartoes_amarelos"] for info in MAPA_CLUBES.values()
}


def padronizar_nome_clube(nome_bruto: str) -> str:
    """Retorna o nome oficial do clube a partir do nome bruto do CSV."""
    nome_limpo = nome_bruto.strip()
    if nome_limpo not in MAPA_CLUBES:
        raise ValueError(f"Clube não reconhecido no dicionário mestre: '{nome_bruto}'")
    return MAPA_CLUBES[nome_limpo]["nome"]
