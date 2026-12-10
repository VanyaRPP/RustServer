import { Module } from '@nestjs/common';
import { ConsoleModule } from './console/console.module';
import { MapsModule } from './maps/maps.module';
import { PermissionsModule } from './permissions/permissions.module';
import { PlayersModule } from './players/players.module';
import { PluginsModule } from './plugins/plugins.module';
import { ServerModule } from './server/server.module';
import { TransferModule } from './transfer/transfer.module';
import { UpdatesModule } from './updates/updates.module';

@Module({
  imports: [
    ConsoleModule,
    ServerModule,
    PluginsModule,
    MapsModule,
    PlayersModule,
    PermissionsModule,
    UpdatesModule,
    TransferModule,
  ],
})
export class AppModule {}
