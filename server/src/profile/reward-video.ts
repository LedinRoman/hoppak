import type { EntityManager } from 'typeorm';

export async function rewardVideoCampaign(em: EntityManager, key: 'run_video_reward' | 'shop_video_reward') {
  const [row] = await em.query('SELECT value FROM game_settings WHERE key = $1', [key]);
  const value = row?.value;
  if (!value?.enabled || !Number.isInteger(value.watchSeconds) || value.watchSeconds < 5 || value.watchSeconds > 120) return null;
  if (!value.videoUrl && value.mode === 'placeholder') {
    return { videoUrl: null, watchSeconds: value.watchSeconds as number };
  }
  if (typeof value.videoUrl !== 'string') return null;
  try {
    const url = new URL(value.videoUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      return { videoUrl: url.href, watchSeconds: value.watchSeconds as number };
    }
  } catch { /* The configured video is unavailable. */ }
  return null;
}
