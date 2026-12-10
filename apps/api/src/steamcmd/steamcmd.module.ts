import { Module } from '@nestjs/common';
import { SteamCmdService } from './steamcmd.service';

@Module({
  providers: [SteamCmdService],
  exports: [SteamCmdService],
})
export class SteamCmdModule {}
