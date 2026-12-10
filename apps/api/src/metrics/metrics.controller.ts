import { Controller, Get, Query } from '@nestjs/common';
import type { MetricsRange, MetricsSeries } from '@rust-panel/shared';
import { badRequest } from '../messages';
import { MetricsService } from './metrics.service';

const RANGES: MetricsRange[] = ['1h', '6h', '24h', '7d'];

@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  /** ?range=1h|6h|24h|7d (1h by default). */
  @Get()
  series(@Query('range') range?: string): MetricsSeries {
    const chosen = (range ?? '1h') as MetricsRange;
    if (!RANGES.includes(chosen)) throw badRequest('metrics.badRange');
    return this.metrics.series(chosen);
  }
}
