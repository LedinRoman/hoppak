import { DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Player } from './player.entity';
import { PlayerRun } from './player-run.entity';
import { PlayerTelegram } from './player-telegram.entity';
import { PlayerGeo } from './player-geo.entity';
import { RunStart } from './run-start.entity';
import { ConsumablePurchase } from './consumable-purchase.entity';
import { RulesPlausibility } from './rules-plausibility.entity';
import { SuspiciousRun } from './suspicious-run.entity';
import { PlayerAuth } from './player-auth.entity';
import { PlayerStats } from './player-stats.entity';
import { PlayerPresence } from './player-presence.entity';
import { OnlineSnapshot } from './online-snapshot.entity';
import { ProfileController } from './profile.controller';
import { TelemetryController } from './telemetry.controller';
import { ProfileService } from './profile.service';
import { GameSetting } from '../db/game-setting.entity';
import { VisualConfigController } from '../admin/visual-config.controller';
import { OnlineService } from '../online.service';
import { SocialController } from './social.controller';
import { SocialService } from './social.service';
import { RankedService } from './ranked.service';
import { DuelService } from './duel.service';
import { ShopAnalyticsController } from './shop-analytics.controller';
import { ChestsController } from './chests.controller';
import { UmberstatsService } from './umberstats.service';

const ENTITIES = [Player, PlayerRun, PlayerTelegram, PlayerGeo, RunStart, ConsumablePurchase, RulesPlausibility, SuspiciousRun, PlayerAuth, PlayerStats, PlayerPresence, OnlineSnapshot, GameSetting];

@Module({})
export class ProfileModule {
  static forRoot(): DynamicModule {
    const controllers = [ProfileController, TelemetryController, VisualConfigController, SocialController, ShopAnalyticsController, ChestsController];
    const providers = [ProfileService, OnlineService, SocialService, RankedService, DuelService, UmberstatsService];
    if (!process.env.DATABASE_URL) {
      return {
        module: ProfileModule,
        controllers,
        providers,
        exports: [ProfileService, OnlineService, RankedService, DuelService],
      };
    }
    return {
      module: ProfileModule,
      imports: [TypeOrmModule.forFeature(ENTITIES)],
      controllers,
      providers,
      exports: [ProfileService, OnlineService, RankedService, DuelService, TypeOrmModule],
    };
  }
}
