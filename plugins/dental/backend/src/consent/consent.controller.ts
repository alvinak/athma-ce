import { Body, Get, Param, Post, Query, Req, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { DentalSettings } from '../common/dental-settings';
import { facilityId, tenantId, UuidParam } from '../common/request';
import { CONSENT_LANGUAGES, GUARDIAN_RELATIONS } from '../rules/consent';
import { ConsentService, MAX_SIGNATURE_BYTES, type SignatureFile } from './consent.service';

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ConsentController {
  constructor(private readonly consent: ConsentService, private readonly settings: DentalSettings) {}

  @Get('consent/reference')
  @Permissions('dental.consent.read')
  async reference(@Req() req: any) {
    const minorAgeYears = await this.settings.minorAgeYears(tenantId(), facilityId(req));
    return {
      success: true,
      data: { languages: CONSENT_LANGUAGES, guardianRelations: GUARDIAN_RELATIONS, maxSignatureBytes: MAX_SIGNATURE_BYTES, minorAgeYears },
    };
  }

  @Get('consent/templates')
  @Permissions('dental.consent.read')
  async templates(@Query() q: { planId?: string; language?: string }) {
    return { success: true, data: await this.consent.templates(q) };
  }

  @Get('patients/:patientId/consents')
  @Permissions('dental.consent.read')
  async list(@Param('patientId', UuidParam) patientId: string, @Query() q: { planId?: string }) {
    return { success: true, data: await this.consent.list(patientId, q) };
  }

  @Get('consents/:id')
  @Permissions('dental.consent.read')
  async get(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.consent.get(id) };
  }

  /** multipart/form-data: the fields of the consent plus `signature` and (when witnessed) `witnessSignature` PNG files. */
  @Post('patients/:patientId/consents')
  @Permissions('dental.consent.capture')
  @UseInterceptors(FileFieldsInterceptor(
    [{ name: 'signature', maxCount: 1 }, { name: 'witnessSignature', maxCount: 1 }],
    { storage: memoryStorage(), limits: { fileSize: MAX_SIGNATURE_BYTES, files: 2, fields: 30 } },
  ))
  async capture(
    @Param('patientId', UuidParam) patientId: string,
    @Body() body: Record<string, unknown>,
    @UploadedFiles() files: { signature?: SignatureFile[]; witnessSignature?: SignatureFile[] },
    @Req() req: any,
  ) {
    return { success: true, data: await this.consent.capture(patientId, body ?? {}, files ?? {}, callerHeaders(req, tenantId())) };
  }

  @Post('consents/:id/revoke')
  @Permissions('dental.consent.capture')
  async revoke(@Param('id', UuidParam) id: string, @Body() body: { reason?: string }, @Req() req: any) {
    return { success: true, data: await this.consent.revoke(id, body?.reason, callerHeaders(req, tenantId())) };
  }
}
