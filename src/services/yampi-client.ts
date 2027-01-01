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
  private paidNameCache: { expiresAt: number; hashes: Set<string> } | null = null;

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
        const igUserId = /^ig_[0-9]{6,30}$/.test(utmTerm) ? utmTerm.slice(3) : undefined;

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

  async checkRecentPaidByInstagram(igUserId:string, linkedOrders?:readonly string[]): Promise<boolean|undefined> {
    if (!this.configured) return;
    try {
      const signal=AbortSignal.timeout(12_000);
      const seen=new Set<string>();
      const linked=new Set(linkedOrders);
      let total:number|undefined;
      let pageSize:number|undefined;
      // O provedor pode limitar a página. Nunca liberar o envio com uma leitura parcial ou instável.
      for (let page=1;page<=20;page++) {
        const response=await fetch(this.baseUrl+`/orders?status_id=paid&limit=100&page=${page}`,
          {headers:this.headers,signal,redirect:'error'});
        if (!response.ok) return;
        const json=await response.json() as {data?:{id:number|string;utm_term?:string}[];
          meta?:{pagination?:{current_page:number;total_pages:number;total:number;per_page:number}}};
        const p=json.meta?.pagination;
        if (!Array.isArray(json.data) || !p || p.current_page!==page ||
            !Number.isSafeInteger(p.total) || p.total<0 || !Number.isSafeInteger(p.per_page) || p.per_page<1 ||
            p.total_pages!==Math.max(1,Math.ceil(p.total/p.per_page)) ||
            p.total!==(total??p.total) || p.per_page!==(pageSize??p.per_page)) return;
        total=p.total;
        pageSize=p.per_page;
        if (json.data.length!==Math.min(pageSize,total-seen.size)) return;
        for (const order of json.data) {
          const id=String(order.id);
          if (!/^[1-9][0-9]*$/.test(id) || seen.has(id)) return;
          if (linked.has(id) || order.utm_term==='ig_'+igUserId) return true;
          seen.add(id);
        }
        if (p.total_pages===page) return seen.size===total && linkedOrders!==undefined ? false : undefined;
      }
    } catch { return; }
  }

  /**
   * Verifica de forma leve (cache de 3 min em memória, somente hashes SHA-256)
   * se um nome completo de perfil IG corresponde a um pedido pago recente na Yampi.
   */
  async isPaidByProfileName(fullName?: string): Promise<boolean | undefined> {
    if (!this.configured) return false;
    const raw = (fullName || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const parts = raw.split(' ').filter((w) => w.length >= 2);
    if (parts.length < 2 || raw.length < 6) return false;
    const targetHash = hashIdentity(raw);

    const now = Date.now();
    if (this.paidNameCache && this.paidNameCache.expiresAt > now) {
      return this.paidNameCache.hashes.has(targetHash);
    }
    try {
      const hashes = new Set<string>();
      const signal = AbortSignal.timeout(10_000);
      for (let page = 1; page <= 3; page++) {
        const res = await fetch(
          `${this.baseUrl}/orders?status_id=paid&limit=50&page=${page}&include=customer`,
          { headers: this.headers, signal },
        );
        if (!res.ok) return undefined;
        const json: any = await res.json();
        const rows: any[] = Array.isArray(json?.data) ? json.data : [];
        if (rows.length === 0) break;
        for (const order of rows) {
          const name = String(order.customer?.data?.name || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (name.length >= 6) hashes.add(hashIdentity(name));
        }
        if (rows.length < 50) break;
      }
      this.paidNameCache = { expiresAt: now + 3 * 60_000, hashes };
      return hashes.has(targetHash);
    } catch {
      return undefined;
    }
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

  /**
   * Verifica na API da Yampi se um bundle oficial está ativo (somente leitura).
   */
  async verifyBundleActive(bundleId: number): Promise<{ ok: boolean; reason?: string }> {
    if (!this.configured) {
      return { ok: true, reason: 'yampi_not_configured_skip' };
    }
    try {
      const url = `${this.baseUrl}/catalog/bundles/${bundleId}?skipCache=1`;
      const res = await fetch(url, { headers: this.headers });
      if (!res.ok) return { ok: false, reason: `yampi_http_${res.status}` };
      const json: any = await res.json();
      if (!json?.data?.active) return { ok: false, reason: 'bundle_inactive' };
      return { ok: true };
    } catch (err: any) {
      return { ok: false, reason: `yampi_error_${err?.message || 'unknown'}` };
    }
  }
}
