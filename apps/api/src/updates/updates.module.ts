import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ServerModule } from '../server/server.module';
import { SteamCmdModule } from '../steamcmd/steamcmd.module';
import { UpdatesController } from './updates.controller';
import { UpdatesService } from './updates.service';

@Module({
  imports: [ServerModule, SteamCmdModule, OxideModule, PluginsModule],
  controllers: [UpdatesController],
  providers: [UpdatesService],
  exports: [UpdatesService],
})
export class UpdatesModule {}
