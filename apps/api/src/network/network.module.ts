import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { NetworkController } from './network.controller';
import { NetworkService } from './network.service';

@Module({
  imports: [SettingsModule],
  controllers: [NetworkController],
  providers: [NetworkService],
})
export class NetworkModule {}
