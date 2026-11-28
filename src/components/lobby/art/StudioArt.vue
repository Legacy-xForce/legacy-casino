<script setup lang="ts">
import StudioWheel from './StudioWheel.vue'

/** Crazy Time, the loud room: LED wall, beams, glossy floor, and the wheel itself. */
defineProps<{ angle: number; spinning: boolean }>()
</script>

<template>
  <div class="studio" :class="{ 'studio--spinning': spinning }">
    <div class="studio__led"><div class="studio__dots" /></div>
    <div class="studio__beams">
      <span class="beam beam--a" />
      <span class="beam beam--b" />
      <span class="beam beam--c" />
      <span class="beam beam--d" />
    </div>
    <div class="studio__floor" />
    <div class="studio__halo" />
    <div class="studio__wheel">
      <StudioWheel :angle="angle" />
    </div>
    <div class="studio__floorglow" />
  </div>
</template>

<style scoped>
.studio {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background:
    radial-gradient(60% 80% at 74% 38%, #2b0d3c 0%, #13061d 45%, #060309 78%),
    #060309;
}

/* LED wall: a dot matrix lit by a slow colour sweep, fading out toward the edges. */
.studio__led {
  position: absolute;
  inset: -4% -4% 22% 18%;
  -webkit-mask-image: radial-gradient(70% 75% at 68% 48%, #000 25%, transparent 78%);
  mask-image: radial-gradient(70% 75% at 68% 48%, #000 25%, transparent 78%);
  transform: translate3d(calc(var(--mx) * 4px), calc(var(--my) * 3px), 0);
  transition: transform 0.6s var(--ease-out-quint);
}
.studio__dots {
  position: absolute;
  inset: 0;
  opacity: 0.75;
  background: linear-gradient(100deg, #ff2a8a 0%, #7a3cff 32%, #19d3ff 52%, #7a3cff 70%, #ff2a8a 100%) 0 0 / 200% 100%;
  -webkit-mask: radial-gradient(circle at 50% 50%, #000 1.15px, transparent 1.9px) 0 0 / 8px 8px;
  mask: radial-gradient(circle at 50% 50%, #000 1.15px, transparent 1.9px) 0 0 / 8px 8px;
  animation: sweep 18s linear infinite;
}
@keyframes sweep {
  to {
    background-position: -200% 0;
  }
}

.studio__beams {
  position: absolute;
  inset: 0;
  mix-blend-mode: screen;
  transform: translate3d(calc(var(--mx) * 10px), 0, 0);
  transition: transform 0.6s var(--ease-out-quint);
}
.beam {
  position: absolute;
  top: -12%;
  width: 18%;
  height: 120%;
  transform-origin: 50% 0;
  clip-path: polygon(44% 0, 56% 0, 100% 100%, 0 100%);
  filter: blur(6px);
  opacity: 0.32;
  animation: sway 11s ease-in-out infinite alternate;
}
.beam--a {
  left: 44%;
  background: linear-gradient(180deg, #ffd9a8, transparent 75%);
  --from: -26deg;
  --to: -14deg;
}
.beam--b {
  left: 58%;
  background: linear-gradient(180deg, #ff2a8a, transparent 70%);
  --from: -8deg;
  --to: 6deg;
  animation-delay: -4s;
  opacity: 0.38;
}
.beam--c {
  left: 72%;
  background: linear-gradient(180deg, #19d3ff, transparent 70%);
  --from: 10deg;
  --to: -4deg;
  animation-delay: -7s;
}
.beam--d {
  left: 86%;
  background: linear-gradient(180deg, #fff4e6, transparent 65%);
  --from: 24deg;
  --to: 12deg;
  animation-delay: -2s;
  opacity: 0.2;
}
@keyframes sway {
  from {
    transform: rotate(var(--from));
  }
  to {
    transform: rotate(var(--to));
  }
}

.studio__floor {
  position: absolute;
  inset: auto 0 0 0;
  height: 24%;
  background:
    repeating-linear-gradient(90deg, rgb(255 255 255 / 0.025) 0 1px, transparent 1px 64px),
    linear-gradient(180deg, #120818 0%, #050307 100%);
  border-top: 1px solid rgb(255 196 119 / 0.22);
  -webkit-mask-image: linear-gradient(90deg, transparent 30%, #000 62%);
  mask-image: linear-gradient(90deg, transparent 30%, #000 62%);
}

.studio__halo {
  position: absolute;
  width: 60%;
  aspect-ratio: 1;
  right: -2%;
  top: -6%;
  background: radial-gradient(circle, rgb(255 164 36 / 0.32), rgb(255 42 138 / 0.12) 42%, transparent 68%);
  transform: translate3d(calc(var(--mx) * -6px), calc(var(--my) * -4px), 0);
}

.studio__wheel {
  position: absolute;
  width: min(500px, 54%);
  aspect-ratio: 456 / 466;
  right: 7%;
  top: 22px;
  filter: drop-shadow(0 30px 40px rgb(0 0 0 / 0.7));
  transform: translate3d(calc(var(--mx) * -7px), calc(var(--my) * -5px), 0);
  transition: transform 0.6s var(--ease-out-quint);
}

/* Coloured spill from the enamel onto the floor. */
.studio__floorglow {
  position: absolute;
  inset: auto 0 0 0;
  height: 24%;
  background:
    radial-gradient(40% 60% at 68% 0%, rgb(255 42 138 / 0.28), transparent 70%),
    radial-gradient(30% 50% at 82% 0%, rgb(25 211 255 / 0.18), transparent 70%),
    radial-gradient(22% 40% at 60% 0%, rgb(255 196 119 / 0.22), transparent 70%);
  mix-blend-mode: screen;
  pointer-events: none;
}

.studio--spinning .studio__dots {
  animation-duration: 4s;
}

@container (max-width: 560px) {
  .studio__led {
    inset: -4% -10% 30% -10%;
    -webkit-mask-image: radial-gradient(70% 70% at 50% 40%, #000 25%, transparent 78%);
    mask-image: radial-gradient(70% 70% at 50% 40%, #000 25%, transparent 78%);
  }
  .studio__wheel {
    width: 104%;
    right: auto;
    left: -2%;
    top: 14px;
  }
  .studio__halo {
    width: 120%;
    right: -10%;
    top: -14%;
  }
  .studio__floor,
  .studio__floorglow {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .studio__dots,
  .beam {
    animation: none;
  }
  .studio__led,
  .studio__beams,
  .studio__halo,
  .studio__wheel {
    transform: none;
  }
}
</style>
