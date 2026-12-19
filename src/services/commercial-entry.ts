export function isStoreKeyword(text: string): boolean {
  return /^comprar[\s!?.,🧡✨]*$/iu.test(text.trim());
}

export function hasStoreCallToAction(caption: string): boolean {
  return /\b(?:coment[ae]|digit[ae]|escrev[ae]|mand[ae]|envi[ae])\s+(?:a palavra\s+)?["“'‘]?comprar\b/i.test(caption) &&
    !/\b(?:coment[ae]|digit[ae]|escrev[ae]|mand[ae]|envi[ae])\s+(?:a palavra\s+)?["“'‘]?ritual\b/i.test(caption) &&
    !/\b(?:não|nao|nunca)\b/i.test(caption);
}

export function isHotCommercialMessage(text: string): boolean {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return isStoreKeyword(text) ||
    /\b(?:checkout|pix|frete|parcelar|parcelamento|preco|valor|quanto custa|quanto fica|onde (?:eu )?compro|quero comprar|(?:manda|envia|passa|quero) (?:me )?(?:o )?link)\b/.test(plain);
}
