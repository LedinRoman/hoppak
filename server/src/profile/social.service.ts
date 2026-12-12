import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { EntityManager, Repository } from 'typeorm';
import { displayName } from './display-name';
import { Player } from './player.entity';

const FRIEND_LIMIT = 100;
const INVITE_MINUTES = 5;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function fail(error: string, status = HttpStatus.BAD_REQUEST): never {
  throw new HttpException({ ok: false, error }, status);
}

function peerId(id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) fail('SOCIAL_INVALID_PLAYER');
  return id.toLowerCase();
}

function pair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

type Edge = { player_a: string; player_b: string; requested_by: string; created_at: Date; accepted_at: Date | null };
type Peer = { id: string; name: string };
type FriendPeer = Peer & { avatar: string | null };

@Injectable()
export class SocialService {
  constructor(@Optional() @InjectRepository(Player) private readonly players?: Repository<Player>) {}

  private db() {
    if (!this.players) fail('PROFILE_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    return this.players.manager;
  }

  // Requests and account merges both take this transaction lock before touching player rows.
  lock(em: EntityManager) { return em.query('SELECT pg_advisory_xact_lock(179574, 1)'); }

  private change<T>(player: Player, fn: (em: EntityManager, id: string) => Promise<T>): Promise<T> {
    return this.db().transaction(async (em) => {
      await this.lock(em);
      const [account] = await em.query('SELECT id FROM player WHERE id = $1 AND merged_into IS NULL', [player.id]);
      if (!account) fail('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
      return fn(em, player.id);
    });
  }

  private async edge(em: EntityManager, a: string, b: string): Promise<Edge | undefined> {
    const [edge] = await em.query('SELECT * FROM player_friend WHERE player_a = $1 AND player_b = $2', pair(a, b));
    return edge;
  }

  private async counts(em: EntityManager, id: string): Promise<{ friends: number; pending: number }> {
    const [row] = await em.query(`SELECT COUNT(accepted_at)::int AS friends,
        COUNT(*) FILTER (WHERE accepted_at IS NULL)::int AS pending
        FROM player_friend WHERE player_a = $1 OR player_b = $1`, [id]);
    return row;
  }

  private async code(em: EntityManager, id: string): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const [existing] = await em.query('SELECT code FROM player_friend_code WHERE player_id = $1', [id]);
      if (existing) return existing.code;
      const [created] = await em.query(`INSERT INTO player_friend_code (player_id, code) VALUES ($1, $2)
        ON CONFLICT DO NOTHING RETURNING code`, [id, randomBytes(5).toString('hex').toUpperCase()]);
      if (created) return created.code;
    }
    return fail('SOCIAL_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
  }

  async list(player: Player) {
    const em = this.db(), id = player.id;
    const [code, edges, invites] = await Promise.all([
      this.code(em, id),
      em.query(`SELECT peer.id, peer.profile_avatar AS avatar, f.requested_by, f.accepted_at, t.first_name, t.username, COALESCE(o.is_online, false) AS online
        FROM player_friend f
        JOIN player peer ON peer.id = CASE WHEN f.player_a = $1 THEN f.player_b ELSE f.player_a END
        LEFT JOIN player_telegram t ON t.player_id = peer.id
        LEFT JOIN player_online_v o ON o.player_id = peer.id AND f.accepted_at IS NOT NULL
        WHERE (f.player_a = $1 OR f.player_b = $1) AND peer.merged_into IS NULL
        ORDER BY online DESC, f.created_at DESC, peer.id`, [id]),
      this.invites(player),
    ]);
    const friends: (FriendPeer & { online: boolean })[] = [], incoming: FriendPeer[] = [], outgoing: FriendPeer[] = [];
    for (const row of edges) {
      const item = { id: row.id, name: displayName(row.first_name, row.username, row.id), avatar: row.avatar };
      if (row.accepted_at) friends.push({ ...item, online: row.online });
      else if (row.requested_by === id) outgoing.push(item);
      else incoming.push(item);
    }
    return { code, limit: FRIEND_LIMIT, friends, incoming, outgoing, invites };
  }

  async invites(player: Player): Promise<Peer[]> {
    const rows = await this.db().query(`SELECT i.id, i.sender_id, t.first_name, t.username
      FROM player_game_invite i LEFT JOIN player_telegram t ON t.player_id = i.sender_id
      WHERE i.receiver_id = $1 AND i.expires_at > now() ORDER BY i.expires_at DESC, i.id`, [player.id]);
    return rows.map((row: any) => ({ id: row.id, name: displayName(row.first_name, row.username, row.sender_id) }));
  }

  request(player: Player, rawCode: unknown) {
    const code = typeof rawCode === 'string' ? rawCode.trim().replace(/-/g, '').toUpperCase() : '';
    if (!/^[A-F0-9]{10}$/.test(code)) fail('SOCIAL_INVALID_CODE');
    return this.change(player, async (em, id) => {
      const [peer] = await em.query(`SELECT COALESCE(p.merged_into, p.id) AS id FROM player_friend_code c
        JOIN player p ON p.id = c.player_id WHERE c.code = $1`, [code]);
      if (!peer) fail('SOCIAL_NOT_FOUND', HttpStatus.NOT_FOUND);
      if (peer.id === id) fail('SOCIAL_SELF');
      const edge = await this.edge(em, id, peer.id);
      if (edge?.accepted_at) return { accepted: true };
      if (edge?.requested_by === id) return { accepted: false };
      const own = await this.counts(em, id);
      const other = await this.counts(em, peer.id);
      if (own.friends >= FRIEND_LIMIT || other.friends >= FRIEND_LIMIT) fail('SOCIAL_LIMIT', HttpStatus.CONFLICT);
      if (edge) {
        await em.query('UPDATE player_friend SET accepted_at = now() WHERE player_a = $1 AND player_b = $2', pair(id, peer.id));
        return { accepted: true };
      }
      if (own.pending >= FRIEND_LIMIT || other.pending >= FRIEND_LIMIT) fail('SOCIAL_REQUEST_LIMIT', HttpStatus.CONFLICT);
      await em.query('INSERT INTO player_friend (player_a, player_b, requested_by) VALUES ($1, $2, $3)', [...pair(id, peer.id), id]);
      return { accepted: false };
    });
  }

  accept(player: Player, rawPeer: unknown) {
    const peer = peerId(rawPeer);
    return this.change(player, async (em, id) => {
      const edge = await this.edge(em, id, peer);
      if (edge?.accepted_at) return;
      if (!edge || edge.requested_by !== peer) fail('SOCIAL_NOT_FOUND', HttpStatus.NOT_FOUND);
      if ((await this.counts(em, id)).friends >= FRIEND_LIMIT || (await this.counts(em, peer)).friends >= FRIEND_LIMIT) {
        fail('SOCIAL_LIMIT', HttpStatus.CONFLICT);
      }
      await em.query('UPDATE player_friend SET accepted_at = now() WHERE player_a = $1 AND player_b = $2', pair(id, peer));
    });
  }

  remove(player: Player, rawPeer: unknown) {
    const peer = peerId(rawPeer);
    return this.change(player, async (em, id) => {
      await em.query('DELETE FROM player_friend WHERE player_a = $1 AND player_b = $2', pair(id, peer));
      await em.query(`DELETE FROM player_game_invite WHERE (sender_id, receiver_id) IN (($1, $2), ($2, $1))`, pair(id, peer));
    });
  }

  invite(player: Player, rawPeer: unknown, roomCode: unknown, roomInstance: unknown) {
    const peer = peerId(rawPeer);
    if (typeof roomCode !== 'string' || !/^[1-9]\d{3}$/.test(roomCode) ||
        typeof roomInstance !== 'string' || !/^[a-f0-9]{16}$/.test(roomInstance)) fail('SOCIAL_INVALID_ROOM');
    return this.change(player, async (em, id) => {
      if (!(await this.edge(em, id, peer))?.accepted_at) fail('SOCIAL_NOT_FRIEND', HttpStatus.FORBIDDEN);
      const [presence] = await em.query('SELECT is_online FROM player_online_v WHERE player_id = $1', [peer]);
      if (!presence?.is_online) fail('SOCIAL_OFFLINE', HttpStatus.CONFLICT);
      await em.query(`INSERT INTO player_game_invite (sender_id, receiver_id, id, room_code, room_instance, expires_at)
        VALUES ($1, $2, $3, $4, $5, now() + $6::int * interval '1 minute')
        ON CONFLICT (sender_id, receiver_id) DO UPDATE SET id = EXCLUDED.id, room_code = EXCLUDED.room_code,
          room_instance = EXCLUDED.room_instance, expires_at = EXCLUDED.expires_at`,
        [id, peer, randomUUID(), roomCode, roomInstance, INVITE_MINUTES]);
    });
  }

  async openInvite(player: Player, rawInvite: unknown) {
    const id = peerId(rawInvite);
    const [invite] = await this.db().query(`SELECT room_code AS "roomCode", room_instance AS "roomInstance"
      FROM player_game_invite WHERE id = $1 AND receiver_id = $2 AND expires_at > now()`, [id, player.id]);
    if (!invite) fail('SOCIAL_INVITE_EXPIRED', HttpStatus.NOT_FOUND);
    return invite;
  }

  async dismissInvite(player: Player, rawInvite: unknown) {
    await this.db().query('DELETE FROM player_game_invite WHERE id = $1 AND receiver_id = $2', [peerId(rawInvite), player.id]);
  }

  async mergeGuest(em: EntityManager, guest: string, target: string) {
    const rows: Edge[] = await em.query(`SELECT * FROM player_friend WHERE player_a = $1 OR player_b = $1
      ORDER BY accepted_at NULLS LAST, created_at, player_a, player_b`, [guest]);
    const counts = await this.counts(em, target);
    const sameAccount = rows.find((row) => row.player_a === target || row.player_b === target);
    if (sameAccount) {
      if (sameAccount.accepted_at) counts.friends--;
      else counts.pending--;
    }
    for (const row of rows) {
      const peer = row.player_a === guest ? row.player_b : row.player_a;
      if (peer === target) continue;
      const edge = await this.edge(em, target, peer);
      if (edge?.accepted_at) continue;
      const ids = pair(target, peer);
      if (row.accepted_at && counts.friends < FRIEND_LIMIT) {
        if (edge) {
          await em.query('UPDATE player_friend SET accepted_at = $3 WHERE player_a = $1 AND player_b = $2', [...ids, row.accepted_at]);
          counts.pending--;
        } else {
          await em.query(`INSERT INTO player_friend (player_a, player_b, requested_by, created_at, accepted_at)
            VALUES ($1, $2, $3, $4, $5)`, [...ids, row.requested_by === guest ? target : peer, row.created_at, row.accepted_at]);
        }
        counts.friends++;
      } else if (!row.accepted_at && !edge && counts.pending < FRIEND_LIMIT) {
        await em.query(`INSERT INTO player_friend (player_a, player_b, requested_by, created_at)
          VALUES ($1, $2, $3, $4)`, [...ids, row.requested_by === guest ? target : peer, row.created_at]);
        counts.pending++;
      }
    }
    await em.query('DELETE FROM player_friend WHERE player_a = $1 OR player_b = $1', [guest]);
    await em.query('DELETE FROM player_game_invite WHERE sender_id = $1 OR receiver_id = $1', [guest]);
  }
}
