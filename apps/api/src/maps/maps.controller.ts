import { Body, Controller, Delete, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import type { MapPreview, RustMapsLimits } from '@rust-panel/shared';
import { ConsoleService } from '../console/console.service';
import { msg } from '../messages';
import { PanelConfigService } from '../settings/panel-config.service';
import { MapQueryDto, RustMapsKeyDto } from './maps.dto';
import { RustMapsService } from './rustmaps.service';

@Controller('maps')
export class MapsController {
  constructor(
    private readonly rustmaps: RustMapsService,
    private readonly panelConfig: PanelConfigService,
    private readonly log: ConsoleService,
  ) {}

  @Get('preview')
  preview(@Query() query: MapQueryDto): Promise<MapPreview> {
    return this.rustmaps.preview(query.size, query.seed);
  }

  /** Asks RustMaps to generate the map. Uses one map of the monthly limit. */
  @Post('generate')
  @HttpCode(200)
  generate(@Body() body: MapQueryDto): Promise<MapPreview> {
    return this.rustmaps.generate(body.size, body.seed);
  }

  @Get('limits')
  limits(): Promise<RustMapsLimits> {
    return this.rustmaps.limits();
  }

  /** Checks the key with RustMaps, then saves it. */
  @Put('key')
  async setKey(@Body() body: RustMapsKeyDto): Promise<RustMapsLimits> {
    const limits = await this.rustmaps.limits(body.apiKey);
    await this.panelConfig.setRustMapsKey(body.apiKey);
    this.log.write('panel', msg('maps.keySaved'));
    return limits;
  }

  @Delete('key')
  async removeKey() {
    await this.panelConfig.setRustMapsKey(null);
    this.log.write('panel', msg('maps.keyRemoved'));
    return { ok: true };
  }
}
