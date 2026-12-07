#!/usr/bin/env node
'use strict';
/* Rooms match only equal generation versions. A missing version is 0.59 and must not enter a 0.6 room. */
const assert = require('assert');
const { RoomsService, RoomError } = require('../dist/rooms.service');

function sock() {
  return { readyState: 1, msgs: [], send() {} };
}
function fails(fn) {
  try { fn(); return null; }
  catch (e) { return e; }
}

const rooms = new RoomsService();
const oldHost = rooms.create(sock(), 'СТАРЫЙ', 0);
const oldJoin = rooms.join(sock(), oldHost.room.code, 'ДРУГ', 1);
assert.strictEqual(oldJoin.room.code, oldHost.room.code, '0.59 clients still share a room');

const newHost = rooms.create(sock(), 'НОВЫЙ', 0, '0.6');
const mismatch = fails(() => rooms.join(sock(), newHost.room.code, 'СТАРЫЙ', 1));
assert.ok(mismatch instanceof RoomError);
assert.strictEqual(mismatch.code, 'GEN');
assert.strictEqual(mismatch.message, 'Обнови страницу');
assert.strictEqual(newHost.room.players.length, 1, 'the old client was not added');

const otherWay = fails(() => rooms.join(sock(), oldHost.room.code, 'НОВЫЙ', 1, '0.6'));
assert.strictEqual(otherWay && otherWay.code, 'GEN');

const peer = rooms.join(sock(), newHost.room.code, 'ПАРА', 2, '0.6');
assert.strictEqual(peer.room.players.length, 2, 'two 0.6 clients share a room');

const future = fails(() => rooms.join(sock(), newHost.room.code, 'ДАЛЬШЕ', 1, '0.7'));
assert.strictEqual(future && future.code, 'GEN');

const current = rooms.create(sock(), 'Host', 0, '1.0.10', 'host');
const friendSocket = sock();
const first = rooms.join(friendSocket, current.room.code, 'Friend', 1, '1.0.10', 'friend', current.room.instance, 'same-login');
first.player.sessionId = 'same-login';
assert.strictEqual(rooms.join(friendSocket, current.room.code, 'Friend', 1, '1.0.10', 'friend', current.room.instance, 'same-login').player, first.player);
rooms.addBot(current.room, current.player);
rooms.addBot(current.room, current.player);
rooms.disconnected(friendSocket, { room:current.room, player:first.player });
const newFriendSocket = sock();
const returned = rooms.join(newFriendSocket, current.room.code, 'Friend', 1, '1.0.10', 'friend', current.room.instance, 'same-login');
assert.strictEqual(returned.player, first.player, 'a returning player can reclaim their own seat in a full lobby');
assert.strictEqual(returned.player.ws, newFriendSocket);
assert.strictEqual(returned.room.players.length, 4);
rooms.leave({ room:returned.room, player:returned.player });
const invitedAgain = rooms.join(newFriendSocket, current.room.code, 'Friend', 1, '1.0.10', 'friend', current.room.instance, 'same-login');
assert.notStrictEqual(invitedAgain.player.pid, first.player.pid, 'a player who explicitly left gets a fresh seat');
assert.strictEqual(invitedAgain.room.players.length, 4);
assert.strictEqual(fails(() => rooms.join(sock(), current.room.code, 'Friend', 1, '1.0.10', 'friend', 'bad-room', 'same-login')).code, 'NOT_FOUND');

rooms.onModuleDestroy();
console.log('ALL ROOM GENERATION TESTS PASS');
