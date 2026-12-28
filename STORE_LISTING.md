# Chrome Web Store: text to paste into the dashboard

## Name
Type Multiplier for Pokémon Showdown

## Summary (from the manifest, max 132 characters)
Live type multipliers for both active Pokémon and each of your moves against the foe in Pokémon Showdown. Unofficial fan project.

## Description

A live panel next to your Pokémon Showdown battle that shows:

• weaknesses, resists and immunities of both active Pokémon;
• every move in your Fight menu with its multiplier against the Pokémon in front of you, sorted by damage (power × effectiveness × STAB), with the best one marked ★;
• the moves your opponent has already revealed and what each one does to you;
• base Speed on both sides, so you know who moves first;
• in the switch menu, how each Pokémon on your bench matches up against the opponent.

The extension only reads what is already on screen. It doesn't play, click or send anything through Showdown.

Privacy: no account, no telemetry, no server of its own. The only external request goes to PokéAPI (pokeapi.co) to look up Pokémon types. Open source: https://github.com/anabastos/pokemon-showdown-multiplier

Unofficial fan project. Not affiliated with, endorsed or sponsored by Nintendo, Game Freak, Creatures, The Pokémon Company or Pokémon Showdown. Pokémon and Pokémon character names are trademarks of their respective owners.

## Category
Games (or Entertainment)

## Language
English

## Graphic assets
- Store icon: icons/icon128.png
- Screenshots (1280×800, no alpha): store/screenshot-1-matchup.png, store/screenshot-2-switch.png,
  store/screenshot-3-intbattle.png (panel floating over a real replay — optional 3rd slot)
- Small promo tile (440×280): store/promo-small-440x280.png

## Additional fields
- Official URL: https://anabastos.me/pokemon-showdown-multiplier/ (the website link shown under the
  title; `anabastos.me` alone points at the personal site — only the domain needs to be verified in
  Search Console, so the path is fine)
- Homepage URL: https://anabastos.me/pokemon-showdown-multiplier/
- Support URL: https://github.com/anabastos/pokemon-showdown-multiplier/issues
- Mature content: No

## Privacy practices tab

### Single purpose
Shows, during battles on Pokémon Showdown (play.pokemonshowdown.com), the type-effectiveness multipliers of the active Pokémon and of each of the player's moves against the opposing Pokémon.

### Permission justifications
- **activeTab**: the popup asks the open battle tab to re-read the Pokémon on screen when the user clicks "refresh". It does not access any other tab.
- **storage**: stores locally a 7-day cache of each Pokémon's types, the summary shown in the popup, and whether the panel is open or closed. Nothing leaves the browser.
- **Host permission https://pokeapi.co/\***: fetches each Pokémon's types and base Speed from PokéAPI, a public API. It is the only external request.
- **Content script on https://play.pokemonshowdown.com/\***: reads the battle log and the move menu to draw the panel. It only runs on Showdown.

### Remote code
No. All code ships in the package; PokéAPI only returns data (JSON).

### Data usage
Collects no user data. Leave every data type unchecked and confirm the three certifications (data is not sold, not used for unrelated purposes, not used for creditworthiness).

### Privacy policy
If a URL is required, use https://anabastos.me/pokemon-showdown-multiplier/ (the permissions section explains what the extension does with data).
