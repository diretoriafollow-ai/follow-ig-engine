const patterns = [
  ['aceite_repetido',/\b(?:sim sim|simmm|clarooo|querooo)\b/],
  ['permissao_para_enviar',/\b(?:pode mandar|pode enviar|manda os detalhes|pode passar)\b/],
  ['aceite_ok',/^ok[.! ]*$/],
  ['aceite_interesse',/\b(?:tenho sim|tenho interesse)\b/],
  ['opcao_menor',/\b(?:opcao menor|proposta menor|qual opcao|duas caixas)\b/],
  ['orcamento',/\b(?:caro|puxado|orcamento|nao consigo investir|ficou pesado)\b/],
  ['limite_cartao',/\b(?:cartao|sem limite|liberar limite)\b/],
  ['adiamento',/\b(?:vou ver|vejo depois|vou esperar|vou pensar|deixar para depois)\b/],
  ['indecisao',/\b(?:ainda nao sei|nao decidi)\b/],
  ['link_nao_recebido',/\b(?:nao recebi|nao chegou|nao abriu).{0,25}\blink\b/],
  ['inicio_de_creator',/\b(?:comecando agora|poucos seguidores)\b/],
  ['modelo_parceria',/\b(?:como funciona a parceria|primeiro ritual|permuta)\b/],
  ['agenda_live',/\b(?:live|gravada|gravacao)\b/],
  ['formula',/\b(?:formula|rotulo|colageno|ingredientes)\b/],
  ['envio',/\b(?:entrega|meu pedido|rastreio)\b/],
  ['saude',/\b(?:gravidez|gestante|lactante|medicamento|alergia)\b/],
  ['uso_pessoal',/\b(?:uso pessoal|so pra mim|nao quero gravar)\b/],
  ['agradecimento',/\b(?:obrigada|obrigado|valeu)\b/],
  ['compra_informada',/\b(?:comprei|paguei|fechei)\b/],
  ['recusa',/\b(?:nao quero|agora nao)\b/],
] as const;

export function countLearningPatterns(texts:string[]) {
  const counts=new Map<string,number>();
  for(const text of texts) {
    const plain=text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
    const key=patterns.find(([,pattern])=>pattern.test(plain))?.[0] ?? 'outros';
    counts.set(key,(counts.get(key) ?? 0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,20)
    .map(([pattern,count])=>({pattern,count}));
}
