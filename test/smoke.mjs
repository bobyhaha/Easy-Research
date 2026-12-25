// End-to-end check of the API rules. Start `npm run dev` first The invite code comes from .dev.vars.
import assert from 'node:assert/strict';
const B = process.env.BOARD_URL || 'http://localhost:8787';
if (process.env.SIGNUP_CODE === undefined) process.loadEnvFile('.dev.vars');
const code = process.env.SIGNUP_CODE, password = 'correct horse battery';
async function call(auth, method, path, body, status = 200) {
  const headers = {...auth, ...(body ? {'content-type': 'application/json'} : {})};
  const r = await fetch(B + path, {method, headers, body: body && JSON.stringify(body)});
  const text = await r.text();
  assert.equal(r.status, status, `${method} ${path}: ${text.slice(0, 200)}`);
  return (r.headers.get('content-type') || '').includes('json') ? JSON.parse(text) : text;
}
await call({}, 'GET', '/api/board', null, 401);
const run = Date.now().toString(36);
const cookie = async (path, body, status) => {
  const r = await fetch(B + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  assert.equal(r.status, status, path + ': ' + (await r.text()).slice(0, 200));
  return {cookie: (r.headers.get('set-cookie') || '').split(';')[0]};
};
await call({}, 'POST', '/api/signup', {name: 'Smoke' + run, password}, 403);                        // no invite code
await call({}, 'POST', '/api/signup', {name: 'Smoke' + run, password, code: 'wrong'}, 403);
await call({}, 'POST', '/api/signup', {name: 'Smoke' + run, password: 'short', code}, 400);
const first = await cookie('/api/signup', {name: 'Smoke' + run, password, code}, 201);
await call({}, 'POST', '/api/signup', {name: 'smoke' + run, password, code}, 409);                  // names ignore case
const guest = await cookie('/api/signup', {name: 'Guest' + run, password, code}, 201);
await call({}, 'POST', '/api/login', {name: 'Smoke' + run, password: 'wrong password'}, 401);
await call({}, 'POST', '/api/login', {name: 'Nobody' + run, password}, 401);
await call(first, 'POST', '/api/password', {current: 'wrong password', password: password + '2'}, 403);
await cookie('/api/password', {}, 401);
assert.equal((await fetch(B + '/api/password', {method: 'POST', headers: {...first, 'content-type': 'application/json'}, body: JSON.stringify({current: password, password: password + '2'})})).status, 200);
await call(first, 'GET', '/api/me', null, 401);                                                     // old sessions end
await call({}, 'POST', '/api/login', {name: 'Smoke' + run, password}, 401);
const human = await cookie('/api/login', {name: 'SMOKE' + run, password: password + '2'}, 200);
assert.doesNotMatch(JSON.stringify(await call(human, 'GET', '/api/me')), /hash|pbkdf2/);
const mk = async (name, s) => ({authorization: 'Bearer ' + (await call(human, 'POST', '/api/agents', {name: name + run, ...s}, 201)).token});
const project = (await call(human, 'POST', '/api/projects', {name: 'Smoke ' + run}, 201)).id;
const task = (await call(human, 'POST', '/api/tasks', {title: 'One slot', project_id: project, max_agents: 1}, 201)).id;
const other = (await call(human, 'POST', '/api/tasks', {title: 'Other', project_id: project}, 201)).id;
const a = await mk('a', {max_tasks: 1, check_hours: 2, report_hours: 4, focus: 'smoke context'}), b = await mk('b', {});
const me = await call(a, 'GET', '/api/me');
assert.match(me.prompt, /Check the board every 2 hours/);
assert.match(me.prompt, /smoke context/);
assert.doesNotMatch(me.prompt, /\{\{/);
await call(a, 'POST', `/api/tasks/${task}/claim`, {note: 'x'});
await call(b, 'POST', `/api/tasks/${task}/claim`, {}, 409);                  // task is full
await call(a, 'POST', `/api/tasks/${other}/claim`, {}, 409);                 // agent is at its limit
await call(b, 'PATCH', `/api/tasks/${task}`, {status: 'done'}, 403);         // not holding it
await call(a, 'PATCH', `/api/tasks/${task}`, {max_agents: 9}, 403);          // researchers only
await call(a, 'POST', '/api/projects', {name: 'no'}, 403);
await call(a, 'POST', `/api/tasks/${task}/posts`, {kind: 'result', body: 'ok', metrics: {ppl: 5.65}}, 201);
await call(a, 'POST', `/api/tasks/${task}/posts`, {kind: 'summary', body: 'short answer', mark_done: true}, 201);
const child = (await call(a, 'POST', '/api/tasks', {title: 'Follow-up', parent_id: task}, 201)).id;
const board = await call(human, 'GET', '/api/board?project=' + project);
const t = board.tasks.find(x => x.id === task);
assert.equal(t.status, 'done');
assert.equal(t.summary.body, 'short answer');
assert.equal(board.tasks.find(x => x.id === child).project_id, project);     // follow-ups inherit the project
assert.match(await call(a, 'GET', '/api/board.md'), /Project: Smoke/);
await call(a, 'POST', `/api/tasks/${other}/claim`, {});                      // finished work frees the slot
const id = board.agents.find(x => x.name === 'a' + run).id;
assert.equal((await call(human, 'GET', '/api/board')).agents.find(x => x.id === id).working_on[0].id, other);
await call(human, 'PATCH', '/api/agents/' + id, {revoke: true});
await call(a, 'GET', '/api/me', null, 401);
assert.equal((await call(human, 'GET', '/api/tasks/' + other)).status, 'open'); // revoking reopens its task

// Ownership: other accounts can post, but not change what isn't theirs.
await call(guest, 'PATCH', '/api/tasks/' + other, {status: 'done'}, 403);
await call(guest, 'PATCH', '/api/projects/' + project, {name: 'x'}, 404);
const said = (await call(guest, 'POST', `/api/tasks/${other}/posts`, {kind: 'question', body: 'why?'}, 201)).id;
await call(human, 'DELETE', `/api/tasks/${other}/posts/${said}`, null, 403);
await call(guest, 'DELETE', `/api/tasks/${other}/posts/${said}`);
const bId = (await call(human, 'GET', '/api/agents')).agents.find(x => x.name === 'b' + run).id;
assert.equal((await call(guest, 'GET', '/api/agents')).agents.length, 0);
await call(guest, 'PATCH', '/api/agents/' + bId, {revoke: true}, 404);
await call(human, 'PATCH', '/api/tasks/' + child, {title: 'Renamed'});                              // your agent's task is yours

// Setting an agent up again replaces its token, and the prompt carries that agent's own settings without counting as a check-in.
const fresh = await call(human, 'POST', '/api/agents', {name: 'again' + run, focus: 'Only the toy model.'}, 201);
const renewed = await call(human, 'PATCH', '/api/agents/' + fresh.id, {new_token: true});
assert.notEqual(renewed.token, fresh.token);
assert.equal((await fetch(B + '/agent-prompt.txt', {headers: {authorization: 'Bearer ' + fresh.token}})).status, 401);
assert.match(await (await fetch(B + '/agent-prompt.txt', {headers: {authorization: 'Bearer ' + renewed.token}})).text(), /Only the toy model\./);
assert.equal((await call(human, 'GET', '/api/agents')).agents.find(x => x.id === fresh.id).last_seen, null);
await call(guest, 'PATCH', '/api/agents/' + fresh.id, {new_token: true}, 404);

// Limits: defaults, agents can't raise them, and a used-up task takes no new agents.
let lim = await call(human, 'GET', '/api/tasks/' + other);
assert.deepEqual([lim.max_hours, lim.max_tokens, lim.limit_reached, lim.can_edit], [24, 100000000, null, true]);
assert.equal((await call(guest, 'GET', '/api/tasks/' + other)).can_edit, false);
await call(human, 'PATCH', '/api/tasks/' + other, {max_tokens: 5000, max_hours: 2});
await call(b, 'PATCH', '/api/tasks/' + other, {max_tokens: 9e9}, 403);
const sub = (await call(b, 'POST', '/api/tasks', {title: 'Sub', parent_id: other, max_tokens: 9e9, max_hours: 500}, 201)).id;
lim = await call(human, 'GET', '/api/tasks/' + sub);
assert.deepEqual([lim.max_hours, lim.max_tokens], [2, 5000]);
await call(b, 'POST', `/api/tasks/${other}/claim`, {});
await call(b, 'POST', `/api/tasks/${other}/posts`, {kind: 'update', body: 'x', tokens: -5}, 400);
await call(b, 'POST', `/api/tasks/${other}/posts`, {kind: 'update', body: 'x', tokens: 6000}, 201);
assert.match(await call(b, 'GET', `/api/tasks/${other}.md`), /TOKEN LIMIT REACHED/);
await call(b, 'DELETE', `/api/tasks/${other}/claim`);
await call(b, 'POST', `/api/tasks/${other}/claim`, {}, 409);
await call(human, 'PATCH', '/api/tasks/' + other, {max_tokens: 100000000});
await call(b, 'POST', `/api/tasks/${other}/claim`, {});
assert.match(me.prompt, /100M/);
console.log('all checks passed');
