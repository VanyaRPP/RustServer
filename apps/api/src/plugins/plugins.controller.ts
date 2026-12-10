import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type {
  CatalogPage,
  PluginFile,
  PluginFileContent,
  PluginsOverview,
  PluginToolResult,
  SaveFileResult,
} from '@rust-panel/shared';
import { ServerService } from '../server/server.service';
import { CatalogQueryDto, FileQueryDto, InstallPluginDto, SaveFileDto, ToolDto } from './plugins.dto';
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

  @Get(':name/files')
  files(@Param('name') name: string): Promise<PluginFile[]> {
    return this.plugins.listFiles(name);
  }

  @Get(':name/file')
  readFile(@Param('name') name: string, @Query() query: FileQueryDto): Promise<PluginFileContent> {
    return this.plugins.readPluginFile(name, query.path);
  }

  /** Saves an edited or imported file; the previous version is backed up. */
  @Put(':name/file')
  writeFile(@Param('name') name: string, @Body() body: SaveFileDto): Promise<SaveFileResult> {
    return this.plugins.writePluginFile(name, body.path, body.content);
  }

  @Post(':name/tools/:tool')
  @HttpCode(200)
  tool(@Param('name') name: string, @Param('tool') tool: string, @Body() body: ToolDto): Promise<PluginToolResult> {
    return this.plugins.runTool(name, tool, body.arg);
  }
}
