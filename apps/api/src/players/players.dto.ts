import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { PlayerRole } from '@rust-panel/shared';

export class KickDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Причина — до 120 символів.' })
  reason?: string;
}

export class BanDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Причина — до 120 символів.' })
  reason?: string;

  /** Omitted or null: permanent. */
  @IsOptional()
  @IsInt({ message: 'Тривалість — ціла кількість годин.' })
  @Min(1, { message: 'Тривалість — від 1 години.' })
  @Max(87_600, { message: 'Тривалість — до 10 років.' })
  hours?: number | null;
}

export class RoleDto {
  @IsIn(['owner', 'moderator', 'player'], { message: 'Роль: owner, moderator або player.' })
  role!: PlayerRole;
}
