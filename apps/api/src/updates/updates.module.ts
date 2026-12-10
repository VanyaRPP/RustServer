import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ServerModule } from '../server/server.module';
import { SteamCmdModule } from '../steamcmd/steamcmd.module';
import { PanelUpdateService } from './panel-update.service';
import { UpdatesController } from './updates.controller';
import { UpdatesService } from './updates.service';

@Module({
  imports: [ServerModule, SteamCmdModule, OxideModule, PluginsModule],
  controllers: [UpdatesController],
  providers: [UpdatesService, PanelUpdateService],
  exports: [UpdatesService, PanelUpdateService],
})
export class UpdatesModule {}
