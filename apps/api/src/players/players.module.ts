import { Module } from '@nestjs/common';
import { ServerModule } from '../server/server.module';
import { SettingsModule } from '../settings/settings.module';
import { PlayersController } from './players.controller';
import { PlayersService } from './players.service';

@Module({
  imports: [ServerModule, SettingsModule],
  controllers: [PlayersController],
  providers: [PlayersService],
  exports: [PlayersService],
})
export class PlayersModule {}
