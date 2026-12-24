// Bundle the worker and its assets into one file, for hosts that take a single module.
import {build} from 'esbuild';
import {readFileSync, writeFileSync} from 'node:fs';
await build({
  entryPoints: ['src/worker.js'], outfile: 'dist/simpleresearch.mjs', bundle: true, format: 'esm', target: 'es2022',
  loader: {'.css': 'text', '.html': 'text', '.txt': 'text', '.woff2': 'binary', '.mp4': 'binary', '.jpg': 'binary'},
  plugins: [{name: 'client-text', setup(b) {
    b.onLoad({filter: /\.client\.js$/}, async a => ({contents: await (await import('node:fs/promises')).readFile(a.path, 'utf8'), loader: 'text'}));
  }}]
});
// Drizzle-style migrations need a marker between statements.
const sql = readFileSync('migrations/0001_init.sql', 'utf8').trim();
writeFileSync('dist/simpleresearch.sql', sql.replace(/;\n(?=\S)/g, ';\n--> statement-breakpoint\n') + '\n');
console.log('dist/simpleresearch.mjs, dist/simpleresearch.sql');
