import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { PanelStatus } from '@rust-panel/shared';
import { ConsoleCommandDto } from './console-command.dto';
import { ServerService } from './server.service';

const OK = { ok: true } as const;

@Controller()
export class ServerController {
  constructor(private readonly server: ServerService) {}

  @Get('status')
  status(): PanelStatus {
    return this.server.getStatus();
  }

  /** Installs the server, or updates it if it is already installed. */
  @Post('server/update')
  @HttpCode(200)
  async update() {
    await this.server.update();
    return OK;
  }

  @Post('server/start')
  @HttpCode(200)
  async start() {
    await this.server.start();
    return OK;
  }

  @Post('server/stop')
  @HttpCode(200)
  async stop() {
    await this.server.stop();
    return OK;
  }

  @Post('server/restart')
  @HttpCode(200)
  async restart() {
    await this.server.restart();
    return OK;
  }

  @Post('console/command')
  @HttpCode(200)
  async command(@Body() body: ConsoleCommandDto) {
    await this.server.command(body.command);
    return OK;
  }
}
