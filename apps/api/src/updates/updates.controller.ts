import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import type { UpdatesStatus } from '@rust-panel/shared';
import { PanelUpdateService } from './panel-update.service';
import { UpdatesService } from './updates.service';

export class ApplyUpdatesDto {
  @IsOptional()
  @IsBoolean()
  rust?: boolean;

  @IsOptional()
  @IsBoolean()
  oxide?: boolean;

  @IsOptional()
  @IsBoolean()
  plugins?: boolean;
}

export class PanelAutoDto {
  @IsBoolean()
  enabled!: boolean;
}

@Controller('updates')
export class UpdatesController {
  constructor(
    private readonly updates: UpdatesService,
    private readonly panel: PanelUpdateService,
  ) {}

  @Get()
  status(): UpdatesStatus {
    return this.updates.status();
  }

  /** Checks now. Takes a few seconds: SteamCMD, GitHub and uMod are asked. */
  @Post('check')
  @HttpCode(200)
  check(): Promise<UpdatesStatus> {
    return this.updates.check();
  }

  /** Updates what is selected (everything by default) in the background. */
  @Post('apply')
  @HttpCode(200)
  apply(@Body() body: ApplyUpdatesDto): UpdatesStatus {
    this.updates.apply({ rust: body.rust ?? true, oxide: body.oxide ?? true, plugins: body.plugins ?? true });
    return this.updates.status();
  }

  /** Downloads the new Rust Panel and restarts into it (the Windows app only). The Rust server runs on. */
  @Post('panel/install')
  @HttpCode(200)
  installPanel(): UpdatesStatus {
    this.panel.install();
    return this.updates.status();
  }

  /** Whether the panel installs its new versions by itself. */
  @Put('panel/auto')
  async panelAuto(@Body() body: PanelAutoDto): Promise<UpdatesStatus> {
    await this.panel.setAuto(body.enabled);
    return this.updates.status();
  }
}
