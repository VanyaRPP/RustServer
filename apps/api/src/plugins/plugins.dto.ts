import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { SLUG_RE } from './umod';

export class CatalogQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;
}

export class InstallPluginDto {
  @IsString()
  @Matches(SLUG_RE, { message: 'Некоректна назва плагіна.' })
  slug!: string;
}

export class SaveConfigDto {
  @IsString()
  @MaxLength(1_000_000, { message: 'Налаштування завеликі.' })
  content!: string;
}
