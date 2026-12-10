import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ServerModule } from '../server/server.module';
import { SettingsModule } from '../settings/settings.module';
import { SteamCmdModule } from '../steamcmd/steamcmd.module';
import { TransferController } from './transfer.controller';
import { TransferService } from './transfer.service';

@Module({
  imports: [ServerModule, SettingsModule, OxideModule, PluginsModule, SteamCmdModule],
  controllers: [TransferController],
  providers: [TransferService],
})
export class TransferModule {}
