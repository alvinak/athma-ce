import { BadRequestException, Body, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { PluginController } from '@athma/plugin-sdk';
import { JwtAuthGuard, Permissions, PermissionsGuard } from '@zeal/shared-utils';
import { callerHeaders } from '../common/core-api.client';
import { DentalSettings } from '../common/dental-settings';
import { facilityId, requireUuid, tenantId, UuidParam } from '../common/request';
import { InvalidPagingError, parsePaging } from '../rules/pagination';
import { CHAIR_CAPABILITIES, DAY_PARTS, VISIT_TYPES, WAITLIST_STATUSES } from '../rules/scheduling';
import { BookingService } from './booking.service';
import { ChairsService } from './chairs.service';
import { RecallsService } from './recalls.service';
import { WaitlistService } from './waitlist.service';

/** Facility from the body or query, else the x-facility-id header; 400 when neither is given. */
function pickFacility(value: unknown, req: any): string {
  if (value !== undefined && value !== null && value !== '') return requireUuid(value, 'facilityId');
  const f = facilityId(req);
  if (!f) throw new BadRequestException('facilityId is required (or send x-facility-id)');
  return f;
}

function paging(q: { page?: string; limit?: string }, def: number) {
  try {
    return parsePaging(q?.page, q?.limit, def);
  } catch (e) {
    if (e instanceof InvalidPagingError) throw new BadRequestException(e.message);
    throw e;
  }
}

@PluginController('dental')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SchedulingController {
  constructor(
    private readonly chairs: ChairsService,
    private readonly booking: BookingService,
    private readonly waitlist: WaitlistService,
    private readonly recalls: RecallsService,
    private readonly settings: DentalSettings,
  ) {}

  @Get('scheduling/reference')
  @Permissions('dental.schedule.read')
  async reference(@Req() req: any) {
    const timezone = await this.settings.timezone(tenantId(), facilityId(req));
    return {
      success: true,
      data: {
        timezone, visitTypes: VISIT_TYPES, capabilities: CHAIR_CAPABILITIES, waitlistStatuses: WAITLIST_STATUSES, dayParts: DAY_PARTS,
        ...RecallsService.reference(),
      },
    };
  }

  // ─── Chairs ───────────────────────────────────────────────────────────────

  @Get('chairs')
  @Permissions('dental.schedule.read')
  async listChairs(@Query() q: { facilityId?: string; includeInactive?: string }, @Req() req: any) {
    const facility = q?.facilityId ? requireUuid(q.facilityId, 'facilityId') : facilityId(req);
    return { success: true, data: await this.chairs.list(facility, q?.includeInactive === 'true') };
  }

  @Post('chairs')
  @Permissions('dental.schedule.manage')
  async createChair(@Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.chairs.create(body ?? {}, pickFacility(body?.facilityId, req), callerHeaders(req, tenantId())) };
  }

  @Get('chairs/:chairId')
  @Permissions('dental.schedule.read')
  async getChair(@Param('chairId', UuidParam) chairId: string) {
    return { success: true, data: await this.chairs.get(chairId) };
  }

  @Patch('chairs/:chairId')
  @Permissions('dental.schedule.manage')
  async updateChair(@Param('chairId', UuidParam) chairId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.chairs.update(chairId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Put('chairs/:chairId/hours')
  @Permissions('dental.schedule.manage')
  async setHours(@Param('chairId', UuidParam) chairId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.chairs.replaceHours(chairId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Post('chairs/:chairId/blocks')
  @Permissions('dental.schedule.manage')
  async createBlock(@Param('chairId', UuidParam) chairId: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.createChairBlock(chairId, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Delete('chairs/:chairId/blocks/:blockId')
  @Permissions('dental.schedule.manage')
  async deleteBlock(@Param('chairId', UuidParam) chairId: string, @Param('blockId', UuidParam) blockId: string, @Req() req: any) {
    return { success: true, data: await this.booking.deleteChairBlock(chairId, blockId, callerHeaders(req, tenantId())) };
  }

  // ─── Quote, slots and booking ─────────────────────────────────────────────

  @Post('scheduling/quote')
  @Permissions('dental.schedule.read')
  async quote(@Body() body: Record<string, unknown>) {
    return { success: true, data: await this.booking.quote(body ?? {}) };
  }

  @Post('scheduling/slots')
  @Permissions('dental.schedule.read')
  async slots(@Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.slots(body ?? {}, pickFacility(body?.facilityId, req), callerHeaders(req, tenantId())) };
  }

  @Post('appointments')
  @Permissions('dental.schedule.book')
  async book(@Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.book(body ?? {}, pickFacility(body?.facilityId, req), callerHeaders(req, tenantId())) };
  }

  @Get('appointments/:appointmentId')
  @Permissions('dental.schedule.read')
  async getAppointment(@Param('appointmentId', UuidParam) id: string) {
    return { success: true, data: await this.booking.get(id) };
  }

  @Post('appointments/:appointmentId/reschedule')
  @Permissions('dental.schedule.book')
  async reschedule(@Param('appointmentId', UuidParam) id: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.reschedule(id, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Post('appointments/:appointmentId/cancel')
  @Permissions('dental.schedule.book')
  async cancel(@Param('appointmentId', UuidParam) id: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.cancel(id, body ?? {}, callerHeaders(req, tenantId())) };
  }

  /** Board actions: confirm, check_in, start, complete, no_show. */
  @Post('appointments/:appointmentId/status')
  @Permissions('dental.board.update')
  async status(@Param('appointmentId', UuidParam) id: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.setStatus(id, body ?? {}, callerHeaders(req, tenantId())) };
  }

  @Get('board')
  @Permissions('dental.board.read')
  async board(@Query() q: { date?: string; facilityId?: string }, @Req() req: any) {
    return { success: true, data: await this.booking.board(String(q?.date ?? ''), pickFacility(q?.facilityId, req), callerHeaders(req, tenantId())) };
  }

  // ─── Emergency holds ──────────────────────────────────────────────────────

  @Get('holds')
  @Permissions('dental.schedule.read')
  async holds(@Query() q: { facilityId?: string; from?: string; to?: string }, @Req() req: any) {
    return { success: true, data: await this.booking.holds(pickFacility(q?.facilityId, req), q?.from, q?.to, callerHeaders(req, tenantId())) };
  }

  @Post('holds')
  @Permissions('dental.schedule.manage')
  async createHold(@Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.booking.createHold(body ?? {}, pickFacility(body?.facilityId, req), callerHeaders(req, tenantId())) };
  }

  @Post('holds/:id/release')
  @Permissions('dental.schedule.manage')
  async releaseHold(@Param('id', UuidParam) id: string, @Req() req: any) {
    return { success: true, data: await this.booking.releaseHold(id, callerHeaders(req, tenantId())) };
  }

  // ─── Patient visits ───────────────────────────────────────────────────────

  /** Dental visits, recalls and waitlist entries of one patient. */
  @Get('patients/:patientId/visits')
  @Permissions('dental.schedule.read')
  async visits(@Param('patientId', UuidParam) patientId: string) {
    const visits = await this.booking.patientVisits(patientId);
    const [recalls, waitlist] = await Promise.all([this.recalls.forPatient(patientId), this.waitlist.forPatient(patientId)]);
    return { success: true, data: { visits, recalls, waitlist } };
  }

  // ─── Waitlist ─────────────────────────────────────────────────────────────

  @Get('waitlist')
  @Permissions('dental.schedule.read')
  async waitlistList(@Query() q: Record<string, string>) {
    return { success: true, data: await this.waitlist.list(q ?? {}, paging(q, 25)) };
  }

  @Post('waitlist')
  @Permissions('dental.schedule.book')
  async waitlistCreate(@Body() body: Record<string, unknown>, @Req() req: any) {
    return { success: true, data: await this.waitlist.create(body ?? {}, pickFacility(body?.facilityId, req)) };
  }

  @Get('waitlist/:id')
  @Permissions('dental.schedule.read')
  async waitlistGet(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.waitlist.get(id) };
  }

  @Patch('waitlist/:id')
  @Permissions('dental.schedule.book')
  async waitlistUpdate(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.waitlist.update(id, body ?? {}) };
  }

  @Post('waitlist/:id/offer')
  @Permissions('dental.schedule.book')
  async waitlistOffer(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.waitlist.offer(id, body ?? {}) };
  }

  @Post('waitlist/:id/remove')
  @Permissions('dental.schedule.book')
  async waitlistRemove(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.waitlist.remove(id, body ?? {}) };
  }

  // ─── Recalls ──────────────────────────────────────────────────────────────

  @Get('recalls')
  @Permissions('dental.schedule.read')
  async recallList(@Query() q: Record<string, string>, @Req() req: any) {
    return { success: true, data: await this.recalls.list(q ?? {}, paging(q, 25), facilityId(req)) };
  }

  @Get('recalls/:id')
  @Permissions('dental.schedule.read')
  async recallGet(@Param('id', UuidParam) id: string) {
    return { success: true, data: await this.recalls.get(id) };
  }

  @Get('patients/:patientId/recalls')
  @Permissions('dental.schedule.read')
  async recallsForPatient(@Param('patientId', UuidParam) patientId: string) {
    return { success: true, data: await this.recalls.forPatient(patientId) };
  }

  @Post('patients/:patientId/recalls')
  @Permissions('dental.recall.manage')
  async recallCreate(@Param('patientId', UuidParam) patientId: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.recalls.create(patientId, body ?? {}) };
  }

  @Patch('recalls/:id')
  @Permissions('dental.recall.manage')
  async recallUpdate(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.recalls.update(id, body ?? {}) };
  }

  @Post('recalls/:id/cancel')
  @Permissions('dental.recall.manage')
  async recallCancel(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.recalls.cancel(id, body ?? {}) };
  }

  @Post('recalls/:id/contacts')
  @Permissions('dental.recall.manage')
  async recallContact(@Param('id', UuidParam) id: string, @Body() body: Record<string, unknown>) {
    return { success: true, data: await this.recalls.addContact(id, body ?? {}) };
  }
}
