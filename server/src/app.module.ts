import { Controller, Get, Module } from '@nestjs/common';
import { TranslationsController } from './translations.controller';
import { GameGateway } from './game.gateway';
import { RoomsService, stats } from './rooms.service';
import { DbModule } from './db/db.module';
import { ProfileModule } from './profile/profile.module';
import { AccountKickBus } from './account-kick-bus';
import { RankedQueue } from './ranked-queue.service';
import { DuelQueue } from './duel-queue.service';

@Controller('api')
export class HealthController {
  constructor(private readonly rooms: RoomsService) {}
  @Get('health')
  health() {
    return {
      ok: true, rooms: this.rooms.rooms.size,
      players: [...this.rooms.rooms.values()].reduce((n, r) => n + r.players.length, 0),
      uptime: Math.round(process.uptime()), stats,
    };
  }
}

@Module({ imports: [DbModule.forRoot(), ProfileModule.forRoot()], controllers: [HealthController, TranslationsController], providers: [RoomsService, GameGateway, AccountKickBus, RankedQueue, DuelQueue] })
export class AppModule {}
