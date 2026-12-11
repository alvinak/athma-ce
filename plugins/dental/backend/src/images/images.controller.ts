import { tmpdir } from 'os';
import { Body, Get, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { UuidParam } from '../common/request';
import { ACCEPTED_FILES, IMAGE_MODALITIES, MAX_IMAGE_BYTES } from '../rules/images';
import { ImagesService, type UploadedDiskFile } from './images.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ImagesController {
  constructor(private readonly images: ImagesService) {}

  @Get('images/reference')
  @Permissions('dental.image.read')
  reference() {
    return { success: true, data: { modalities: IMAGE_MODALITIES, extensions: Object.keys(ACCEPTED_FILES), maxBytes: MAX_IMAGE_BYTES } };
  }

  @Get('patients/:patientId/images')
  @Permissions('dental.image.read')
  async list(
    @Param('patientId', UuidParam) patientId: string,
    @Query() q: { tooth?: string; modality?: string; encounterId?: string; includeErrors?: string },
  ) {
    return { success: true, data: await this.images.list(patientId, q ?? {}) };
  }

  @Get('images/:id')
  @Permissions('dental.image.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.images.get(id) };
  }

  /** Multipart: `file` plus fields modality, teeth ("36,37"), takenAt, encounterId, doseValue, doseUnit, notes. */
  @Post('patients/:patientId/images')
  @Permissions('dental.image.write')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  async upload(
    @Param('patientId', UuidParam) patientId: string,
    @UploadedFile() file: UploadedDiskFile | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return { success: true, data: await this.images.upload(patientId, file, body ?? {}) };
  }

  @Patch('images/:id')
  @Permissions('dental.image.write')
  async update(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.images.update(id, body ?? {}) };
  }

  @Post('images/:id/entered-in-error')
  @Permissions('dental.image.write')
  async error(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }) {
    return { success: true, data: await this.images.enteredInError(id, body?.reason) };
  }
}
