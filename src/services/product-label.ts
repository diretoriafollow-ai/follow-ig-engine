// HydroGlow Strawberry Lychee. The packaging is the authority for these replies.
export const LABEL_REPLIES = {
  taurine: 'O HydroGlow Strawberry Lychee não contém taurina.',
  ingredients: 'O HydroGlow Strawberry Lychee traz colágeno hidrolisado, L-leucina, L-valina, L-isoleucina, glicina, lisina, prolina, eletrólitos balanceados (cloreto de sódio, bisglicinato de cálcio, cloreto de potássio e citrato de magnésio), metilsulfonilmetano (MSM), vitamina C (ácido ascórbico), D-biotina, aroma idêntico ao natural de morango, baunilha e lichia, ácido cítrico, dióxido de silício, estévia (glicosídeos de esteviol) e corante rosa.',
  preparation: 'É super prático: só diluir 1 sachê (17 g) em 250 a 300 mL de água, mexer bem e consumir logo após o preparo (1 dose ao dia para adultos a partir de 19 anos). Se preferir mais leve ou quiser render mais, pode colocar mais água 🧡',
  dose: 'A indicação é de 1 dose ao dia para adultos a partir de 19 anos. Uma dose equivale a 1 sachê (17 g) 🧡',
  benefits: [
    'O HydroGlow é um sachê prático pra misturar na água que reúne colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e biotina, no sabor Morango com Lichia 🧡',
    '',
    'A vitamina C auxilia na formação do colágeno, a biotina contribui para a manutenção do cabelo e da pele e o cálcio auxilia na formação e manutenção de ossos e dentes. É hidratação de dentro pra fora que te ajuda também no cabelo, pele e unhas.',
    '',
    'Tudo isso zero açúcar, sem lactose e sem glúten ✨',
  ].join('\n'),
  stimulation: 'O rótulo do HydroGlow não indica efeito estimulante nem benefício de energia, foco ou desempenho.',
  flavor: 'O sabor do HydroGlow é Morango com Lichia.',
  nutrition: 'Cada sachê de 17 g do HydroGlow tem 52 kcal e 13 g de proteínas (com colágeno hidrolisado e aminoácidos), zero açúcar, sem glúten e sem lactose 🧡',
  overview: [
    'O HydroGlow é um sachê prático pra misturar na água que reúne colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e biotina, no sabor Morango com Lichia 🧡',
    '',
    'A vitamina C auxilia na formação do colágeno, e a biotina contribui para a manutenção do cabelo e da pele. É hidratação de dentro pra fora que te ajuda também no cabelo, pele e unhas.',
    '',
    'Tudo isso zero açúcar, sem lactose e sem glúten ✨',
  ].join('\n'),
} as const;

export type LabelTopic = keyof typeof LABEL_REPLIES | 'review';

