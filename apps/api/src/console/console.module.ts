import { Global, Module } from '@nestjs/common';
import { ConsoleService } from './console.service';

/** Global: every module writes to the panel console. */
@Global()
@Module({
  providers: [ConsoleService],
  exports: [ConsoleService],
})
export class ConsoleModule {}
