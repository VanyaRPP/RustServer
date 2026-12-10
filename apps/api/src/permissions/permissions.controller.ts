import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { PermissionsOverview } from '@rust-panel/shared';
import { CreateGroupDto, MemberDto, SetPermissionsDto, UpdateGroupDto } from './permissions.dto';
import { PermissionsService } from './permissions.service';

/** Every change answers with the whole new overview, so the page does not have to ask again. */
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get()
  overview(): Promise<PermissionsOverview> {
    return this.permissions.overview();
  }

  @Post('grant')
  @HttpCode(200)
  grant(@Body() body: SetPermissionsDto): Promise<PermissionsOverview> {
    return this.permissions.setPermissions(body.target, body.name, body.permissions, true);
  }

  @Post('revoke')
  @HttpCode(200)
  revoke(@Body() body: SetPermissionsDto): Promise<PermissionsOverview> {
    return this.permissions.setPermissions(body.target, body.name, body.permissions, false);
  }

  @Post('groups')
  @HttpCode(200)
  createGroup(@Body() body: CreateGroupDto): Promise<PermissionsOverview> {
    return this.permissions.createGroup(body.name, body.title, body.parent);
  }

  @Patch('groups/:name')
  updateGroup(@Param('name') name: string, @Body() body: UpdateGroupDto): Promise<PermissionsOverview> {
    return this.permissions.updateGroup(name, body.title, body.parent);
  }

  @Delete('groups/:name')
  removeGroup(@Param('name') name: string): Promise<PermissionsOverview> {
    return this.permissions.removeGroup(name);
  }

  @Post('groups/:name/members')
  @HttpCode(200)
  addMember(@Param('name') name: string, @Body() body: MemberDto): Promise<PermissionsOverview> {
    return this.permissions.setMember(name, body.steamId, true);
  }

  @Delete('groups/:name/members/:steamId')
  removeMember(@Param('name') name: string, @Param('steamId') steamId: string): Promise<PermissionsOverview> {
    return this.permissions.setMember(name, steamId, false);
  }
}
