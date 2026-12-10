import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { PlayersOverview } from '@rust-panel/shared';
import { BanDto, KickDto, RoleDto } from './players.dto';
import { PlayersService } from './players.service';

const OK = { ok: true } as const;

@Controller('players')
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  @Get()
  overview(): Promise<PlayersOverview> {
    return this.players.overview();
  }

  @Post(':steamId/kick')
  @HttpCode(200)
  async kick(@Param('steamId') steamId: string, @Body() body: KickDto) {
    await this.players.kick(steamId, body.reason);
    return OK;
  }

  @Post(':steamId/ban')
  @HttpCode(200)
  async ban(@Param('steamId') steamId: string, @Body() body: BanDto) {
    await this.players.ban(steamId, body.reason, body.hours ?? null);
    return OK;
  }

  @Post(':steamId/unban')
  @HttpCode(200)
  async unban(@Param('steamId') steamId: string) {
    await this.players.unban(steamId);
    return OK;
  }

  @Post(':steamId/role')
  @HttpCode(200)
  async role(@Param('steamId') steamId: string, @Body() body: RoleDto) {
    await this.players.setRole(steamId, body.role);
    return OK;
  }

  @Post(':steamId/mute')
  @HttpCode(200)
  async mute(@Param('steamId') steamId: string) {
    await this.players.setMuted(steamId, true);
    return OK;
  }

  @Post(':steamId/unmute')
  @HttpCode(200)
  async unmute(@Param('steamId') steamId: string) {
    await this.players.setMuted(steamId, false);
    return OK;
  }
}
