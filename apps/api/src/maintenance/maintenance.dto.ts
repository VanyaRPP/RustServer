import { IsBoolean, IsIn } from 'class-validator';
import type { WipeKind } from '@rust-panel/shared';

export class RestartDto {
  /** Count down with warnings in the game's chat first (only if someone is playing). */
  @IsBoolean()
  warn!: boolean;
}

export class WipeDto {
  @IsIn(['map', 'blueprints', 'full'])
  kind!: WipeKind;

  @IsBoolean()
  newSeed!: boolean;

  @IsBoolean()
  warn!: boolean;
}
