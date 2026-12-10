import { Transform } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { EditableSettings } from '@rust-panel/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class EditableSettingsDto implements EditableSettings {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Назва сервера не може бути порожньою.' })
  @MaxLength(64, { message: 'Назва сервера — до 64 символів.' })
  hostname!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(1000, { message: 'Опис — до 1000 символів.' })
  description!: string;

  @IsInt()
  @Min(1, { message: 'Гравців має бути хоча б 1.' })
  @Max(500, { message: 'Гравців — не більше 500.' })
  maxPlayers!: number;

  @IsInt()
  @Min(1000, { message: 'Розмір карти — від 1000.' })
  @Max(6000, { message: 'Розмір карти — до 6000.' })
  worldSize!: number;

  @IsInt()
  @Min(1, { message: 'Сід — ціле число від 1.' })
  @Max(2_147_483_647, { message: 'Сід — не більше 2147483647.' })
  seed!: number;

  @IsInt()
  @Min(1024, { message: 'Порт гри — від 1024.' })
  @Max(65535, { message: 'Порт гри — до 65535.' })
  port!: number;

  @IsInt()
  @Min(1024, { message: 'Порт RCON — від 1024.' })
  @Max(65535, { message: 'Порт RCON — до 65535.' })
  rconPort!: number;
}
