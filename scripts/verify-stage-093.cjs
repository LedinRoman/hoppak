const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const origin = 'https://staging.76-13-250-251.sslip.io';

async function api(path, token, body, expected = body === undefined ? 200 : 201) {
  const headers = token ? { authorization: 'Bearer ' + token } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST', headers,
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, expected, path);
  return response.json();
}

function client(suffix) {
  const ws = new WebSocket(origin.replace('https:', 'wss:') + '/ws' + suffix);
  const messages = [];
  ws.addEventListener('message', ({ data }) => messages.push(JSON.parse(data)));
  return {
    close: () => ws.close(),
    send: (event, data = {}) => ws.send(JSON.stringify({ event, data })),
    async wait(event, predicate = () => true) {
      for (let i = 0; i < 150; i++) {
        const index = messages.findIndex((message) => message.event === event && predicate(message.data));
        if (index >= 0) return messages.splice(index, 1)[0].data;
        if (ws.readyState === WebSocket.CLOSED) break;
        await delay(50);
      }
      throw new Error(`Missing WebSocket event ${event} on /ws${suffix}`);
    },
  };
}

async function checkRooms(suffix, host, guest) {
  const a = client(suffix), b = client(suffix);
  try {
    await Promise.all([a.wait('hello'), b.wait('hello')]);
    const gen = 'stage-smoke-093';
    a.send('create', { name: 'Stage test', kind: 5, g: gen, pt: host.token });
    const room = await a.wait('room');
    assert.match(room.instance, /^[a-f0-9]{16}$/);
    a.send('start');
    assert.equal((await a.wait('err')).code, 'NEED_PLAYERS');
    await api('profile/social/invite', host.token, { peer: guest.profile.id, roomCode: room.code, roomInstance: room.instance });
    const inbox = (await api('profile/social', guest.token)).social;
    assert.equal(inbox.invites.length, 1);
    const invite = inbox.invites[0].id;
    const joined = await api('profile/social/invite/open', guest.token, { invite });
    assert.equal(joined.roomInstance, room.instance);
    const join = { code: joined.roomCode, name: 'Stage friend', kind: 2, g: gen, pt: guest.token };
    b.send('join', { ...join, instance: 'stale' });
    assert.equal((await b.wait('err')).code, 'NOT_FOUND');
    b.send('join', { ...join, instance: joined.roomInstance });
    assert.equal((await b.wait('room')).instance, room.instance);
    await api('profile/social/invite/dismiss', guest.token, { invite });
    b.send('ready', { ready: true });
    await a.wait('room', (r) => r.players.some((p) => p.pid !== r.host && p.ready));
    a.send('start');
    const [first, second] = await Promise.all([a.wait('start'), b.wait('start')]);
    assert.equal(first.seed, second.seed);
    a.send('leave');
    b.send('leave');
    console.log(`PASS /ws${suffix}: solo start blocked, friend invite and two-player start`);
  } finally {
    a.close();
    b.close();
  }
}

async function main() {
  const [host, guest] = await Promise.all([api('profile/guest', null, {}), api('profile/guest', null, {})]);
  const run = { runId: randomUUID(), map: 'city', height: 0, mode: 'solo', activeMs: 20 };
  await api('run/start', host.token, run);
  await api('run/finish', host.token, run);
  assert.deepEqual((await api('profile/stats', host.token)).stats, { runs: 1, best: 0, longestMs: 20 });
  const code = (await api('profile/social', guest.token)).social.code;
  await api('profile/social/request', host.token, { code });
  await api('profile/social/accept', guest.token, { peer: host.profile.id });
  const social = (await api('profile/social', host.token)).social;
  assert.equal(social.limit, 100);
  assert.equal(social.friends[0].id, guest.profile.id);
  console.log('PASS staging API: active run stats, friend request and acceptance');
  for (const suffix of ['', '/blue', '/green']) await checkRooms(suffix, host, guest);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