function normalize(text: string) {
  return text.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const CONSUMPTION = /\b(?:suplemento|sache|doses?|tomar?|tomo|tomei|consumir|consumo|usar|uso|ingerir|beber|bebo)\b/;
const PRODUCT = /\b(?:hydro\s*glow|produto|suplemento|sache)\b/;
const INDIVIDUAL = /\b(?:gestant\w*|gravid\w*|lactant\w*|amament\w*|alerg\w*|bariatric\w*|diabetes|hipertens\w*|medicamento\w*|remedio\w*|contraindic\w*|efeitos? colaterais|faz mal|seguro para|menor de idade|1[0-8] anos)\b/;
const DURATION = /\b(?:uso (?:e |seria )?continu[oa]|continuamente|indefinidamente|ininterrupt\w*|sem (?:pausa|parar|interrupcao)|(?:por|pra|para) (?:toda a vida|sempre|tempo indeterminado)|(?:quanto|por quanto) tempo|por (?:\d+|varios) (?:meses|anos)|manter (?:os )?resultados?|precisa (?:fazer |de )?(?:pausa|intervalo)|posso (?:continuar|tomar direto))\b/;
const COMMERCIAL_COMPLEMENT = /^(?:como\b|cupom\b|link\b|frete\b|desconto\b|estoque\b|entrega\b|parceria\b|proposta\b|vaga\b|opcao\b|parcelamento\b|brinde\b|copo\b|garraf(?:a|inha)\b|adesiv\w*\b|roteiro\b|reteiro\b|briefing\b|grupo\b|portal\b|comissao\b|mensalidade\b|contrato\b|garantia\b|prazo\b|meta\b|minimo\b|seguidores\b|disponivel\b|kit\b|ritual\b|que\s+(?:comprar|pagar|postar|gravar|vender|ter|fazer)\b|algum(?:a)?\s+(?:roteiro|reteiro|brinde|desconto|cupom|vantagem|beneficio|regra|meta|prazo|garantia|opcao|kit|link|mensalidade|contrato|requisito|custo|taxa|minimo)\b|de\s+(?:\d+|uma|duas|quatro|oito)\s+caixas?\b|(?:\d+|uma|duas|quatro|oito)\s+caixas?\b)/;

export function labelTopic(raw: string, followsLabel = false): LabelTopic | undefined {
  const text = normalize(raw);
  if (INDIVIDUAL.test(text) || (DURATION.test(text) && (followsLabel || CONSUMPTION.test(text) || /\b(?:resultados|continuamente|indefinidamente|uso continuo)\b/.test(text))) ||
      /\b(?:posso (?:tomar|consumir|usar)\b(?!\s+(?:o |meu )?(?:cupom|link|desconto)\b)|quanto (?:eu )?(?:posso|devo) (?:tomar|usar)|(?:usar|tomar|misturar) junto com|pode misturar com (?!agua\b))\b/.test(text) ||
      /\b(?:serve como tratamento|(?:e|vira) (?:um )?tratamento|tem efeito terapeutico)\b/.test(text) ||
      ((followsLabel || PRODUCT.test(text)) && /\b(?:e seguro|interage|tratamento|cura|trata|previne)\b/.test(text))) return 'review';
  if (/\btaurina\b/.test(text)) return 'taurine';
  if (/\b(?:cafeina|creatina|melatonina|corantes?)\b/.test(text)) return 'ingredients';
  if (/\b(?:tem|contem|possui|leva) (?:colageno(?: hidrolisado)?|eletrolitos|vitamina c|biotina|msm|glicina|leucina)\b/.test(text)) return 'ingredients';
  if (/\b(?:valor energetico|calorias|kcal|quanto(?:s| de)? (?:gramas de )?(?:proteinas?|colageno)|zero acucar|sem (?:lactose|gluten)|contem (?:lactose|gluten))\b/.test(text)) return 'nutrition';
  const isCreatorBioFocus =
    /\b(?:foco\s+em\s+(?:treino|rotina|saude|beleza|moda|lifestyle|conteudo|mulheres|emagrecimento|bem[- ]estar|fitness|vida)|parceria|criadora?\s+de\s+conteudo|ugc|apresentar\s+(?:o\s+)?meu\s+perfil)\b/.test(text) &&
    !/\b(?:estimulant\w*|taurina|cafeina|da\s+energia|d[aá]\s+disposicao|da\s+foco|d[aá]\s+foco|efeito\s+estimulante|pre[- ]treino)\b/.test(text);
  if (!isCreatorBioFocus && /\b(?:energia|energetic\w*|estimulant\w*|foco|desempenho|disposicao|concentracao|performance)\b/.test(text) &&
      (followsLabel || PRODUCT.test(text) || /\b(?:da|traz|mais|efeito|serve|ajuda|melhora|fornece|aumenta|energia (?:pra|para))\b/.test(text))) return 'stimulation';
  if (/\b(?:quais (?:sao )?(?:os )?(?:ingredientes|ativos|componentes|nutrientes)|(?:qual|ver|ler|enviar) (?:e )?(?:a )?(?:formula|composicao)|ingredientes do|composicao|formula|formulacao|lista de ingredientes|do que (?:e )?feito|colageno ou eletrolitos|colageno e eletrolitos|o que (?:vem|tem) (?:na formula|no sache|no hydro\s*glow|nele))\b/.test(text)) return 'ingredients';
  if (/\b(?:qual (?:e )?(?:o )?sabor|tem (?:sabor|gosto) de que)\b/.test(text)) return 'flavor';
  if (/\b(?:qual (?:e )?(?:a )?dose|dose diaria|quant[ao]s? (?:saches|doses) (?:ao|por) dia|(?:quantas|quantas vezes) (?:vezes )?(?:se toma|toma|pode|por dia)|(?:quantas vezes )?ao dia|(?:cada|per) dia|toma todo dia)\b/.test(text)) return 'dose';
  if (/\b(?:modo de preparo|(?:como|qual a forma de) (?:que )?(?:eu )?(?:prepar\w*|tom[ao]\w*|mistur\w*|dilui\w*|consum\w*|usar|usa|beb\w*)|quanto (?:de )?agua|quantos (?:ml|mililitros)|em quantos ml|como funciona o preparo)\b/.test(text)) return 'preparation';
  if (/\b(?:beneficios|pra que serve|para que serve|o que (?:ele|isso) faz|quais? (?:os )?efeitos|qual (?:e )?o efeito)\b/.test(text)) return 'benefits';
  const complement = text.match(/^(?:(?:oi+|ola)[!,. ]+)?(?:e )?(?:tem|contem|possui|leva|adicionaram) (?:o |a )?([^.!?]+)/)?.[1];
  if (/\b(?:cafeina|creatina|melatonina|glutamina|colageno|eletrolitos|aminoacidos|biotina|vitamina\s*[a-z0-9]+|msm|glicina|leucina|lactose|gluten|zinco|acucar)\b/.test(text) ||
      (complement && !COMMERCIAL_COMPLEMENT.test(complement)) ||
      ((followsLabel || PRODUCT.test(text)) && /\b(?:contem|possui|leva|adicionaram)\s+/.test(text))) return 'review';
}

export function looksLikeLabelOutput(text: string): boolean {
  const normalized = normalize(text);
  return /\b(?:formula|composicao|ingredientes?|extrato de|colageno|eletrolitos|aminoacidos|biotina|vitamina\s*[a-z0-9]+|lactose|gluten|l-?(?:leucina|glicina)|\d+\s*kcal|zero acucar|prevencao|terapeutic\w*|imunidade|metabolismo|cogniti\w*)\b/.test(normalized) ||
    /\b(?:doses? (?:a[oa]|por) dia|\d+\s*(?:ml|mg|gramas?)\b|(?:estimula|aumenta|reduz|melhora|garante)\b[^.?!]{0,45}\b(?:resultados?|sono|foco|desempenho|hidratacao|inflamacao|absor[cç][aã]o)|hidrata(?:r|cao)?\b[^.?!]{0,35}\b(?:pele|corpo|rapidamente|profundamente))\b/.test(normalized);
}

export function officialLabelTopicForDraft(draft: string): keyof typeof LABEL_REPLIES | undefined {
  const plain = normalize(draft);
  if (!validateOutboundSafety(draft) || INDIVIDUAL.test(plain) || DURATION.test(plain)) return;
  const exact = (Object.keys(LABEL_REPLIES) as Array<keyof typeof LABEL_REPLIES>)
    .find(topic=>LABEL_REPLIES[topic]===draft);
  if (exact) return exact;
  if (/\b(?:extrato de|glucomanano|pectina|glutamina|probioticos?|zinco)\b/.test(plain)) return;
  if (/\b250\s*(?:a|ate)\s*300\s*(?:ml|mililitros)\b/.test(plain)) return 'preparation';
  if (/\b(?:uma|1) dose (?:ao|por) dia\b/.test(plain) && /\b19 anos\b/.test(plain)) return 'dose';
  // Se o rascunho explica o produto de forma ampla (colágeno + eletrólitos/vitamina C/biotina), priorizar overview de alto valor mesmo que também cite zero açúcar/glúten/lactose!
  if (
    (/\bcolageno\b/.test(plain) && /\b(?:eletrolitos|vitamina c|biotina)\b/.test(plain)) ||
    /\bcolageno hidrolisado\b/.test(plain) ||
    (/\b(?:eletrolitos|vitamina c|biotina)\b/.test(plain) && /\b(?:hidro\s*glow|hydro\s*glow|produto|sache)\b/.test(plain))
  ) {
    return 'overview';
  }
  if (/\b(?:52\s*kcal|13\s*g(?:ramas)?\s+de\s+proteinas?|zero acucar|sem acucar|nao contem (?:gluten|lactose)|sem (?:gluten|lactose))\b/.test(plain)) return 'nutrition';
  if (/\bmorango com lichia\b/.test(plain)) return 'flavor';
}

export function validateOutboundSafety(text:string,verifiedCatalog=false): boolean {
  if (Object.values(LABEL_REPLIES).some(reply=>reply===text)) return true;
  const plain=normalize(text);
  if (/[—–]/u.test(text) ||
      /\b(?:taurina|cafeina|guarana|creatina|melatonina|cur(?:a|ar|ado|ados)|tratamentos?|trata|previne|termogenico|estimulantes?|energia|unico no brasil|resultados? garantid[oa]s?)\b/.test(plain) ||
      /\b(?:13\s*[- ]?g(?:ramas)?\s*(?:de\s+)?colageno|0\s*%\s*(?:de\s+)?corantes?|sem corantes?|(?:contem|tem|leva|adicionamos)\s+acucar)\b/.test(plain) ||
      /\b(?:parceria(?: oficial)?|team\s*follow|portal|cupom|comissao)\b.{0,70}\b(?:so|somente|apenas|exclusiv\w*|a partir d[eo]|liberada (?:so|somente|apenas|a partir))\b.{0,35}\b(?:4|quatro|ritual(?: de 4| 28| completo))\b/.test(plain) ||
      /\b(?:2|duas)\s*caixas?\b.{0,70}\bnao (?:da acesso|inclui|entra|libera)\b.{0,35}\b(?:parceria|team\s*follow|portal|cupom|comissao)\b/.test(plain)) return false;
  const isolated = plain.replace(/nao inclui (?:o copo com adesivos|os adesivos follow) de brinde[^.?!]*/g,'');
  if (!verifiedCatalog && /\b(?:489[,.]92|269[,.]90|154[,.]90|79[,.]90|220(?:[,.]00)?)\b/.test(isolated) &&
      /\b(?:creator28|entrada no programa|reposicao gratuita|copo.{0,25}(?:de brinde|gratis)|ganha.{0,20}(?:copo|acesso)|(?:entra|da acesso).{0,30}team\s*follow)\b/.test(isolated)) return false;
  for (const line of plain.split(/(?<=[.!?])\s+|\s*•\s*/)) {
    const publicPrice = /\b(?:269[,.]90|154[,.]90|79[,.]90|220[,.]00)\b/.test(line);
    if (publicPrice && /\b(?:teamfollow|creator28|entrada no programa|copo (?:oficial )?(?:de brinde|gratis)|reposicao gratuita)\b/.test(line)) {
      if (!/\bnao inclui (?:o copo com adesivos|os adesivos follow) de brinde\b/.test(line)) return false;
    }
  }
  return true;
}
