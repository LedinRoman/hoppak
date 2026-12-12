import { randomInt } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { HERO_IDS, type HeroId } from './hero-upgrades';

export const FRAGMENT_AD_OFFER = 'hero-fragments';
export const FRAGMENT_PACK = { minCount: 3, maxCount: 5, price: 1000, adLimit: 1 } as const;
export type FragmentReward = Partial<Record<HeroId, number>>;
type PackMethod = 'coins' | 'ad';

export async function fragmentPackReceipt(em: EntityManager, owner: string, method: PackMethod, requestId: string) {
  const [receipt]: { reward: FragmentReward }[] = await em.query(`
    SELECT reward FROM shop_fragment_pack WHERE player_id = $1 AND method = $2 AND request_id = $3
  `, [owner, method, requestId]);
  return receipt?.reward;
}

export async function grantFragmentPack(em: EntityManager, owner: string, method: PackMethod, requestId: string, day: string) {
  const reward: FragmentReward = {};
  const count = randomInt(FRAGMENT_PACK.minCount, FRAGMENT_PACK.maxCount + 1);
  for (let i = 0; i < count; i++) {
    const hero = HERO_IDS[randomInt(HERO_IDS.length)];
    reward[hero] = (reward[hero] ?? 0) + 1;
  }
  await em.query(`
    INSERT INTO shop_fragment_pack (player_id, method, request_id, claim_day, reward)
    VALUES ($1, $2, $3, $4, $5)
  `, [owner, method, requestId, day, reward]);
  return reward;
}
