import { Body, Controller, Get, Header, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { bearerToken, cookieToken } from './auth';
import { ProfileService } from './profile.service';
import { referralLink, REFERRAL_REWARD } from './referral';
import { SocialService } from './social.service';

@Controller('api/profile/social')
export class SocialController {
  constructor(private readonly profiles: ProfileService, private readonly social: SocialService) {}

  private async player(req: Request, auth?: string) {
    const { player } = await this.profiles.playerFromRequest(bearerToken(auth), cookieToken(req.headers.cookie));
    return player;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Headers('authorization') auth?: string) {
    const player = await this.player(req, auth);
    const social = await this.social.list(player);
    const referral = { url: referralLink(player.id), coins: REFERRAL_REWARD, enabled: !!player.telegramId };
    return { ok: true, social: { ...social, referral } };
  }

  @Get('invites')
  @Header('Cache-Control', 'no-store')
  async invites(@Req() req: Request, @Headers('authorization') auth?: string) {
    return { ok: true, invites: await this.social.invites(await this.player(req, auth)) };
  }

  @Post('request')
  async request(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { code?: string }) {
    return { ok: true, ...await this.social.request(await this.player(req, auth), body?.code) };
  }

  @Post('accept')
  async accept(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { peer?: string }) {
    await this.social.accept(await this.player(req, auth), body?.peer);
    return { ok: true };
  }

  @Post('remove')
  async remove(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { peer?: string }) {
    await this.social.remove(await this.player(req, auth), body?.peer);
    return { ok: true };
  }

  @Post('invite')
  async invite(@Req() req: Request, @Headers('authorization') auth?: string,
    @Body() body?: { peer?: string; roomCode?: string; roomInstance?: string }) {
    await this.social.invite(await this.player(req, auth), body?.peer, body?.roomCode, body?.roomInstance);
    return { ok: true };
  }

  @Post('invite/open')
  async open(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { invite?: string }) {
    return { ok: true, ...await this.social.openInvite(await this.player(req, auth), body?.invite) };
  }

  @Post('invite/dismiss')
  async dismiss(@Req() req: Request, @Headers('authorization') auth?: string, @Body() body?: { invite?: string }) {
    await this.social.dismissInvite(await this.player(req, auth), body?.invite);
    return { ok: true };
  }
}
