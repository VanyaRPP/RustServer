import { Module } from '@nestjs/common';
import { OxideModule } from '../oxide/oxide.module';
import { ServerModule } from '../server/server.module';
import { PluginsController } from './plugins.controller';
import { PluginsService } from './plugins.service';

@Module({
  imports: [OxideModule, ServerModule],
  controllers: [PluginsController],
  providers: [PluginsService],
  exports: [PluginsService],
})
export class PluginsModule {}
