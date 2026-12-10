import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { NetworkCheck } from '@rust-panel/shared';
import { NetworkService } from './network.service';

@Controller('network')
export class NetworkController {
  constructor(private readonly network: NetworkService) {}

  /** The last check, or null before the first. */
  @Get()
  last(): { check: NetworkCheck | null } {
    return { check: this.network.lastCheck() };
  }

  /** Takes a few seconds: asks the internet for the public address, the router over UPnP, the firewall. */
  @Post('check')
  @HttpCode(200)
  check(): Promise<NetworkCheck> {
    return this.network.check();
  }

  /** Changes the router's settings: only when the user presses the button. */
  @Post('port/open')
  @HttpCode(200)
  open(): Promise<NetworkCheck> {
    return this.network.openPort();
  }

  @Post('port/close')
  @HttpCode(200)
  close(): Promise<NetworkCheck> {
    return this.network.closePort();
  }
}
