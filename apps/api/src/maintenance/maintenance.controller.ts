import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import type { MaintenanceOverview } from '@rust-panel/shared';
import { RestartDto, WipeDto } from './maintenance.dto';
import { MaintenanceService } from './maintenance.service';

/** Everything answers with the new overview, so the page shows a started job at once. */
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  overview(): Promise<MaintenanceOverview> {
    return this.maintenance.overview();
  }

  /** Checked value by value in schedule.ts (no DTO class: it is the one place the limits are). */
  @Put('schedule')
  saveSchedule(@Body() body: Record<string, unknown>): Promise<MaintenanceOverview> {
    return this.maintenance.saveSchedule(body);
  }

  @Post('restart')
  @HttpCode(200)
  restart(@Body() body: RestartDto): Promise<MaintenanceOverview> {
    this.maintenance.restartNow(body.warn);
    return this.maintenance.overview();
  }

  @Post('wipe')
  @HttpCode(200)
  wipe(@Body() body: WipeDto): Promise<MaintenanceOverview> {
    this.maintenance.wipeNow(body.kind, body.newSeed, body.warn);
    return this.maintenance.overview();
  }

  @Post('backup')
  @HttpCode(200)
  backup(): Promise<MaintenanceOverview> {
    this.maintenance.backupNow();
    return this.maintenance.overview();
  }

  @Post('backups/:name/restore')
  @HttpCode(200)
  restore(@Param('name') name: string): Promise<MaintenanceOverview> {
    this.maintenance.restore(name);
    return this.maintenance.overview();
  }

  @Delete('backups/:name')
  removeBackup(@Param('name') name: string): Promise<MaintenanceOverview> {
    return this.maintenance.removeBackup(name);
  }

  @Post('cancel')
  @HttpCode(200)
  cancel(): Promise<MaintenanceOverview> {
    this.maintenance.cancel();
    return this.maintenance.overview();
  }
}
