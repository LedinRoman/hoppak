import type { EntityManager } from 'typeorm';
import { WALLET_COINS_MAX } from './limits';
import { registrationStartParams } from './registration-utm';

export const REFERRAL_REWARD = 500;

export function referralLink(playerId: string): string {
  const username = process.env.TELEGRAM_BOT_USERNAME || 'HoppakBot';
  const app = process.env.TELEGRAM_MINI_APP_SHORT_NAME || 'play';
  const params = new URLSearchParams({
    ref: playerId.replace(/-/g, ''),
    utm_source: 'telegram',
    utm_medium: 'referral',
    utm_campaign: 'friend_invite',
  });
  const start = Buffer.from(params.toString()).toString('base64url');
  return `https://t.me/${username}/${app}?startapp=${start}`;
}

export function registrationReferrer(startParam: unknown): string | null {
  const refs = registrationStartParams(startParam).getAll('ref');
  if (refs.length !== 1 || !/^[0-9a-f]{32}$/.test(refs[0])) return null;
  const ref = refs[0];
  return `${ref.slice(0, 8)}-${ref.slice(8, 12)}-${ref.slice(12, 16)}-${ref.slice(16, 20)}-${ref.slice(20)}`;
}

export async function creditReferral(em: EntityManager, referrerId: string, inviteeId: string): Promise<void> {
  // A link issued before a guest merged into a Telegram profile still belongs to that player.
  await em.query(`
    WITH eligible AS (
      SELECT inviter.id, LEAST($3::int, $4::int - inviter.coins) AS coins
      FROM player AS original
      JOIN player AS inviter ON inviter.id = COALESCE(original.merged_into, original.id)
      JOIN player_telegram AS identity ON identity.player_id = inviter.id
      WHERE original.id = $1 AND inviter.id <> $2 AND inviter.merged_into IS NULL
      FOR UPDATE OF inviter
    ), award AS (
      INSERT INTO player_referral (invitee_id, inviter_id, coins)
      SELECT $2, id, coins FROM eligible
      ON CONFLICT (invitee_id) DO NOTHING
      RETURNING inviter_id, coins
    )
    UPDATE player SET coins = player.coins + award.coins
    FROM award WHERE player.id = award.inviter_id
  `, [referrerId, inviteeId, REFERRAL_REWARD, WALLET_COINS_MAX]);
}
