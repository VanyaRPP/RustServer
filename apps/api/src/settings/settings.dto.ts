import { Transform } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { EditableSettings } from '@rust-panel/shared';
import { code } from '../messages';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class EditableSettingsDto implements EditableSettings {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: code('validation.hostnameEmpty') })
  @MaxLength(64, { message: code('validation.hostnameLong') })
  hostname!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(1000, { message: code('validation.descriptionLong') })
  description!: string;

  @IsInt()
  @Min(1, { message: code('validation.playersMin') })
  @Max(500, { message: code('validation.playersMax') })
  maxPlayers!: number;

  @IsInt()
  @Min(1000, { message: code('validation.sizeMin') })
  @Max(6000, { message: code('validation.sizeMax') })
  worldSize!: number;

  @IsInt()
  @Min(1, { message: code('validation.seedMin') })
  @Max(2_147_483_647, { message: code('validation.seedMax') })
  seed!: number;

  @IsInt()
  @Min(1024, { message: code('validation.portMin') })
  @Max(65535, { message: code('validation.portMax') })
  port!: number;

  @IsInt()
  @Min(1024, { message: code('validation.rconPortMin') })
  @Max(65535, { message: code('validation.rconPortMax') })
  rconPort!: number;
}
