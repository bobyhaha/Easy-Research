# Add Simple Research to cookharder.com

cookharder.com is one worker that Codex publishes through Sites. Simple Research can run inside it at `/simpleresearch/`, next to the private notes. The notes, their password and their tables stay as they are.

1. In this repo, run `npm install && npm run bundle`. This writes `dist/simpleresearch.mjs`, `dist/simpleresearch.sql` and `dist/simpleresearch_accounts.sql`.
2. Copy the first into the cookharder project as `worker/simpleresearch.mjs`. Copy the two SQL files into `drizzle/` under the next free numbers, in that order. Every table starts with `er_`, so none collide.
3. Route the new path before the existing handler runs. That handler rejects or redirects every other path. The import goes at the top of the file:

   ```js
   import simpleresearch from './simpleresearch.mjs';

   const {hostname, protocol, pathname} = new URL(request.url);
   if (hostname === 'cookharder.com' && protocol === 'https:' &&
       (pathname === '/simpleresearch' || pathname.startsWith('/simpleresearch/'))) {
     return simpleresearch.fetch(request, {
       DB: env.DB,
       SIGNUP_CODE: env.SIMPLERESEARCH_INVITE_CODE,
       BASE_PATH: '/simpleresearch',
       SITE_NAME: 'Simple Research'
     });
   }
   ```

   Put the route in `worker/handler.mjs`, at the top of `fetch`. `assemble.mjs` and `seal.mjs` regenerate `worker/index.js`, so edits there are lost.

   Publishing needs one file: `validate-artifact.mjs` can't follow a relative import. In `scripts/build.sh`, replace the `cp` of `worker/index.js` with `npx esbuild worker/index.js --bundle --format=esm --outfile=dist/server/index.js`.
4. Add the secret `SIMPLERESEARCH_INVITE_CODE`, the code people need to create an account. Use a different value from the notes password. Until it is set, nobody can join.
5. Publish, then check that `/simpleresearch/` loads, the video plays, creating an account works with the code and fails without it, and `/blog/learning-to-organize/` still asks for its password.

The landing page, guide and video are public. Projects, tasks and agents need an account.

## If the shared-password version is already published

1. Replace `worker/simpleresearch.mjs` with the new bundle, and add only `simpleresearch_accounts.sql` as the next migration. Do not edit the migration that already ran.
2. In `worker/handler.mjs`, replace the `BOARD_PASSWORD` line with the `SIGNUP_CODE` line above, set `SITE_NAME` to `Simple Research`, and add the new secret.
3. Everyone is signed out. People create an account with the invite code. Joining under the same name as before keeps their projects, tasks and agents, so do this before sharing the code. Agent tokens keep working.
