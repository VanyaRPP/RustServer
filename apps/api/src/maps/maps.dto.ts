import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { code } from '../messages';

export class MapQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1000, { message: code('validation.sizeMin') })
  @Max(6000, { message: code('validation.sizeMax') })
  size!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: code('validation.seedMin') })
  @Max(2_147_483_647, { message: code('validation.seedMax') })
  seed!: number;
}

export class RustMapsKeyDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(8, { message: code('validation.keyShort') })
  @MaxLength(200, { message: code('validation.keyLong') })
  @Matches(/^\S+$/, { message: code('validation.keySpaces') })
  apiKey!: string;
}
