# Assets and licences

Provenance of every visual and audio asset in the app. Add a row **before** an
asset lands (PLAN.md §11.2). No third-party game artwork,
logos, music or character designs — in particular no files, traced art or
recordings from Thunderkick's *Esqueleto Explosivo* games. We share the name by
group decision, and the slot follows the genre look of that game (stacked sugar
skulls carried by a headless band) with our own drawings (see the IP note in
PLAN.md §7.3).

## Esqueleto Explosivo

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Symbols: six sugar-skull characters (El Bigotes, La Rosa, El Chimuelo, El Rayo, La Flor, La Araña) and the Explosivo Wild | `src/client/src/shared/explosivo/skullArt.ts`, painted into the 3D atlas by `src/client/src/three/games/explosivo/symbols.ts` and drawn as SVG by `ExplosivoSymbol.vue` | Drawn for this project as path data, not copied or traced | Ours |
| Piñata scatter | `src/client/src/three/games/explosivo/symbols.ts`, `src/client/src/components/fallback/explosivo/ExplosivoSymbol.vue` | Drawn for this project in Canvas2D and inline SVG | Ours |
| Skeleton band: five headless musicians on barrels (guitar, maracas, jarana, violin, trumpet) | `src/client/src/three/games/explosivo/band.ts` (3D), `src/client/src/components/fallback/explosivo/SkeletonBand.vue` (2D) | Modelled and drawn in code for this project | Ours |
| Night village behind the reels and band | `src/client/src/shared/explosivo/villageArt.ts` | Painted in Canvas2D for this project | Ours |
| Music: "La Banda de Huesos", a 16-bar ranchera loop | `src/client/src/audio/fiesta.ts` | Composed for this project and synthesised in code; no samples, no quoted melody from the commercial game | Ours |
| 2D board, frame, multiplier numbers and banner styling | `src/client/src/components/fallback/Explosivo2D.vue`, `src/client/src/views/ExplosivoView.vue` | CSS written for this project | Ours |
| Skeleton voices: seven shouts (¡Eh!, ¡Olé!, ¡Órale!, ¡Ajúa!, ¡Ay ay ay!, the lady's ¡Ay! and a laugh) | `src/client/src/audio/gritos.ts` | Formant synthesis written for this project; no recordings, nothing taken from the commercial game | Ours |
| Game sounds (`tile-drop`, `skull-burst`, `skull-chorus`, `wild-boom`, `multiplier-up`, `free-spins`, `bonus-buy`, wins) | `src/client/src/audio/` | Web Audio synthesis at play time; no sample files or copied soundtrack | Ours |
| Día de Muertos night backdrop (violet sky, town, papel picado, marigolds) | `src/client/src/three/games/explosivo/backdrop.ts` | Painted in Canvas2D for this project (seeded detail), no copied artwork | Ours |
| 3D cabinet, symbol cut-outs, symbol atlas, multiplier numbers | `src/client/src/three/games/explosivo/`, `src/client/src/three/kit/tileGrid.ts`  | Generated in TypeScript for this project | Ours |
| Textures | _none yet_ | _CC0 only (ambientCG / Poly Haven); list each file here_ | CC0 |

## Shared

| Asset | File(s) | Source | Licence |
| :--- | :--- | :--- | :--- |
| Sans font Jost | `@fontsource-variable/jost` | Fontsource package | SIL OFL 1.1 |
| UI icons | `@lucide/vue` | Lucide | ISC |
| Casino chips, sunset mark | `src/client/src/components/stage/hud/CasinoChip.vue`, `src/client/src/components/SunMark.vue`, `src/client/public/favicon.svg` | SVG drawn for this project | Ours |
