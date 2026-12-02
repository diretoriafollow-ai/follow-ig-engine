<?php
/**
 * Painel em Tempo Real — Follow IG Engine (Railway)
 * Lê DASHBOARD_API_KEY de /domains/follownutrition.com.br/private/ig-engine.env (fora de public_html).
 * Não expõe segredos nem PII de clientes no HTML/JSON.
 */
declare(strict_types=1);

$envPath = dirname(__DIR__, 2) . '/private/ig-engine.env';
$cfg = [];
if (is_readable($envPath)) {
    foreach (file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) continue;
        [$k, $v] = explode('=', $line, 2);
        $cfg[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
    }
}

$baseUrl = rtrim($cfg['IG_ENGINE_BASE_URL'] ?? 'https://follow-ig-engine-production.up.railway.app', '/');
$apiKey  = $cfg['DASHBOARD_API_KEY'] ?? '';

function ig_engine_call(string $url, string $apiKey, string $method = 'GET'): array {
    $ch = curl_init($url);
    $headers = ['Accept: application/json', 'x-dashboard-key: ' . $apiKey];
    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 10,
    ];
    if ($method === 'POST') {
        $opts[CURLOPT_POST] = true;
        $opts[CURLOPT_POSTFIELDS] = '{}';
        $headers[] = 'Content-Type: application/json';
        $opts[CURLOPT_HTTPHEADER] = $headers;
    }
    curl_setopt_array($ch, $opts);
    $raw = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $json = is_string($raw) ? json_decode($raw, true) : null;
    return ['http' => $code, 'data' => is_array($json) ? $json : ['raw' => $raw]];
}

