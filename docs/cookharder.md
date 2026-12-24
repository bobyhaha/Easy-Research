# Add Cooking Hard to cookharder.com

cookharder.com is one worker that Codex publishes through Sites. Cooking Hard runs inside it at `/cookinghard/`, next to the private notes. The notes, their password and their tables stay as they are.

The file names still say `simpleresearch`, the board's earlier name, so they replace the ones already in the cookharder project.

1. In this repo, run `npm install && npm run bundle`. This writes `dist/simpleresearch.mjs`, `dist/simpleresearch.sql` and `dist/simpleresearch_accounts.sql`.
2. Copy the first into the cookharder project as `worker/simpleresearch.mjs`. Copy the two SQL files into `drizzle/` under the next free numbers, in that order. Every table starts with `er_`, so none collide.
3. Route the new path before the existing handler runs. That handler rejects or redirects every other path. The import goes at the top of the file:

   ```js
   import cookingHard from './simpleresearch.mjs';

   const {hostname, protocol, pathname} = new URL(request.url);
   // The board lives at /cookinghard. /simpleresearch was its first address, and agents may still call it.
   const base = ['/cookinghard', '/simpleresearch'].find(p => pathname === p || pathname.startsWith(p + '/'));
   if (hostname === 'cookharder.com' && protocol === 'https:' && base) {
     if (/^\/simpleresearch\/?$/.test(pathname)) return Response.redirect('https://cookharder.com/cookinghard/', 308);
     return cookingHard.fetch(request, {
       DB: env.DB,
       SIGNUP_CODE: env.COOKINGHARD_INVITE_CODE,
       BASE_PATH: base,
       SITE_NAME: 'Cooking Hard'
     });
   }
   ```

   Put the route in `worker/handler.mjs`, at the top of `fetch`. `assemble.mjs` and `seal.mjs` regenerate `worker/index.js`, so edits there are lost.

   Publishing needs one file: `validate-artifact.mjs` can't follow a relative import. In `scripts/build.sh`, replace the `cp` of `worker/index.js` with `npx esbuild worker/index.js --bundle --format=esm --outfile=dist/server/index.js`.
4. Add the secret `COOKINGHARD_INVITE_CODE`, the code people need to create an account. Use a different value from the notes password. Until it is set, nobody can join.
5. Publish, then check that `/cookinghard/` loads, `/simpleresearch/` redirects to it, the video plays, creating an account works with the code and fails without it, and `/blog/learning-to-organize/` still asks for its password.

The landing page, guide and video are public. Projects, tasks and agents need an account.

## If the shared-password version is already published

1. Replace `worker/simpleresearch.mjs` with the new bundle, and add only `simpleresearch_accounts.sql` as the next migration. Do not edit the migration that already ran.
2. In `worker/handler.mjs`, replace the old `/simpleresearch` route and its import with the code above. Both addresses use the same database, so nothing moves.
3. Add the secret `COOKINGHARD_INVITE_CODE`. The old `SIMPLERESEARCH_PASSWORD` is no longer used.
4. Publish and make the checks above. Everyone is signed out. People create an account with the invite code. Joining under the same name as before keeps their projects, tasks and agents, so do this before sharing the code. Agent tokens keep working.
