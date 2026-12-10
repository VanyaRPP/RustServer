import { Module } from '@nestjs/common';
import { ConsoleModule } from './console/console.module';
import { MapsModule } from './maps/maps.module';
import { PluginsModule } from './plugins/plugins.module';
import { ServerModule } from './server/server.module';

@Module({
  imports: [ConsoleModule, ServerModule, PluginsModule, MapsModule],
})
export class AppModule {}
