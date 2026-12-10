import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { SettingsModule } from '../settings/settings.module';
import { SteamCmdModule } from '../steamcmd/steamcmd.module';
import { EventsController } from './events.controller';
import { ServerController } from './server.controller';
import { ServerService } from './server.service';

@Module({
  imports: [SettingsModule, SteamCmdModule, OxideModule],
  controllers: [ServerController, EventsController],
  providers: [ServerService],
  exports: [ServerService],
})
export class ServerModule {}
