import { BadGatewayException, HttpException, Injectable, Logger } from '@nestjs/common';

/** Headers of the incoming request that core needs to apply its own auth, tenant and facility rules. */
type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface CallerHeaders {
  authorization: string;
  tenantId: string;
  facilityId?: string | null;
}

export function callerHeaders(req: { headers?: Record<string, unknown> }, tenantId: string): CallerHeaders {
  const auth = req?.headers?.authorization;
  const facility = req?.headers?.['x-facility-id'];
  return {
    authorization: typeof auth === 'string' ? auth : '',
    tenantId,
    facilityId: typeof facility === 'string' ? facility : null,
  };
}

/**
 * Writes to core clinical records go through core's own HTTP API, with the
 * caller's token, so core validation, permissions (diagnosis.create,
 * clinical_order.update ...) and audit still apply. The plugin runs inside the
 * clinical service, so it calls the same process on its own port.
 *
 * Core 4xx answers are passed on with their status and message; anything else
 * (network, 5xx) becomes 502 so the caller can retry.
 */
@Injectable()
export class CoreApiClient {
  private readonly logger = new Logger('DentalCoreApi');
  private readonly baseUrl = (process.env.DENTAL_CORE_API_URL || `http://127.0.0.1:${process.env.PORT ?? 3011}`).replace(/\/+$/, '')
    + '/api/v1';

  private readonly rcmUrl = (process.env.RCM_SERVICE_URL || 'http://localhost:3012').replace(/\/+$/, '') + '/api/v1';

  private readonly foundationUrl = (process.env.FOUNDATION_BASE_URL || 'http://localhost:3010').replace(/\/+$/, '') + '/api/v1';

  /** A call to the clinical service's own core API. */
  request<T>(caller: CallerHeaders, method: HttpMethod, path: string, body?: unknown): Promise<T> {
    return this.send<T>('Core', this.baseUrl, caller, method, path, body);
  }

  /** A call to the RCM service (prices, charges) with the same caller headers. */
  rcm<T>(caller: CallerHeaders, method: HttpMethod, path: string, body?: unknown): Promise<T> {
    return this.send<T>('RCM', this.rcmUrl, caller, method, path, body);
  }

  /** A call to the Foundation service (spaces) with the same caller headers. */
  foundation<T>(caller: CallerHeaders, method: HttpMethod, path: string, body?: unknown): Promise<T> {
    return this.send<T>('Foundation', this.foundationUrl, caller, method, path, body);
  }

  private async send<T>(service: string, baseUrl: string, caller: CallerHeaders, method: HttpMethod, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      authorization: caller.authorization,
      'x-tenant-id': caller.tenantId,
      'content-type': 'application/json',
    };
    if (caller.facilityId) headers['x-facility-id'] = caller.facilityId;
    let res: Response;
    try {
      const init: RequestInit = { method, headers, signal: AbortSignal.timeout(15_000) };
      if (body !== undefined) init.body = JSON.stringify(body);
      res = await fetch(`${baseUrl}${path}`, init);
    } catch (err) {
      this.logger.error(`${method} ${path} failed: ${(err as Error).message}`);
      throw new BadGatewayException(`${service} service did not answer (${method} ${path})`);
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const raw = json?.message ?? json?.error?.message ?? json?.error ?? text;
      const message = Array.isArray(raw) ? raw.join('; ') : String(raw || res.statusText);
      if (res.status >= 400 && res.status < 500) throw new HttpException(`${service}: ${message}`, res.status);
      this.logger.error(`${method} ${path} returned ${res.status}: ${message}`);
      throw new BadGatewayException(`${service} service error (${res.status}) on ${method} ${path}`);
    }
    // Responses may be wrapped as { success, data }.
    return (json && typeof json === 'object' && 'data' in json && 'success' in json ? json.data : json) as T;
  }
}
