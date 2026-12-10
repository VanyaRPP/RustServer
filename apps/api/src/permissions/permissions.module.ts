import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { PlayersModule } from '../players/players.module';
import { PluginsModule } from '../plugins/plugins.module';
import { ServerModule } from '../server/server.module';
import { PermissionsController } from './permissions.controller';
import { PermissionsService } from './permissions.service';

@Module({
  imports: [ServerModule, OxideModule, PluginsModule, PlayersModule],
  controllers: [PermissionsController],
  providers: [PermissionsService],
})
export class PermissionsModule {}
