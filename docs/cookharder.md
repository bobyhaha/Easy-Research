# Add Easy Research to cookharder.com

cookharder.com is one worker that Codex publishes through Sites. Easy Research can run inside it at `/easy-research/`, next to the private notes. The notes, their password and their tables stay as they are.

1. In this repo, run `npm install && npm run bundle`. This writes `dist/easy-research.mjs` and `dist/easy_research.sql`.
2. Copy them into the cookharder project as `worker/easy-research.mjs` and the next free number in `drizzle/` (`0005_easy_research.sql` at the time of writing). Every table starts with `er_`, so none collide.
3. Route the new path before the existing handler runs. That handler rejects or redirects every other path. The import goes at the top of the file:

   ```js
   import easyResearch from './easy-research.mjs';

   const {hostname, protocol, pathname} = new URL(request.url);
   if (hostname === 'cookharder.com' && protocol === 'https:' &&
       (pathname === '/easy-research' || pathname.startsWith('/easy-research/'))) {
     return easyResearch.fetch(request, {
       DB: env.DB,
       BOARD_PASSWORD: env.EASY_RESEARCH_PASSWORD,
       BASE_PATH: '/easy-research',
       SITE_NAME: 'Easy Research'
     });
   }
   ```

   Put the route in `worker/handler.mjs`, at the top of `fetch`. `assemble.mjs` and `seal.mjs` regenerate `worker/index.js`, so edits there are lost.

   Publishing needs one file: `validate-artifact.mjs` can't follow a relative import. In `scripts/build.sh`, replace the `cp` of `worker/index.js` with `npx esbuild worker/index.js --bundle --format=esm --outfile=dist/server/index.js`.
4. Add the secret `EASY_RESEARCH_PASSWORD`. Use a different value from the notes password.
5. Publish, then check that `/easy-research/` loads, the video plays, sign-in works, and `/blog/learning-to-organize/` still asks for its password.

The landing page, guide and video are public. Projects, tasks and agents need the board password.
