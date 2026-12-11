export type CreatorShippingIssue = 'shipment_delay' | 'shipment_damage' | 'shipment_missing_item' |
  'shipment_tracking' | 'order_issue';

export function creatorShippingIssue(body: string): CreatorShippingIssue | undefined {
  const text = body.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const shipping = /\b(?:pedido|encomenda|envio|entrega|pacote|caixas?|kit|reenvio|brinde|copo|produto)\b/.test(text);
  if (shipping && /\b(?:amassad[oa]s?|avariad[oa]s?|quebrad[oa]s?|vazand[oa]|rasgad[oa]s?|veio aberto|violad[oa]s?)\b/.test(text)) {
    return 'shipment_damage';
  }
  if (shipping && /\b(?:falt(?:a|ou|aram|ando)|veio sem|nao veio|nao mandaram|enviaram errado|veio errado|recebi errado)\b/.test(text)) {
    return 'shipment_missing_item';
  }
  if (shipping && /\b(?:nao (?:chegou|recebi|entregaram|foi entregue)|nao (?:me )?entregaram|atras(?:ou|ad[oa]s?|o)|consta como entregue|extravi(?:o|ado))\b/.test(text)) {
    return 'shipment_delay';
  }
  if (/\b(?:(?:qual (?:e |seria )?|cade |nao recebi |(?:me )?manda(?:m|r)? |(?:voce )?tem )(?:o )?(?:codigo de )?(?:rastreio|rastreamento)|ja (?:enviaram|despacharam)|(?:cade|onde esta) (?:o |meu |a minha )?(?:pedido|envio|reenvio|encomenda)|quando (?:o pedido )?(?:chega|sai|vai chegar))\b/.test(text) ||
      /\b(?:rastreio|rastreamento)\s*\?/.test(text)) {
    return 'shipment_tracking';
  }
  if (/\b(?:problema (?:no|com (?:o|meu)) pedido|pedido (?:errado|duplicado|cancelado)|dados errados (?:no|do) pedido)\b/.test(text)) {
    return 'order_issue';
  }
}
