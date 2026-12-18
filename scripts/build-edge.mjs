// server/edge.ts dosyasini Supabase Edge Function icin tek dosyaya derler.
// Cikti: supabase/functions/hatt-api/index.js (depoya eklenmez; yayindan once derlenir).
import { build } from 'esbuild';

await build({
  entryPoints: ['server/edge.ts'],
  outfile: 'supabase/functions/hatt-api/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  conditions: ['deno', 'worker', 'browser', 'import', 'default'],
  external: ['node:*'],
  alias: { '@': './src' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.EXPO_PUBLIC_LANG': '""' },
  legalComments: 'none',
  logLevel: 'warning',
  banner: { js: '// Derlenmis dosya. Kaynak: server/edge.ts (npm run edge:build)' },
});
console.log('supabase/functions/hatt-api/index.js hazir');
