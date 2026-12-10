import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class MapQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1000, { message: 'Розмір карти — від 1000.' })
  @Max(6000, { message: 'Розмір карти — до 6000.' })
  size!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Сід — ціле число від 1.' })
  @Max(2_147_483_647, { message: 'Сід — не більше 2147483647.' })
  seed!: number;
}

export class RustMapsKeyDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(8, { message: 'Ключ закороткий.' })
  @MaxLength(200, { message: 'Ключ задовгий.' })
  @Matches(/^\S+$/, { message: 'У ключі не має бути пробілів.' })
  apiKey!: string;
}
