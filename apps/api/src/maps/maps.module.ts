import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { MapsController } from './maps.controller';
import { RustMapsService } from './rustmaps.service';

@Module({
  imports: [SettingsModule],
  controllers: [MapsController],
  providers: [RustMapsService],
})
export class MapsModule {}
