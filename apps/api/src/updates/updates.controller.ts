import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import type { UpdatesStatus } from '@rust-panel/shared';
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

@Controller('updates')
export class UpdatesController {
  constructor(private readonly updates: UpdatesService) {}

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
}
