<?php
/**
 * Ponte de Espelhamento Seguro (Hostinger -> Railway follow-ig-engine)
 *
 * Objetivo: encaminhar uma cópia NÃO-BLOQUEANTE de cada webhook autenticado da Meta
 * para o novo motor no Railway em modo SHADOW / DRY_RUN, sem jamais atrasar ou
 * quebrar o webhook atual da Follow Nutrition.
 *
 * Uso: chamar follow_mirror_meta_webhook_to_railway($rawBody, $sigHeader, $railwayUrl)
 * logo após validar a assinatura do webhook atual na Hostinger.
 */
function follow_mirror_meta_webhook_to_railway(
    string $rawBody,
    string $signatureHeader,
    string $railwayWebhookUrl
): void {
    if ($railwayWebhookUrl === '' || $rawBody === '') {
        return;
    }

    $ch = curl_init($railwayWebhookUrl);
    if ($ch === false) {
        return;
    }

    $headers = [
        'Content-Type: application/json',
        'X-Follow-Mirrored: 1',
    ];
    if ($signatureHeader !== '') {
        $headers[] = 'X-Hub-Signature-256: ' . $signatureHeader;
    }

    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $rawBody,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        // Timeout curto (1.5s) para nunca segurar a resposta 200 OK à Meta
        CURLOPT_CONNECTTIMEOUT_MS => 800,
        CURLOPT_TIMEOUT_MS => 1500,
    ]);

    // Falha silenciosa intencional: o espelho nunca pode derrubar o webhook principal
    @curl_exec($ch);
    curl_close($ch);
}
