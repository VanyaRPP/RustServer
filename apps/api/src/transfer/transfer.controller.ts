import { createReadStream } from 'node:fs';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import type { ExportFile, ImportPreview, ImportResult } from '@rust-panel/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { TransferService } from './transfer.service';

export class ExportDto {
  @IsOptional()
  @IsBoolean()
  world?: boolean;

  @IsOptional()
  @IsBoolean()
  admins?: boolean;
}

@Controller('transfer')
export class TransferController {
  constructor(private readonly transfer: TransferService) {}

  @Get('exports')
  list(): Promise<ExportFile[]> {
    return this.transfer.listExports();
  }

  @Post('exports')
  @HttpCode(200)
  create(@Body() body: ExportDto): Promise<ExportFile> {
    return this.transfer.createExport({ world: body.world ?? false, admins: body.admins ?? true });
  }

  @Get('exports/:name')
  download(@Param('name') name: string, @Res() reply: FastifyReply): void {
    const file = this.transfer.exportPath(name);
    void reply
      .header('Content-Disposition', `attachment; filename="${name}"`)
      .type('application/zip')
      .send(createReadStream(file));
  }

  @Delete('exports/:name')
  async remove(@Param('name') name: string) {
    await this.transfer.deleteExport(name);
    return { ok: true };
  }

  /** Body: the archive itself, Content-Type application/zip (saved to disk by the parser in main.ts). */
  @Post('import')
  @HttpCode(200)
  upload(@Req() req: FastifyRequest): Promise<ImportPreview> {
    const uploaded = (req.body as { uploadedFile?: string } | undefined)?.uploadedFile;
    if (!uploaded) throw new BadRequestException('Надішли архів .zip (Content-Type: application/zip).');
    return this.transfer.stageImport(uploaded);
  }

  @Post('import/:id/apply')
  @HttpCode(200)
  apply(@Param('id') id: string): Promise<ImportResult> {
    return this.transfer.applyImport(id);
  }

  @Delete('import/:id')
  async discard(@Param('id') id: string) {
    await this.transfer.discardImport(id);
    return { ok: true };
  }
}
