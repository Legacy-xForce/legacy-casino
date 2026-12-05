/** Bundles the server and the shared rules it imports; packages stay in node_modules. */
import { build } from 'esbuild'

await build({
  entryPoints: ['src/index.ts', 'src/reconcile.ts', 'src/flows.ts'],
  outdir: 'dist',
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node26',
  sourcemap: true,
  logLevel: 'info',
})
