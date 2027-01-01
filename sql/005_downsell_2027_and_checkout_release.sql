-- Atualiza validade do DOWNSELL119 (cupom RITUAL2 ativo na Yampi até 19/10/2027)
UPDATE offers_config
SET
  active = TRUE,
  valid_until_utc = '2027-10-19T02:59:59Z',
  last_yampi_ok = TRUE,
  updated_at = NOW()
WHERE offer_code = 'DOWNSELL119';

-- Libera conversas retidas apenas pela expiração de data do DOWNSELL119
UPDATE conversations
SET
  hold_reason = NULL,
  updated_at = NOW()
WHERE hold_reason = 'offer_expired:DOWNSELL119';

-- Reativa follow-ups de CHECKOUT retidos por buyer_identity_unverified ainda dentro da janela 24h da Meta
UPDATE followups_scheduled
SET
  status = 'PENDING',
  cancel_reason = NULL,
  scheduled_for = NOW(),
  updated_at = NOW()
WHERE stage = 'CHECKOUT'
  AND status = 'HELD'
  AND cancel_reason = 'buyer_identity_unverified'
  AND inbound_at IS NOT NULL
  AND inbound_at >= (NOW() - INTERVAL '23 hours 30 minutes');

INSERT INTO schema_migrations (version) VALUES ('005_downsell_2027_and_checkout_release') ON CONFLICT DO NOTHING;
