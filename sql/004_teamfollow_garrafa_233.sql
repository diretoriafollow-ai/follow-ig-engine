-- Atualiza a oferta oficial de entrada #TeamFollow (Ritual 28 Dias) para o bundle #337152
-- 4 caixas de HydroGlow + nova Garrafa Follow 600 ml + 2 cartelas de Adesivos Follow + frete grátis
-- Valor cheio separado: R$ 359,50 (4x R$ 79,90 + R$ 39,90) -> Entrada criadora: R$ 233,92 (R$ 226,90 no Pix)
UPDATE offers_config
SET
  version = '2026-12-22-V3',
  active = TRUE,
  boxes = 4,
  sachets = 28,
  list_price_brl = 359.50,
  price_brl = 233.92,
  coupon_code = 'BUNDLE337152',
  includes_glass = TRUE,
  free_shipping = TRUE,
  checkout_url = 'https://follownutrition.com.br/ritual28/',
  valid_until_utc = '2027-06-01T02:59:59Z',
  last_yampi_ok = TRUE,
  updated_at = NOW()
WHERE offer_code IN ('STANDARD229', 'NATAL229');

INSERT INTO schema_migrations (version) VALUES ('004_teamfollow_garrafa_233') ON CONFLICT DO NOTHING;
