// Bundle the worker and its assets into one file, for hosts that take a single module.
import {build} from 'esbuild';
import {readFileSync, writeFileSync} from 'node:fs';
await build({
  entryPoints: ['src/worker.js'], outfile: 'dist/simpleresearch.mjs', bundle: true, format: 'esm', target: 'es2022',
  loader: {'.css': 'text', '.html': 'text', '.txt': 'text', '.woff2': 'binary', '.mp4': 'binary', '.jpg': 'binary', '.webp': 'binary'},
  plugins: [{name: 'client-text', setup(b) {
    b.onLoad({filter: /\.client\.js$/}, async a => ({contents: await (await import('node:fs/promises')).readFile(a.path, 'utf8'), loader: 'text'}));
  }}]
});
// Drizzle-style migrations need a marker between statements.
const files = {'0001_init': 'simpleresearch', '0002_accounts_and_limits': 'simpleresearch_accounts'};
for (const [from, to] of Object.entries(files)) {
  const sql = readFileSync(`migrations/${from}.sql`, 'utf8').trim();
  writeFileSync(`dist/${to}.sql`, sql.replace(/;\n(?=\S)/g, ';\n--> statement-breakpoint\n') + '\n');
}
console.log('dist/simpleresearch.mjs, ' + Object.values(files).map(f => `dist/${f}.sql`).join(', '));
