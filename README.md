# Type Multiplier for Pokémon Showdown

> Unofficial fan project. Not affiliated with, endorsed by or sponsored by Nintendo, Game Freak, Creatures,
> The Pokémon Company or Pokémon Showdown. Pokémon and Pokémon character names are trademarks of their
> respective owners.

A Chrome extension (MV3) that shows the **type matchup** of both active Pokémon in a
[Pokémon Showdown](https://play.pokemonshowdown.com) battle — and, move by move, **how much each of your
moves does to the Pokémon in front of you** — in a live panel pinned to the right side of the battle.

Moves have their own type, which is often not the Pokémon's type: a Fire Pokémon can carry a Rock move
and a Normal Pokémon can carry a Fairy one (Pixilate). The panel reads the Fight menu and rates every
move against the target instead of guessing from the Pokémon's types.

⚡️🔥👻🏜️🐍💧⚫️🐉🔮⛓️🧚🪲🔘🪨🧊

**Site da extensão: https://anabastos.me/pokemon-showdown-multiplier/** — instalação, o que o painel
mostra e as permissões explicadas.

<p align="center">
  <img src="docs/panel-matchup.png" alt="Panel showing Ninetales vs Garchomp: weaknesses, resists, every move rated and the revealed moves of the opponent" width="380" />
  <img src="docs/battle.webp" alt="Panel floating over a real Showdown replay: Arceus vs Cloyster" width="640" />
</p>

## What you get

- **Always-on panel on the right** — shows up when a battle starts, hides outside a battle, and has a `×`
  that remembers your choice.
- **Follows the battle instantly** — a MutationObserver on the battle log re-reads the moment either side
  switches (the 3s poll is only a safety net), and a failed PokéAPI lookup is retried instead of leaving
  the card empty for the rest of the battle.
- **⚡ Speed** — base Speed of both actives with who moves first and by how much (`you 100 · foe 91 · you +9`).
- **Full profile per side**, not just "best move":
  - 💔 **weak to** (`2×` and `4×`, 4× highlighted),
  - 🛡️ **resists** (`½×`, `¼×`),
  - 🚫 **immune** (`0×`),
  - types with their official colors and emoji.
- **🎯 your moves vs X** — right under your card, every move in your Fight menu with its type, its base
  power and the multiplier against the target, sorted by damage (`power × effectiveness × STAB`); the
  best damaging move gets a `★`. Status moves are listed last, with `—`.
- **🎬 revealed moves vs you** — the moves the opponent has already shown in the battle log, each with
  what it would do to your active Pokémon (only the current opponent counts, not everything used in the
  battle).
- **💥 taking** — every type the opponent has with its multiplier against you; **⚔️ by type** appears only
  until the Fight menu has been read.
- **Move badge** — hover a move and a badge sticks to it:
  `⛰️ GROUND · 2× · 💥 super effective`; it disappears on mouse-out, so it only exists while you are
  aiming a move.
- **Switch menu** — when the switch list opens, a *"switch options · vs X"* block (right below the two
  Pokémon cards) lists every bench Pokémon with its types, its **base Speed** (green when it beats the
  target, pink when it doesn't), the type duel (`→ deal · ← take`) and a green edge on the best matchup.
  Click a row to expand it: the four moves **it** knows, each rated against the target (movesets are
  remembered from every time that Pokémon was on the field — an unseen one shows *moves unknown*).

## Install

**Chrome Web Store** (recommended, 1 click): https://chromewebstore.google.com/detail/type-multiplier-for-pok%C3%A9m/mkooipgnokenambjnaifmgkinnnakoei

**Script** (macOS/Linux):

```bash
curl -fsSL https://raw.githubusercontent.com/anabastos/pokemon-showdown-multiplier/main/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/anabastos/pokemon-showdown-multiplier/main/install.ps1 | iex
```

The script downloads the zip, unpacks it and opens `chrome://extensions`. Three clicks remain (Chrome does
not allow automating them): **Developer mode** → **Load unpacked** → pick the folder the script printed
(`~/.pokemon-showdown-multiplier`).

**By hand** (any Chromium browser):

1. `git clone https://github.com/anabastos/pokemon-showdown-multiplier`
2. `chrome://extensions` → Developer mode → Load unpacked → the clone folder

## Usage

1. Open a battle on `play.pokemonshowdown.com` — the panel appears on the right by itself.
2. On your turn, open **Fight**: the `🎯 your moves vs X` block fills in with the rating of each move and
   stays up until you switch Pokémon.
3. Hover a move to see whether it is effective against the current opponent.
4. Open the switch menu to compare the rest of your team against the active Pokémon.

The toolbar popup still works as a compact summary (`refresh` re-reads the battle immediately).

## Data sources

- `content.js` reads the battle log (`.battle-log`) and the status bars, so it follows switches and
  faints; protocol lines (`|switch|p1a: …`) are used when they are present.
- `lib/pokemon-name.js` normalizes names into Pokédex slugs (`Mr. Mime` → `mr-mime`, `Nidoran♀` →
  `nidoran-f`) and knows the forms where Showdown and PokéAPI disagree.
- `background.js` fetches types from [PokéAPI](https://pokeapi.co) and caches each Pokémon for 7 days.
- The Pokémon image on each card is the sprite Showdown is already showing in that battle; the extension
  does not download or bundle any official artwork.
- `lib/type-chart.js` holds the Gen 6+ effectiveness table and the matchup math.
- `lib/move-table.js` is the move list generated from `play.pokemonshowdown.com/data/moves.js`
  (id → type, base power, category), used to type the moves a foe has revealed.
- `lib/moves.js` rates moves against the target and parses `used X!` lines from the battle log.
- Your own moves come from the Fight menu: each `.movebutton` carries `data-tooltip="move|Name|i"` and a
  `type-*` class, which is the *effective* type (abilities that change type are already applied).

### Forms the Pokédex names differently

| Showdown | PokéAPI |
|---|---|
| `Ogerpon-Wellspring` | `ogerpon-wellspring-mask` |
| `Tauros-Paldea-Blaze` | `tauros-paldea-blaze-breed` |
| `Indeedee-F` / `-M` | `indeedee-female` / `indeedee-male` |
| `Basculegion-F`, `Meowstic-F`, `Oinkologne-F` | `…-female` |

If the exact slug is missing, the extension falls back to the base form and the popup says *"form not
found — showing the base"*.

## Development

```bash
npm test          # node --test: 30 tests (type chart, names, forms, duel, moves, log parsing)
```

`test/fixture.html` is a fake battle (trainer bars, log, Fight menu) that loads the extension scripts with
a stubbed `chrome.*` — open it in a browser to see the panel without going into a battle.

The type chart is checked against PokéAPI itself: all **324 attacker × defender pairs** match
(`0 divergences`), so the multipliers in the panel are the real ones, not a hand-typed guess.

Files:

- `manifest.json` — MV3 setup (content script on `play.pokemonshowdown.com`, PokeAPI host permission).
- `content.js` — panel, 3s refresh, move badge, switch-menu block.
- `popup.{html,css,js}` — compact summary.
- `lib/` — type chart, name normalization, move table and move math (shared by content script, popup
  and tests).
- `test/` — `node --test` suite.

## Privacy

One network request only: `pokeapi.co`, with the Pokémon name. No telemetry, nothing from the battle
leaves the browser — the log stays in the page's memory.
