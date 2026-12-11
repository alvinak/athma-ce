import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@zeal/database-clinical';
import { SqlParams, toCamel } from '../common/sql';
import { rethrowUnique, rule, tenantId, userId } from '../common/request';
import { validateCatalogEntry, PROCEDURE_CATEGORIES } from '../rules/catalog';
import { ilikeAny, likePattern } from '../rules/pagination';

export interface CatalogItem {
  id: string;
  code: string;
  externalCode: string | null;
  name: string;
  category: string;
  toothScope: string;
  requiresSurfaces: boolean;
  resultingCondition: string | null;
  billingCode: string | null;
  listPriceMinor: number | null;
  currency: string | null;
  prepMinutes: number;
  baseMinutes: number;
  perToothMinutes: number;
  cleanupMinutes: number;
  consentTemplateCode: string | null;
  requiresLab: boolean;
  requiresLotCapture: boolean;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const COLUMNS = `id, code, external_code, name, category, tooth_scope, requires_surfaces, resulting_condition,
  billing_code, list_price_minor, currency, prep_minutes, base_minutes, per_tooth_minutes, cleanup_minutes,
  consent_template_code, requires_lab, requires_lot_capture, active, created_at, updated_at`;

function optText(v: unknown, max: number, name: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (s.length > max) throw new BadRequestException(`${name} is longer than ${max} characters`);
  return s || null;
}

function optPrice(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new BadRequestException('listPriceMinor must be a whole number of minor units, 0 or more');
  return n;
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: { category?: string; search?: string; includeInactive?: boolean; limit: number; offset: number }) {
    const q = new SqlParams().where('tenant_id = {}::uuid', tenantId());
    if (!filter.includeInactive) q.where('active = true');
    if (filter.category) q.where('category = {}', filter.category);
    if (filter.search) q.where(ilikeAny(['code', 'name', 'external_code'], q.bind(likePattern(filter.search))));
    const where = q.whereSql();
    const [rows, count] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT ${COLUMNS} FROM plugin_dental.procedure_catalog ${where}
          ORDER BY code LIMIT ${filter.limit} OFFSET ${filter.offset}`,
        ...q.values,
      ),
      this.prisma.$queryRawUnsafe<Array<{ total: bigint }>>(
        `SELECT COUNT(*) AS total FROM plugin_dental.procedure_catalog ${where}`, ...q.values,
      ),
    ]);
    return { items: rows.map((r) => toCamel<CatalogItem>(r)), total: Number(count[0]?.total ?? 0) };
  }

  async get(id: string): Promise<CatalogItem> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.procedure_catalog WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(),
    );
    if (!rows[0]) throw new NotFoundException('Catalogue item not found');
    return toCamel<CatalogItem>(rows[0]);
  }

  async getByCode(code: string): Promise<CatalogItem | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${COLUMNS} FROM plugin_dental.procedure_catalog WHERE code = $1 AND tenant_id = $2::uuid`,
      code, tenantId(),
    );
    return rows[0] ? toCamel<CatalogItem>(rows[0]) : null;
  }

  private extras(input: Record<string, unknown>) {
    const currency = optText(input.currency, 3, 'currency');
    if (currency && !/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('currency must be a 3-letter ISO code');
    return {
      externalCode: optText(input.externalCode, 20, 'externalCode'),
      resultingCondition: optText(input.resultingCondition, 40, 'resultingCondition'),
      billingCode: optText(input.billingCode, 50, 'billingCode'),
      listPriceMinor: optPrice(input.listPriceMinor),
      currency,
      consentTemplateCode: optText(input.consentTemplateCode, 100, 'consentTemplateCode'),
      requiresLab: Boolean(input.requiresLab),
      requiresLotCapture: Boolean(input.requiresLotCapture),
      active: input.active === undefined ? true : Boolean(input.active),
    };
  }

  async create(input: Record<string, unknown>): Promise<CatalogItem> {
    const v = rule(() => validateCatalogEntry(input));
    const x = this.extras(input);
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO plugin_dental.procedure_catalog
           (id, tenant_id, code, external_code, name, category, tooth_scope, requires_surfaces, resulting_condition,
            billing_code, list_price_minor, currency, prep_minutes, base_minutes, per_tooth_minutes, cleanup_minutes,
            consent_template_code, requires_lab, requires_lot_capture, active, created_by, updated_by, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
                 $20::uuid, $20::uuid, NOW(), NOW())
         RETURNING id`,
        tenantId(), v.code, x.externalCode, v.name, v.category, v.toothScope, v.requiresSurfaces, x.resultingCondition,
        x.billingCode, x.listPriceMinor, x.currency, v.durations.prepMinutes, v.durations.baseMinutes,
        v.durations.perToothMinutes, v.durations.cleanupMinutes, x.consentTemplateCode, x.requiresLab,
        x.requiresLotCapture, x.active, userId(),
      );
      return this.get(rows[0]!.id);
    } catch (err) {
      rethrowUnique(err, `Catalogue code ${v.code} already exists`);
    }
  }

  /** Full replace of the editable fields; the code itself cannot change. */
  async update(id: string, input: Record<string, unknown>): Promise<CatalogItem> {
    const current = await this.get(id);
    const v = rule(() => validateCatalogEntry({ ...current, ...input, code: current.code }));
    const x = this.extras({ ...current, ...input });
    await this.prisma.$executeRawUnsafe(
      `UPDATE plugin_dental.procedure_catalog SET
         external_code = $3, name = $4, category = $5, tooth_scope = $6, requires_surfaces = $7, resulting_condition = $8,
         billing_code = $9, list_price_minor = $10, currency = $11, prep_minutes = $12, base_minutes = $13,
         per_tooth_minutes = $14, cleanup_minutes = $15, consent_template_code = $16, requires_lab = $17,
         requires_lot_capture = $18, active = $19, updated_by = $20::uuid, updated_at = NOW()
       WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      id, tenantId(), x.externalCode, v.name, v.category, v.toothScope, v.requiresSurfaces, x.resultingCondition,
      x.billingCode, x.listPriceMinor, x.currency, v.durations.prepMinutes, v.durations.baseMinutes,
      v.durations.perToothMinutes, v.durations.cleanupMinutes, x.consentTemplateCode, x.requiresLab,
      x.requiresLotCapture, x.active, userId(),
    );
    return this.get(id);
  }

  categories(): readonly string[] {
    return PROCEDURE_CATEGORIES;
  }
}
