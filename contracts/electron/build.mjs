import { build } from 'esbuild';
const o = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
await Promise.all([['electron/main.ts', 'main'], ['electron/preload.ts', 'preload'], ['server/standalone.ts', 'server']].map(([i, n]) => build({ ...o, entryPoints: [i], outfile: `dist-electron/${n}.cjs` })));
