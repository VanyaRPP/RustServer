import { Module } from '@nestjs/common';
import { OxideService } from './oxide.service';

@Module({
  providers: [OxideService],
  exports: [OxideService],
})
export class OxideModule {}
