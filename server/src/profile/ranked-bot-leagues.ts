import type { EntityManager } from 'typeorm';
import { rankedBotCount, rankedBotRoster, type RankedBot } from '../ranked-bots';

export type LeagueBot = RankedBot & { id: number };

export function storedLeagueBots(em: EntityManager, tier: number, group: number): Promise<LeagueBot[]> {
  return em.query(
    'SELECT id, name, kind, rating FROM ranked_bot WHERE tier = $1 AND group_no = $2 ORDER BY id', [tier, group],
  );
}

export async function leagueBots(em: EntityManager, seed: number, tier: number, group: number, players: number) {
  const count = rankedBotCount(seed, tier, group, players);
  const bots = await storedLeagueBots(em, tier, group);
  if (bots.length > count) {
    const outgoing = bots.splice(count);
    await em.query('DELETE FROM ranked_bot WHERE id = ANY($1::int[])', [outgoing.map(bot => bot.id)]);
  }
  if (bots.length < count) {
    const names = new Set(bots.map(bot => bot.name));
    const incoming = rankedBotRoster(seed, tier, group).filter(bot => !names.has(bot.name)).slice(0, count - bots.length);
    const inserted: LeagueBot[] = await em.query(`INSERT INTO ranked_bot (tier, group_no, name, kind, rating)
      SELECT $1, $2, name, kind, rating FROM unnest($3::text[], $4::smallint[], $5::int[]) AS next(name, kind, rating)
      RETURNING id, name, kind, rating`,
    [tier, group, incoming.map(bot => bot.name), incoming.map(bot => bot.kind), incoming.map(bot => bot.rating)]);
    bots.push(...inserted);
  }
  return bots;
}

export async function moveLeagueBots(em: EntityManager, seed: number, moves: { bot: LeagueBot; tier: number }[], people: Map<string, number>) {
  if (!moves.length) return;
  const ids = moves.map(move => move.bot.id);
  const residents: (LeagueBot & { tier: number; group_no: number })[] = await em.query(
    'SELECT id, name, kind, rating, tier, group_no FROM ranked_bot WHERE NOT (id = ANY($1::int[])) ORDER BY id', [ids],
  );
  const staying = new Map<string, LeagueBot[]>();
  for (const bot of residents) {
    const key = `${bot.tier}:${bot.group_no}`;
    const group = staying.get(key) ?? [];
    group.push(bot);
    staying.set(key, group);
  }
  const arriving = new Map<string, { count: number; names: Set<string> }>();
  const groups = moves.map(({ bot, tier }) => {
    for (let group = 1; ; group++) {
      const key = `${tier}:${group}`;
      const count = rankedBotCount(seed, tier, group, people.get(key) ?? 0);
      const batch = arriving.get(key) ?? { count, names: new Set<string>() };
      if (batch.names.size >= count || batch.names.has(bot.name)) continue;
      batch.names.add(bot.name);
      arriving.set(key, batch);
      return group;
    }
  });
  // Keep incoming bots' identities, making room within the usual roster size.
  const evicted: number[] = [];
  for (const [key, batch] of arriving) {
    const residents = staying.get(key) ?? [];
    let open = batch.count - batch.names.size;
    for (const bot of residents) {
      if (batch.names.has(bot.name) || open <= 0) evicted.push(bot.id);
      else open--;
    }
  }
  if (evicted.length) await em.query('DELETE FROM ranked_bot WHERE id = ANY($1::int[])', [evicted]);
  await em.query(`UPDATE ranked_bot bot SET tier = next.tier, group_no = next.group_no
    FROM unnest($1::int[], $2::smallint[], $3::int[]) AS next(id, tier, group_no) WHERE bot.id = next.id`,
  [ids, moves.map(move => move.tier), groups]);
}
