# Pokemon Showdown Multiplier

Extensão de Chrome (MV3) que mostra o **multiplicador de tipo** dos dois Pokémon ativos numa batalha do
[Pokémon Showdown](https://play.pokemonshowdown.com): quanto o seu ataque rende contra ele e quanto você
leva do melhor tipo dele.

### ⚡️🔥👻🏜️🐍💧⚫️🐉🔮⛓️🧚🪲🔘🪨🧊

## Instalar

**Com script** (macOS/Linux):

```bash
curl -fsSL https://raw.githubusercontent.com/anabastos/pokemon-showdown-multiplier/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/anabastos/pokemon-showdown-multiplier/main/install.ps1 | iex
```

O script baixa o zip, deixa a pasta pronta e abre `chrome://extensions`. Faltam 3 cliques (o Chrome
não permite automatizar): **Modo do desenvolvedor** → **Carregar sem compactação** → escolher a pasta
que o script mostrou (`~/.pokemon-showdown-multiplier`).

**Na mão** (qualquer navegador Chromium):

1. `git clone https://github.com/anabastos/pokemon-showdown-multiplier`
2. `chrome://extensions` → Modo do desenvolvedor → Carregar sem compactação → pasta do clone

## Painel na direita (sempre aberto na batalha)

A extensão não depende mais do popup: durante a batalha aparece um painel fixo na direita com

- **você** e **oponente**: sprite, tipos (com emoji), 💔 fraquezas (2× e 4×), 🛡️ resistências e 🚫 imunes;
- ⚔️ **atacando** / 💥 **levando**: todos os seus tipos com o multiplicador contra o ativo do oponente;
- 🔄 atualiza **a cada 3 segundos** enquanto a batalha rolar (e na hora que alguém troca de Pokémon);
- **janelinha no golpe**: passa o mouse num golpe e aparece "🔥 Fire vs Gengar · 💥 2× — super efetivo";
  some assim que você tira o mouse (ou seja, quando não está atacando);
- **menu de troca**: ao abrir o switch, cada Pokémon do seu time aparece com os tipos em emoji e o duelo
  contra o ativo (⚔️ o que você bate · 💥 o que você leva).

## Formas com nome diferente na Pokédex

O Showdown chama algumas formas por um nome que **não existe** na PokeAPI
(`Ogerpon-Wellspring`, `Tauros-Paldea-Blaze`, `Indeedee-F`…). A extensão tem um mapa de correção e, se o
nome exato não existir, tenta a forma base e depois a espécie base — quando cai nesse caso o popup avisa
*"forma não encontrada — mostrando a base"*.

| Showdown | PokeAPI |
|---|---|
| `Ogerpon-Wellspring` | `ogerpon-wellspring-mask` |
| `Tauros-Paldea-Blaze` | `tauros-paldea-blaze-breed` |
| `Indeedee-F` / `-M` | `indeedee-female` / `indeedee-male` |
| `Basculegion-F`, `Meowstic-F`, `Oinkologne-F` | `…-female` |

## Usar

1. Abra uma batalha em `play.pokemonshowdown.com`
2. Clique no ícone da extensão
3. O popup mostra:
   - **você** e **oponente** com sprite e tipos
   - **atacando**: melhor multiplicador dos seus tipos contra os dele
   - **recebendo**: melhor multiplicador dos tipos dele contra os seus (o dano que você levaria)

Multiplicadores coloridos: verde ≥ 2×, amarelo < 1×, vermelho = imune.

## Como funciona

- `content.js` lê o log da batalha (ou as linhas de protocolo `|switch|`) e descobre os Pokémon ativos.
- `lib/pokemon-name.js` normaliza o nome pro slug da Pokédex (`Mr. Mime` → `mr-mime`, `Nidoran♀` → `nidoran-f`).
- `background.js` busca os tipos na [PokéAPI](https://pokeapi.co) e guarda um resumo em cache por 7 dias.
- `lib/type-chart.js` tem a tabela de efetividade (Gen 6+) e calcula ataque/defesa.
- `popup.js` só desenha.

## Privacidade

Só há uma requisição de rede: `pokeapi.co`, com o nome do Pokémon. Nada de telemetria, nada do
Showdown sai do navegador. O histórico da batalha fica só na memória da página.

## Desenvolvimento

```bash
npm test        # 12 testes (node --test): tabela de tipos, nomes e extração
```

Estrutura:

```
manifest.json      MV3, content script só em play.pokemonshowdown.com
background.js      fetch + cache da PokeAPI
content.js         leitura da batalha
popup.html/css/js  interface
lib/                tipo-chart e nomes (puros, testáveis sem navegador)
install.sh/.ps1    instaladores
```

## Limitações

- Depende do texto do log em inglês (`sent out X!`, `Go! X`); o fallback por protocolo cobre o resto.
- Formas e nomes muito abreviados podem não existir na PokéAPI (o popup mostra o erro).
- Sem cálculo de stats, itens, habilidades ou dano real — é só efetividade de tipo.

## Licença

MIT. Pokémon é marca da Nintendo/Game Freak; isso é um helper não oficial.
