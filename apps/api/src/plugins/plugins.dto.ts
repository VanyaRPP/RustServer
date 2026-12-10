import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { code } from '../messages';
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
  @Matches(SLUG_RE, { message: code('plugins.badName') })
  slug!: string;
}

export class FileQueryDto {
  @IsString()
  @MaxLength(300)
  path!: string;
}

export class SaveFileDto {
  @IsString()
  @MaxLength(300)
  path!: string;

  /** Loot tables can be several megabytes. */
  @IsString()
  @MaxLength(30_000_000, { message: code('plugins.fileTooLarge') })
  content!: string;
}

export class ToolDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  arg?: string;
}
