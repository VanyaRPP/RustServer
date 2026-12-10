import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import type { PermissionTarget } from '@rust-panel/shared';
import { code } from '../messages';
import { STEAM_ID_RE } from '../players/players.service';
import { GROUP_NAME_RE } from './permissions.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class SetPermissionsDto {
  @IsIn(['group', 'user'], { message: code('validation.permTarget') })
  target!: PermissionTarget;

  /** A group name or a Steam ID. */
  @IsString()
  @MaxLength(64)
  name!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  permissions!: string[];
}

export class CreateGroupDto {
  @Transform(trim)
  @IsString()
  @Matches(GROUP_NAME_RE, { message: code('perms.groupName') })
  name!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64, { message: code('validation.groupTitleLong') })
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  parent?: string;
}

export class UpdateGroupDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64, { message: code('validation.groupTitleLong') })
  title?: string;

  /** null: inherit from no group. */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  parent?: string | null;
}

export class MemberDto {
  @IsString()
  @Matches(STEAM_ID_RE, { message: code('players.badSteamId') })
  steamId!: string;
}
