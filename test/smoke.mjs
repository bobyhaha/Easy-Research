// End-to-end check of the API rules. Start `npm run dev` first (BOARD_PASSWORD comes from .dev.vars).
import assert from 'node:assert/strict';
const B = process.env.BOARD_URL || 'http://localhost:8787';
if (process.env.BOARD_PASSWORD === undefined) process.loadEnvFile('.dev.vars');
const password = process.env.BOARD_PASSWORD;
assert.ok(password, 'Set BOARD_PASSWORD in .dev.vars or the environment');
async function call(auth, method, path, body, status = 200) {
  const headers = {...auth, ...(body ? {'content-type': 'application/json'} : {})};
  const r = await fetch(B + path, {method, headers, body: body && JSON.stringify(body)});
  const text = await r.text();
  assert.equal(r.status, status, `${method} ${path}: ${text.slice(0, 200)}`);
  return (r.headers.get('content-type') || '').includes('json') ? JSON.parse(text) : text;
}
await call({}, 'GET', '/api/board', null, 401);
await call({}, 'POST', '/api/login', {name: 'Smoke', password: 'wrong'}, 401);
const login = await fetch(B + '/api/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({name: 'Smoke', password})});
assert.equal(login.status, 200);
const human = {cookie: login.headers.get('set-cookie').split(';')[0]};
const run = Date.now().toString(36);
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
console.log('all checks passed');
