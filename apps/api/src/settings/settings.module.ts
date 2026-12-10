import { Module } from '@nestjs/common';
import { PanelConfigService } from './panel-config.service';
import { SettingsService } from './settings.service';

@Module({
  providers: [SettingsService, PanelConfigService],
  exports: [SettingsService, PanelConfigService],
})
export class SettingsModule {}
