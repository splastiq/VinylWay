import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('public/audio', { recursive: true });
await build({
  entryPoints: ['src/audio/vinyl-processor.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  outfile: 'public/audio/vinyl-processor.js',
  legalComments: 'eof',
  banner: { js: '/*! Contains SoundTouchJS Core 2.1.1 (MPL-2.0). See audio/NOTICE.txt and audio/MPL-2.0.txt. */' },
});
await copyFile('node_modules/@soundtouchjs/core/LICENSE', 'public/audio/MPL-2.0.txt');
