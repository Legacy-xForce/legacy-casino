# Assets and licences

Provenance of every visual and audio asset in the app. Add a row **before** an
asset lands (PLAN-EXPLOSIVO.md §6, PLAN-3D.md §6). No third-party game artwork,
logos, music or character designs — in particular no files, traced art or
recordings from Thunderkick's *Esqueleto Explosivo* games. We share the name by
group decision, and the slot follows the genre look of that game (stacked sugar
skulls carried by a headless band) with our own drawings (see the IP note in
PLAN-EXPLOSIVO.md).

## Esqueleto Explosivo

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Symbols: six sugar-skull characters (El Bigotes, La Rosa, El Chimuelo, El Rayo, La Flor, La Araña) and the Explosivo Wild | `src/shared/explosivo/skullArt.ts`, painted into the 3D atlas by `src/three/games/explosivo/symbols.ts` and drawn as SVG by `ExplosivoSymbol.vue` | Drawn for this project as path data, not copied or traced | Ours |
| Piñata scatter | `src/three/games/explosivo/symbols.ts`, `src/components/fallback/explosivo/ExplosivoSymbol.vue` | Drawn for this project in Canvas2D and inline SVG | Ours |
| Skeleton band: five headless musicians on barrels (guitar, maracas, jarana, violin, trumpet) | `src/three/games/explosivo/band.ts` (3D), `src/components/fallback/explosivo/SkeletonBand.vue` (2D) | Modelled and drawn in code for this project | Ours |
| Night village behind the reels and band | `src/shared/explosivo/villageArt.ts` | Painted in Canvas2D for this project | Ours |
| Music: "La Banda de Huesos", a 16-bar ranchera loop | `src/audio/fiesta.ts` | Composed for this project and synthesised in code; no samples, no quoted melody from the commercial game | Ours |
| 2D board, frame, multiplier numbers and banner styling | `src/components/fallback/Explosivo2D.vue`, `src/views/ExplosivoView.vue` | CSS written for this project | Ours |
| Skeleton voices: seven shouts (¡Eh!, ¡Olé!, ¡Órale!, ¡Ajúa!, ¡Ay ay ay!, the lady's ¡Ay! and a laugh) | `src/audio/gritos.ts` | Formant synthesis written for this project; no recordings, nothing taken from the commercial game | Ours |
| Game sounds (`tile-drop`, `skull-burst`, `skull-chorus`, `wild-boom`, `multiplier-up`, `free-spins`, `bonus-buy`, wins) | `src/audio/` | Web Audio synthesis at play time; no sample files or copied soundtrack | Ours |
| Día de Muertos night backdrop (violet sky, town, papel picado, marigolds) | `src/three/games/explosivo/backdrop.ts` | Painted in Canvas2D for this project (seeded detail), no copied artwork | Ours |
| 3D cabinet, symbol cut-outs, symbol atlas, multiplier numbers | `src/three/games/explosivo/`, `src/three/kit/tileGrid.ts` (C2) | Generated in TypeScript for this project | Ours |
| Textures | _none yet_ | _CC0 only (ambientCG / Poly Haven); list each file here_ | CC0 |

## Shared

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Sans font Jost | `@fontsource-variable/jost` | Fontsource package | SIL OFL 1.1 |
| UI icons | `@lucide/vue` | Lucide | ISC |
| Casino chips, sunset mark | `src/components/stage/hud/CasinoChip.vue`, `src/components/SunMark.vue`, `public/favicon.svg` | SVG drawn for this project | Ours |
