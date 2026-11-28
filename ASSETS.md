# Assets and licences

Provenance of every visual and audio asset in the app. Add a row **before** an
asset lands (PLAN-EXPLOSIVO.md §6, PLAN-3D.md §6). No third-party game artwork,
logos, music or character designs — in particular nothing from Thunderkick's
*Esqueleto Explosivo* games, whose name we share by group decision only
(see the IP note in PLAN-EXPLOSIVO.md).

## Esqueleto Explosivo

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Symbols: calavera (sugar skull), guitarra, trompeta, tequila, cempasúchil, vela, Explosivo Wild, piñata scatter | `src/components/fallback/explosivo/ExplosivoSymbol.vue` | Drawn by hand for this project as inline SVG paths | Ours |
| 2D board, frame, tile and banner styling | `src/components/fallback/Explosivo2D.vue`, `src/views/ExplosivoView.vue` | CSS written for this project | Ours |
| Game sounds (`tile-drop`, `cluster-pop`, `skull-chorus`, `wild-boom`, `multiplier-up`, `free-spins`, `bonus-buy`, wins) | `src/audio/` | Web Audio synthesis at play time; no sample files or copied soundtrack | Ours |
| Día de Muertos night backdrop (violet sky, town, papel picado, marigolds) | `src/three/games/explosivo/backdrop.ts` | Painted in Canvas2D for this project (seeded detail), no copied artwork | Ours |
| 3D cabinet, tile meshes, symbol atlas | `src/three/games/explosivo/`, `src/three/kit/tileGrid.ts` (C2) | _to be added: generated in TypeScript or checked-in `bpy` scripts_ | Ours |
| Textures | _none yet_ | _CC0 only (ambientCG / Poly Haven); list each file here_ | CC0 |

## Shared

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Display font Bodoni Moda | `@fontsource-variable/bodoni-moda` | Fontsource package | SIL OFL 1.1 |
| Sans font Jost | `@fontsource-variable/jost` | Fontsource package | SIL OFL 1.1 |
| UI icons | `@lucide/vue` | Lucide | ISC |
| Casino chips, Art Deco fan | `src/components/stage/hud/CasinoChip.vue`, `src/components/DecoFan.vue` | SVG drawn for this project | Ours |
