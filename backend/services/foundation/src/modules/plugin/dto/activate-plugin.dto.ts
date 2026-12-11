import { IsUUID, ValidateIf } from 'class-validator';

export class ActivatePluginDto {
  // 'loose' accepts any 8-4-4-4-12 hex id (e.g. the seeded tenant
  // 11111111-1111-1111-1111-111111111111, which is not a valid RFC 4122
  // version). Matches the convention used by other DTOs in the repo.
  @ValidateIf((o) => o.tenantId !== undefined && o.tenantId !== '')
  @IsUUID('loose' as any)
  tenantId?: string;
}
