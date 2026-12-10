import { Module } from '@nestjs/common';
import { ServerModule } from '../server/server.module';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Module({
  imports: [ServerModule],
  controllers: [MetricsController],
  providers: [MetricsService],
})
export class MetricsModule {}
