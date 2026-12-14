import crypto from 'node:crypto';
import type { EngineRepository } from '../db/repository.ts';

export interface YampiClientConfig {
  alias: string;
  token: string;
  secretKey: string;
}

export function hashIdentity(raw: string): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

/**
 * Cliente Yampi estritamente SOMENTE LEITURA.
 * Sincroniza pedidos pagos no cache PostgreSQL (yampi_buyers) e verifica
 * se os cupons/ofertas configurados continuam ativos na Yampi.
 */
export class YampiReadOnlyClient {
  private baseUrl: string;
  private headers: Record<string, string>;
  private configured: boolean;

  constructor(cfg: YampiClientConfig) {
    this.configured = Boolean(cfg.alias && cfg.token && cfg.secretKey);
    this.baseUrl = `https://api.dooki.com.br/v2/${cfg.alias}`;
    this.headers = {
      'User-Token': cfg.token,
      'User-Secret-Key': cfg.secretKey,
      Accept: 'application/json',
    };
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async syncPaidBuyers(repo: EngineRepository, maxPages = 3): Promise<{ synced: number }> {
    if (!this.configured) return { synced: 0 };
    let synced = 0;

    for (let page = 1; page <= maxPages; page++) {
      const url = `${this.baseUrl}/orders?status_id=paid&limit=50&page=${page}&include=customer,items`;
      const res = await fetch(url, { headers: this.headers });
      if (!res.ok) break;
      const json: any = await res.json();
      const rows: any[] = Array.isArray(json?.data) ? json.data : [];
      if (rows.length === 0) break;

      for (const order of rows) {
        const orderId = String(order.id || order.number || '');
        if (!orderId) continue;

        const customerName = String(order.customer?.data?.name || '');
        const customerEmail = String(order.customer?.data?.email || '');
        const identitySource = customerEmail || customerName || orderId;

        const items: any[] = Array.isArray(order.items?.data) ? order.items.data : [];
        const boxesCount = items.reduce((acc, it) => acc + Number(it.quantity || 1), 0);

        // Extrai vínculo ig_ caso presente em utm_term (preserva atribuição)
        const utmTerm = String(order.utm_term || '');
        const igUserId = utmTerm.startsWith('ig_') ? utmTerm.slice(3) : undefined;

        await repo.upsertBuyer({
          yampiOrderId: orderId,
          igUserId,
          identityHash: hashIdentity(identitySource),
          paidAt: order.created_at?.date ? new Date(order.created_at.date) : new Date(),
          boxesCount,
        });
        synced += 1;
      }
    }
    return { synced };
  }

  async checkRecentPaidByInstagram(igUserId:string): Promise<boolean|undefined> {
    if (!this.configured) return;
    try {
      const signal=AbortSignal.timeout(5_000);
      for (let page=1;page<=4;page++) {
        const response=await fetch(this.baseUrl+`/orders?status_id=paid&limit=50&page=${page}`,
          {headers:this.headers,signal,redirect:'error'});
        if (!response.ok) return;
        const json=await response.json() as {data?:{utm_term?:string}[];meta?:{pagination?:{current_page?:number;total_pages?:number}}};
        if (!Array.isArray(json.data)) return;
        if (json.data.some(order=>order.utm_term==='ig_'+igUserId)) return true;
        if (json.data.length<50 || (json.meta?.pagination?.total_pages ?? Infinity)<=page) return false;
      }
    } catch { return; }
  }

  /**
   * Verifica na API da Yampi se um cupom está ativo (somente leitura).
   */
  async verifyCouponActive(couponCode: string): Promise<{ ok: boolean; reason?: string }> {
    if (!this.configured) {
      return { ok: true, reason: 'yampi_not_configured_skip' };
    }
    try {
      const url = `${this.baseUrl}/pricing/promocodes?q=${encodeURIComponent(couponCode)}`;
      const res = await fetch(url, { headers: this.headers });
      if (!res.ok) return { ok: false, reason: `yampi_http_${res.status}` };
      const json: any = await res.json();
      const rows: any[] = Array.isArray(json?.data) ? json.data : [];
      const match = rows.find(
        (c) => String(c.code || '').toUpperCase() === couponCode.toUpperCase(),
      );
      if (!match) return { ok: false, reason: 'coupon_not_found' };
      if (!match.active) return { ok: false, reason: 'coupon_inactive' };
      return { ok: true };
    } catch (err: any) {
      return { ok: false, reason: `yampi_error_${err?.message || 'unknown'}` };
    }
  }
}