// Endpoint JSON para widgets do painel principal (/dash)
if (isset($_GET['json'])) {
    header('Content-Type: application/json; charset=utf-8');
    if ($apiKey === '') {
        http_response_code(503);
        echo json_encode(['ok' => false, 'error' => 'ig_engine_env_missing']);
        exit;
    }
    if (($_GET['action'] ?? '') === 'test_alert' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $r = ig_engine_call($baseUrl . '/api/dashboard/test-alert', $apiKey, 'POST');
        http_response_code($r['http'] ?: 500);
        echo json_encode($r['data']);
        exit;
    }
    $status = ig_engine_call($baseUrl . '/api/dashboard/status', $apiKey);
    $held   = ig_engine_call($baseUrl . '/api/dashboard/held', $apiKey);
    $recent = ig_engine_call($baseUrl . '/api/dashboard/recent-intents?limit=25', $apiKey);
    $offers = ig_engine_call($baseUrl . '/api/dashboard/offers', $apiKey);
    echo json_encode([
        'ok' => $status['http'] === 200,
        'status' => $status['data'],
        'held' => $held['data'],
        'recent' => $recent['data'],
        'offers' => $offers['data'],
    ]);
    exit;
}
?><!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Follow IG Engine — Monitor 24/7</title>
<style>
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;background:#0d0e11;color:#f3f4f6;padding:24px}
  .wrap{max-width:1100px;margin:0 auto}
  .top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px}
  .badge{padding:6px 12px;border-radius:999px;font-weight:700;font-size:13px;background:#16a34a22;color:#4ade80;border:1px solid #16a34a55}
  .btn{background:#f97316;color:#fff;border:0;padding:9px 14px;border-radius:8px;font-weight:600;cursor:pointer}
  .btn.sec{background:#27272a}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:20px}
  .card{background:#16181d;border:1px solid #27272a;border-radius:12px;padding:16px}
  .label{font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:.04em}
  .val{font-size:26px;font-weight:800;margin-top:6px}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th,td{padding:8px 10px;border-bottom:1px solid #27272a;text-align:left}
  th{color:#9ca3af;font-weight:600}
  .pill{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700}
  .SENT{background:#16a34a22;color:#4ade80}.DRY_RUN{background:#3b82f622;color:#60a5fa}.UNCERTAIN,.FAILED{background:#dc262622;color:#f87171}
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>
      <h2 style="margin:0">Follow IG Engine — Monitor 24/7</h2>
      <div id="sub" style="color:#9ca3af;font-size:13px;margin-top:4px">Carregando dados ao vivo do Railway...</div>
    </div>
    <div style="display:flex;gap:8px;align-items:center">
      <span id="modeBadge" class="badge">...</span>
      <button class="btn sec" onclick="loadData()">Atualizar</button>
      <button class="btn" onclick="sendTestAlert()">Testar Alerta WhatsApp</button>
    </div>
  </div>

  <div class="grid" id="kpis"></div>

  <div class="grid" style="grid-template-columns:1fr 1fr">
    <div class="card">
      <div class="label" style="margin-bottom:10px">Filas BullMQ (P1 → P4)</div>
      <table id="queuesTbl"><thead><tr><th>Fila</th><th>Aguardando</th><th>Ativos</th><th>Falhas</th></tr></thead><tbody></tbody></table>
    </div>
    <div class="card">
      <div class="label" style="margin-bottom:10px">Ofertas Validadas (Yampi)</div>
      <table id="offersTbl"><thead><tr><th>Código</th><th>Valor</th><th>Cupom</th><th>Yampi</th></tr></thead><tbody></tbody></table>
    </div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="label" style="margin-bottom:10px">Últimos Envios e Decisões (sem PII)</div>
    <table id="intentsTbl"><thead><tr><th>Status</th><th>Etapa</th><th>Origem</th><th>Campanha</th><th>Recibo Meta</th></tr></thead><tbody></tbody></table>
  </div>

  <div class="card">
    <div class="label" style="margin-bottom:10px">Conversas Retidas / Atendimento Humano</div>
    <table id="heldTbl"><thead><tr><th>Etapa</th><th>Motivo</th><th>Atualizado</th></tr></thead><tbody></tbody></table>
  </div>
</div>
<script>
async function loadData(){
  const r = await fetch('?json=1');
  const d = await r.json();
  if(!d.ok){ document.getElementById('sub').textContent = 'Erro ao consultar Railway'; return; }
  const s = d.status, m = s.metrics;
  document.getElementById('modeBadge').textContent = `${s.mode} • ${s.aiProvider}`;
  document.getElementById('sub').textContent = `Atualizado: ${new Date(s.updatedAt).toLocaleString('pt-BR')}`;
  document.getElementById('kpis').innerHTML = [
    ['Conversas', m.conversationsTotal],
    ['Enviados 24h (SENT)', m.sentIntentsLast24h],
    ['Retidos / Humano', m.heldCount],
    ['Incertos (UNCERTAIN)', m.uncertainIntents],
    ['Gasto IA (mês)', `R$ ${Number(m.aiSpentBrlCurrentMonth||0).toFixed(4)} / R$ ${s.aiMonthlyBudgetBrl}`],
  ].map(([l,v])=>`<div class="card"><div class="label">${l}</div><div class="val">${v}</div></div>`).join('');

  document.querySelector('#queuesTbl tbody').innerHTML = Object.entries(s.queues||{})
    .map(([k,q])=>`<tr><td>${k}</td><td>${q.waiting}</td><td>${q.active}</td><td>${q.failed}</td></tr>`).join('');

  document.querySelector('#offersTbl tbody').innerHTML = (d.offers?.offers||[])
    .map(o=>`<tr><td>${o.offerCode}</td><td>R$ ${Number(o.priceBrl).toFixed(2)}</td><td>${o.couponCode}</td><td>${o.lastYampiOk?'✅ OK':'🛑 Divergente'}</td></tr>`).join('');

  document.querySelector('#intentsTbl tbody').innerHTML = (d.recent?.items||[])
    .map(i=>`<tr><td><span class="pill ${i.status}">${i.status}</span></td><td>${i.stepName}</td><td>${i.decisionSource}</td><td>${i.campaignCode}</td><td>${i.metaMessageId?'✅':'—'}</td></tr>`).join('');

  document.querySelector('#heldTbl tbody').innerHTML = (d.held?.items||[]).slice(0,20)
    .map(h=>`<tr><td>${h.stage}</td><td>${h.holdReason||'—'}</td><td>${new Date(h.updatedAt).toLocaleString('pt-BR')}</td></tr>`).join('');
}
async function sendTestAlert(){
  const r = await fetch('?json=1&action=test_alert',{method:'POST'});
  const d = await r.json();
  alert(d.ok ? 'Alerta enviado para o WhatsApp pessoal!' : ('Falha: ' + (d.detail || d.error)));
}
loadData();
setInterval(loadData, 20000);
</script>
</body>
</html>
