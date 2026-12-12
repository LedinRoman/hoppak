import { HERO_IDS, type HeroId } from './hero-upgrades';

export const HERO_SKIN_PRICE = 2_000;
export type HeroSkin = 'ghost' | 'ashen';
export type HeroSkinSelection = 'classic' | HeroSkin;
export type HeroSkins = Partial<Record<HeroId, { owned: HeroSkin[]; selected: HeroSkinSelection }>>;
export type SelectedHeroSkins = Partial<Record<HeroId, HeroSkin>>;

export function offersHeroSkin(hero: HeroId, skin: unknown): skin is HeroSkin {
  return skin === 'ghost' || (hero === 'pirate' && skin === 'ashen');
}

export function ownsSkinHero(hero: HeroId, purchases: Record<string, number> | null | undefined): boolean {
  const index = HERO_IDS.indexOf(hero);
  return index === 0 || Boolean(purchases?.['char:' + index]);
}

export function mergeHeroSkins(target: HeroSkins = {}, guest: HeroSkins = {}): HeroSkins {
  const merged: HeroSkins = { ...guest, ...target };
  for (const hero of HERO_IDS) {
    const earlier = target[hero];
    const incoming = guest[hero];
    if (earlier && incoming) merged[hero] = {
      owned: [...new Set([...earlier.owned, ...incoming.owned])],
      selected: earlier.selected,
    };
  }
  return merged;
}

export function selectedHeroSkins(
  collection: HeroSkins = {}, purchases?: Record<string, number>,
): SelectedHeroSkins {
  const selected: SelectedHeroSkins = {};
  for (const hero of HERO_IDS) {
    const entry = collection[hero];
    if (entry && offersHeroSkin(hero, entry.selected) && entry.owned.includes(entry.selected) && ownsSkinHero(hero, purchases)) {
      selected[hero] = entry.selected;
    }
  }
  return selected;
}
