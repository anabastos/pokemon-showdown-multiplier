# Chrome Web Store: textos para colar no painel

## Nome
Type Multiplier for Pokémon Showdown

## Resumo (até 132 caracteres)
Mostra o multiplicador de tipo dos Pokémon ativos e de cada golpe seu, ao vivo na batalha do Pokémon Showdown.

## Descrição

Um painel ao lado da batalha do Pokémon Showdown que mostra, em tempo real:

- fraquezas, resistências e imunidades dos dois Pokémon ativos;
- cada golpe do seu menu de luta com o multiplicador contra o Pokémon da frente, ordenado por dano (poder × eficácia × STAB);
- os golpes que o oponente já revelou e quanto cada um faz em você;
- velocidade base dos dois lados (quem ataca primeiro);
- no menu de troca, como cada Pokémon do seu banco se sai contra o oponente.

A extensão só lê o que já está na tela. Ela não joga, não clica e não envia nada pelo Showdown.

Privacidade: sem conta, sem telemetria, sem servidor próprio. A única chamada externa é para a PokéAPI (pokeapi.co), para buscar os tipos dos Pokémon. Código aberto: https://github.com/anabastos/pokemon-showdown-multiplier

Projeto de fã, não oficial. Não é afiliado, patrocinado nem endossado pela Nintendo, Game Freak, Creatures, The Pokémon Company ou pelo Pokémon Showdown. Pokémon e os nomes dos Pokémon são marcas registradas de seus respectivos donos.

## Categoria
Diversão (Fun) ou Jogos

## Aba "Privacy practices"

### Single purpose
Mostrar, durante batalhas no Pokémon Showdown (play.pokemonshowdown.com), o multiplicador de eficácia de tipo dos Pokémon ativos e de cada golpe do jogador contra o Pokémon adversário.

### Justificativa das permissões
- **activeTab**: o popup pede para a aba da batalha aberta reler os Pokémon na tela quando o usuário clica em "refresh". Não acessa outras abas.
- **storage**: guarda localmente um cache dos tipos de cada Pokémon (7 dias), o resumo exibido no popup e se o painel está aberto ou fechado. Nada sai do navegador.
- **Host permission https://pokeapi.co/\***: busca os tipos e a velocidade base de cada Pokémon na PokéAPI, uma API pública. É a única chamada externa.
- **Content script em https://play.pokemonshowdown.com/\***: lê o log da batalha e o menu de golpes para desenhar o painel. Só roda no site do Showdown.

### Remote code
Não. Todo o código vem no pacote; a PokéAPI devolve só dados (JSON).

### Coleta de dados
Não coleta nenhum dado do usuário. Marque todas as caixas como "não" e confirme as três declarações (não vende dados, não usa para fins não relacionados, não usa para crédito).

### Política de privacidade
Se o painel pedir uma URL, use a seção de permissões da página https://anabastos.me/pokemon-showdown-multiplier/ ou a seção "Privacy" do README.

## Imagens
- Ícone: icons/icon128.png
- Screenshots 1280×800: tire prints novos depois desta versão, porque os atuais (docs/panel-*.png) ainda mostram a arte oficial antiga. Prefira prints em que o painel apareça em destaque.
