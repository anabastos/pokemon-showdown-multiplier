# Pokemon Showdown Multiplier

A Chrome extension (MV3) that shows the **type matchup** of both active Pokémon in a
[Pokémon Showdown](https://play.pokemonshowdown.com) battle — what hits you, what you hit, and what you
resist — in a live panel pinned to the right side of the battle.

⚡️🔥👻🏜️🐍💧⚫️🐉🔮⛓️🧚🪲🔘🪨🧊

<p align="center">
  <img src="docs/panel-matchup.png" alt="Panel showing Great Tusk vs Iron Treads, with weaknesses and a move badge" width="360" />
  <img src="docs/panel-switch.png" alt="Panel showing the team list when the switch menu is open" width="360" />
</p>

## What you get

- **Always-on panel on the right** — shows up when a battle starts, hides outside a battle, and has a `×`
  that remembers your choice.
- **Refreshes every 3 seconds** — when either side switches, the panel follows within one tick.
- **Full profile per side**, not just "best move":
  - 💔 **weak to** (`2×` and `4×`, 4× highlighted),
  - 🛡️ **resists** (`½×`, `¼×`),
  - 🚫 **immune** (`0×`),
  - types with their official colors and emoji.
- **⚔️ attacking / 💥 taking** — every type you have with its multiplier against the opponent's active
  Pokémon.
- **Move badge** — hover a move and a badge sticks to it:
  `⛰️ GROUND · 2× · 💥 super effective`; it disappears on mouse-out, so it only exists while you are
  aiming a move.
- **Switch menu** — when the switch list opens, a *"🔄 your team vs X"* block lists each Pokémon with its
  types and the duel: `⚔️ what you deal · 💥 what you take`.

## Install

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
2. Hover a move to see whether it is effective against the current opponent.
3. Open the switch menu to compare the rest of your team against the active Pokémon.

The toolbar popup still works as a compact summary (`refresh` re-reads the battle immediately).

## Data sources

- `content.js` reads the battle log (`.battle-log`) and the status bars, so it follows switches and
  faints; protocol lines (`|switch|p1a: …`) are used when they are present.
- `lib/pokemon-name.js` normalizes names into Pokédex slugs (`Mr. Mime` → `mr-mime`, `Nidoran♀` →
  `nidoran-f`) and knows the forms where Showdown and PokéAPI disagree.
- `background.js` fetches types from [PokéAPI](https://pokeapi.co) and caches each Pokémon for 7 days.
- `lib/type-chart.js` holds the Gen 6+ effectiveness table and the matchup math.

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
npm test          # node --test: 23 tests (type chart, names, forms, duel)
```

The type chart is checked against PokéAPI itself: all **324 attacker × defender pairs** match
(`0 divergences`), so the multipliers in the panel are the real ones, not a hand-typed guess.

Files:

- `manifest.json` — MV3 setup (content script on `play.pokemonshowdown.com`, PokeAPI host permission).
- `content.js` — panel, 3s refresh, move badge, switch-menu block.
- `popup.{html,css,js}` — compact summary.
- `lib/` — type chart and name normalization (shared by content script, popup and tests).
- `test/` — `node --test` suite.

## Privacy

One network request only: `pokeapi.co`, with the Pokémon name. No telemetry, nothing from the battle
leaves the browser — the log stays in the page's memory.
