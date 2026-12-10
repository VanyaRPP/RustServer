import { Module } from '@nestjs/common';
import { ServerModule } from '../server/server.module';
import { SettingsModule } from '../settings/settings.module';
import { UpdatesModule } from '../updates/updates.module';
import { BackupsService } from './backups.service';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceService } from './maintenance.service';

@Module({
  imports: [ServerModule, SettingsModule, UpdatesModule],
  controllers: [MaintenanceController],
  providers: [BackupsService, MaintenanceService],
})
export class MaintenanceModule {}
