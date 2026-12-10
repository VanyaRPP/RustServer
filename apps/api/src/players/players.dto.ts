import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { PlayerRole } from '@rust-panel/shared';
import { code } from '../messages';

export class KickDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: code('validation.reasonLong') })
  reason?: string;
}

export class BanDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: code('validation.reasonLong') })
  reason?: string;

  /** Omitted or null: permanent. */
  @IsOptional()
  @IsInt({ message: code('validation.hoursInt') })
  @Min(1, { message: code('validation.hoursMin') })
  @Max(87_600, { message: code('validation.hoursMax') })
  hours?: number | null;
}

export class RoleDto {
  @IsIn(['owner', 'moderator', 'player'], { message: code('validation.role') })
  role!: PlayerRole;
}
