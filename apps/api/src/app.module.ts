import { Module } from '@nestjs/common';
import { ConsoleModule } from './console/console.module';
import { ServerModule } from './server/server.module';

@Module({
  imports: [ConsoleModule, ServerModule],
})
export class AppModule {}
