import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { CatalogPage, PluginConfig, PluginsOverview } from '@rust-panel/shared';
import { ServerService } from '../server/server.service';
import { CatalogQueryDto, InstallPluginDto, SaveConfigDto } from './plugins.dto';
import { PluginsService } from './plugins.service';

const OK = { ok: true } as const;

@Controller('plugins')
export class PluginsController {
  constructor(
    private readonly plugins: PluginsService,
    private readonly server: ServerService,
  ) {}

  @Get()
  overview(): Promise<PluginsOverview> {
    return this.plugins.overview();
  }

  /** Runs as a server task: progress shows in the status stream. */
  @Post('oxide/install')
  @HttpCode(200)
  async installOxide() {
    await this.server.installOxide();
    return OK;
  }

  @Get('catalog')
  catalog(@Query() query: CatalogQueryDto): Promise<CatalogPage> {
    return this.plugins.catalog(query.q ?? '', query.page ?? 1);
  }

  @Post('install')
  @HttpCode(200)
  async install(@Body() body: InstallPluginDto) {
    await this.plugins.install(body.slug);
    return OK;
  }

  @Delete(':name')
  async remove(@Param('name') name: string) {
    await this.plugins.remove(name);
    return OK;
  }

  @Get(':name/config')
  getConfig(@Param('name') name: string): Promise<PluginConfig> {
    return this.plugins.getConfig(name);
  }

  @Put(':name/config')
  async saveConfig(@Param('name') name: string, @Body() body: SaveConfigDto) {
    await this.plugins.saveConfig(name, body.content);
    return OK;
  }
}
