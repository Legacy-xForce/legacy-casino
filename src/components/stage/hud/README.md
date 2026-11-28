# HUD primitives

DOM controls that sit over the 3D stage. Everything here is keyboard operable,
uses theme tokens from `src/style.css`, and works at 390px portrait (44px targets,
safe-area insets). Live reference: `/hud` in dev (`/hud?banner=big`).

```ts
import { GameShell, ActionButton, ResultBanner, ChipTray } from '@/components/stage/hud'
```

## GameShell

Full-viewport frame for an immersive game route. Make it the root of the view.

| Prop | Type | Default | |
| :--- | :--- | :--- | :--- |
| `title` | `string` | required | Rendered as the page `<h1>` (display serif) |
| `backTo` | `string` | `'/'` | Back button, shown below 1024px where the rail is hidden |
| `drawerTitle` | `string` | `'Rules'` | Heading of the drawer and label of its button |
| `v-model:drawer` | `boolean` | `false` | Open state of the #drawer panel |

| Slot | Placement | Notes |
| :--- | :--- | :--- |
| `#stage` | Fills the frame, behind everything | Put `GameStage` / canvas here. Children get 100% w/h |
| `#info` | Top left, on a glass plate | Round info: "Table 2 · Hand #41". Keep it short; truncates on phones |
| `#status` | Top right, on a glass plate | Timer, seat count, phase. Same length advice |
| `#banner` | Centre of the free area | Wrapper is `aria-live="polite"`. Put `ResultBanner` here with `v-if` |
| `#actions` | Bottom bar over a dark scrim | `ChipTray` plus a `.hud-actions` group of `ActionButton`s |
| `#drawer` | Slide-over (bottom sheet on phones) | Rules / paytable. `h3`, `p`, `ul`, `table` are pre-styled |

Event `insets` → `{ top, bottom }` in px: the HUD's top and bottom heights. The same
values are set as `--hud-top` / `--hud-bottom` on the frame. Use them to keep the
scene's subject clear of the HUD. Exposed: `openDrawer()`, `insets`.

The shell also renders balance (wallet), sound toggle and the chat/activity drawer
button, so views do not add their own. Do not render another `<h1>`.

```vue
<GameShell title="Blackjack" v-model:drawer="rulesOpen" @insets="stage?.setInsets($event)">
  <template #stage><GameStage ref="stage" game="blackjack" /></template>
  <template #info>Table 2 · Hand <span class="tabular">#41</span></template>
  <template #status><span class="text-brass">Your turn</span> · 0:12</template>
  <template #banner>
    <ResultBanner v-if="result" :tier="result.tier" :amount="result.win" :detail="result.text" @dismiss="result = null" />
  </template>
  <template #actions>
    <ChipTray v-model="table.bet" :max="5000" :disabled="table.inRound" />
    <div class="hud-actions">
      <ActionButton variant="primary" hotkey="h" @click="table.hit()">Hit</ActionButton>
      <ActionButton hotkey="s" @click="table.stand()">Stand</ActionButton>
      <ActionButton hotkey="d" :sub="`${table.bet} chips`" @click="table.double()">Double</ActionButton>
    </div>
  </template>
  <template #drawer>
    <h3>Payouts</h3>
    <table><tbody><tr><th>Blackjack</th><td>3 to 2</td></tr></tbody></table>
  </template>
</GameShell>
```

## ActionButton

| Prop | Type | Default | |
| :--- | :--- | :--- | :--- |
| `variant` | `'primary' \| 'secondary' \| 'danger' \| 'quiet'` | `'secondary'` | Brushed brass, lacquer, oxblood, text |
| `size` | `'md' \| 'lg'` | `'md'` | 48px / 56px tall |
| `round` | `boolean` | `false` | 84px circular button (slots Spin) |
| `disabled` | `boolean` | `false` | |
| `hotkey` | `string` | — | One key: `'h'`, `'Enter'`, `' '` (Space). Ignored while typing or in a dialog. Shown as a key cap on desktop |
| `sub` | `string` | — | Second line, e.g. `"100 chips"` |
| `sound` | `SfxName \| false` | `'ui-tap'` | Played on press |

Slots: default (label), `#icon`. Emits `click` (also fired by the hotkey).
Inside `.hud-actions` buttons share the width equally on phones.

## ResultBanner

Mount with `v-if` inside `#banner` once the outcome is shown. The amount counts up
(instant with reduced motion); screen readers get one sentence immediately.

| Prop | Type | Default | |
| :--- | :--- | :--- | :--- |
| `tier` | `'lose' \| 'push' \| 'small' \| 'big' \| 'huge'` | required | Quiet plate / brass plate / sunburst medallion / full-width band |
| `title` | `string` | per tier | "No win", "Push", "Win", "Big win", "Huge win" |
| `amount` | `number` | — | Chips won; shown for small/big/huge |
| `detail` | `string` | — | "Blackjack pays 3 to 2" |
| `sound` | `boolean` | `false` | Play win-small/big/huge or lose. Off because scenes usually own the sound |
| `dismissible` | `boolean` | `true` | Click / Enter / Space emits `dismiss` |

Use a `:key` (round id) so a new result re-runs the entrance and count-up.

## ChipTray (`@/components/ChipTray.vue`)

`v-model` is the bet amount. **Chips add to the bet** (capped at `max`), as at a table.

| Prop | Type | Default | |
| :--- | :--- | :--- | :--- |
| `max` | `number` | `5000` | Cap; also what Max sets |
| `chips` | `number[]` | `[10, 50, 100, 500, 1000]` | Denominations |
| `disabled` | `boolean` | `false` | Lock during a round |
| `lastBet` | `number` | — | What Rebet restores. Without it, Rebet restores the last non-zero bet seen (including one the game reset to 0) |
| `label` | `string` | `'Bet'` | |

Tools: Undo (one step), Clear, Rebet, Max. Plays `chip-place` / `chip-collect`.

## Smaller pieces

- `CasinoChip` — `value`, `size` (px). SVG clay chip with the house fan; object colours, not themed.
- `SoundToggle` — visible mute (`aria-pressed`), persisted in localStorage, drives `sfx.setMuted`. Already in GameShell.
- `SlideOver` — `v-model:open`, `title`, `width`; modal with Esc, focus trap and focus return.
- `shell.ts` — `shell` (reactive: `socialOpen`, `muted`, `gameShells`), `setMuted()`, `tap(name)`, `installAudioUnlock()` (calls `sfx.unlock()` on the first pointer/key gesture; App and GameShell call it).

## CSS helpers (style.css)

`.hud-plate` (glass plate over the stage), `.hud-icon-btn` (44px icon button),
`.hud-actions` (equal-width button group), `.tabular`, `.label`, `.label-deco`,
`.h-display`, `.rule`, `.felt`. Colours: Tailwind `brass`, `brass-hi`, `felt`,
`oxblood`, `ink`, `muted`, and outcome colours `win`, `gold`, `lose`.
