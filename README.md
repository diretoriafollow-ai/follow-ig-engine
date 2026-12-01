# Follow IG Engine — Motor 24/7 em Nuvem (Follow Nutrition)

Serviço dedicado em **Node.js 24 + TypeScript + PostgreSQL + Redis/BullMQ** criado para substituir o Google Apps Script como motor oficial de automação do Instagram (Direct e Comentários) da Follow Nutrition.

## O que este motor resolve na prática
- **Zero gargalo de planilha e cota Google:** fila transacional no PostgreSQL + Redis/BullMQ rodando 24/7 no Railway.
- **4 filas de prioridade (`P1` > `P2` > `P3` > `P4`):** quem responde “SIM”, pede link ou traz objeção (`P1`) fura a fila de comentários virais (`P3`) e é respondido em segundos.
- **Fim do erro do Natal e do cursor repetido:** histórico local completo (`messages_ledger` + `is_echo` + `read`) e recibos separados por etapa (`send_intents`). A resposta pública no comentário **só sai depois** que a Meta confirma o Direct privado.
- **Barreira comercial antes do envio:** preço, cupom, brinde e link vêm da tabela `offers_config` validada contra a Yampi. A IA **nunca** inventa preço ou link.
- **IA plugável (Gemini 2.5 Flash + fallback Anthropic):** responde dúvidas e quebra objeções usando a base oficial do Ritual 28 Dias e do HydroGlow, encaminhando saúde/gestante/reclamação/B2B/1 caixa para atendimento humano.

---

## Checklist rápido de ativação no Railway (5 minutos)

### 1. Subir este código para o repositório GitHub conectado ao Railway
No terminal do Mac, dentro da pasta `follow-ig-engine`:
```bash
git init
git add .
git commit -m "feat: initial follow-ig-engine v1"
git branch -M main
git remote add origin <URL_DO_SEU_REPOSITORIO_PRIVADO_GITHUB>
git push -u origin main
```
O Railway vai detectar o `Dockerfile` e `railway.json`, rodar o build automaticamente e aplicar o schema `sql/001_init.sql` no PostgreSQL no primeiro boot.

### 2. Conferir as variáveis no serviço `follow-ig-engine` no Railway
- `DATABASE_URL` → conectada ao serviço PostgreSQL do Railway
- `REDIS_URL` → conectada ao serviço Redis do Railway
- `GEMINI_API_KEY` → sua chave do Google AI Studio (já configurada)
- `ENGINE_MODE` → comece com `DRY_RUN` (decide tudo e grava no banco, **sem** enviar para clientes)
- `DASHBOARD_API_KEY` → crie uma senha forte para o painel `dash` consultar `/api/dashboard/status`
- Credenciais oficiais da Meta (mesmas usadas hoje pela Follow):
  - `META_APP_SECRET`
  - `META_VERIFY_TOKEN`
  - `IG_ACCESS_TOKEN`
  - `IG_USER_ID`
- Credenciais somente leitura da Yampi (para sincronizar compradores pagos e validar `CREATOR28`):
  - `YAMPI_ALIAS`, `YAMPI_TOKEN`, `YAMPI_SECRET_KEY`

### 3. Validar saúde no ar
Abra `https://<SEU-DOMINIO>.up.railway.app/health` e confirme `"ok": true`.

### 4. Progressão segura (sem desligar o funil atual antes da hora)
1. **`DRY_RUN` (algumas horas):** espelhar webhook da Meta → auditar decisões em `/api/dashboard/status` e tabela `send_intents`.
2. **`CANARY` (1 gatilho ou 1 post):** configurar `ENGINE_MODE=CANARY` e `CANARY_ALLOWLIST=NATAL` (ou o `media_id` de um Reel novo), pausando apenas esse gatilho no Apps Script.
3. **`LIVE` (100%):** validar recibos ponta a ponta, virar `ENGINE_MODE=LIVE` e desligar o `processInstagramDirectQueue` no Apps Script.
