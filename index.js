require('dotenv').config();
const express = require('express');
const axios = require('axios');
const qs = require('qs');

const app = express();
app.use(express.json());

// Variáveis do .env
const {
  CLIENT_ID,
  CLIENT_SECRET,
  PIX_KEY,
  AUTH_URL,
  WEBHOOK_BASE_URL,
  PORT,
  BASE_URL,
  PIX_BASE_URL
} = process.env;

let accessToken = '';
let tokenExpiraEm = null;

// Função de autenticação

async function getAuthToken() {
    try {
        const data = qs.stringify({
            grant_type: 'client_credentials',
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET
        });

        console.log("Solicitando token para:", AUTH_URL);
        
        const response = await axios.post(AUTH_URL, data, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });
        console.log('Token recebido:', response.data.access_token)
        return response.data.access_token;
    } catch (error) {
        console.error('Erro ao obter token de autenticação:', error.response?.data || error.message);
        throw new Error('Falha na autenticação com o Itaú. Verifique CLIENT_ID e CLIENT_SECRET.');
    }
}

// Garante que o token esteja válido antes de usar
async function ensureValidToken() {
  if (!accessToken || Date.now() >= tokenExpiraEm) {
    await getAuthToken();
  }
}

// Registrar Webhook Pix
async function registerWebhook() {
  try {
    // Garante token atualizado
    if (!accessToken) accessToken = await getAuthToken();

    console.log('Token para webhook:', accessToken);

    const url = `${process.env.PIX_BASE_URL}/webhook/${PIX_KEY}`;
    const body = { webhookUrl: `${WEBHOOK_BASE_URL}/api/webhook` };
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'x-sandbox-token': accessToken,
      'Content-Type': 'application/json'
    };

    const response = await axios.put(url, body, { headers });

    console.log('Webhook registrado:', response.status, response.data);
  } catch (error) {
    console.error('Erro ao registrar webhook:', error.response?.data || error.message);
  }
}

// Endpoint para gerar cobrança Pix
app.post('/pix/cob', async (req, res) => {
    const { valor, cpf, nome, txid } = req.body;

    function gerarTxid() {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
      let txid = '';
      for (let i = 0; i < 30; i++) {
        txid += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return txid;
    }

    try {
        const token = await getAuthToken();

        const cobTxid = txid || gerarTxid();

        const payload = {
            calendario: {
                expiracao: 3600
            },
            devedor: {
                cpf: cpf,
                nome: nome
            },
            valor: {
                original: valor
            },
            chave: PIX_KEY,
            solicitacaoPagador: "Pagamento de teste"
        };

        const response = await axios.put(
            `${PIX_BASE_URL}/cob/${cobTxid}`,
            payload,
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    'x-sandbox-token': accessToken
                }
            }
        );

        res.status(201).json(response.data);
    } catch (error) {
        console.error("Erro ao gerar cobrança:", error.response?.data || error.message);
        res.status(400).json({
            erro: error.response?.data || { message: "Erro desconhecido" }
        });
    }
});


app.post('/gerar-qrcode', async (req, res) => {
    try {
        const { valor, chavePix, infoAdicional } = req.body;
        if (!valor || !chavePix) {
            return res.status(400).json({ error: 'Os campos "valor" e "chavePix" são obrigatórios.' });
        }

        const token = await getAuthToken();
        const response = await axios.post(`${BASE_URL}/cob`, {
            calendario: { expiracao: 3600 },
            valor: { original: valor },
            chave: chavePix,
            solicitacaoPagador: infoAdicional || ''
        }, {
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                'x-sandbox-token': accessToken
            }
        });

        res.json(response.data);
    } catch (error) {
        console.error('Erro ao gerar QR Code:', error.response?.data || error.message);
        res.status(error.response?.status || 500).json({ 
            error: 'Falha ao gerar QR Code', 
            details: error.response?.data || error.message 
        });
    }
});


// Webhook Pix - recepção de notificação
app.post('/webhook/pix', (req, res) => {
  const payload = req.body;
  console.log('📩 Webhook Pix recebido:', JSON.stringify(payload, null, 2));
  // Aqui você pode armazenar ou processar o Pix recebido
  res.status(200).send('Webhook recebido com sucesso');
});

// Inicialização do servidor
app.listen(PORT || 3000, async () => {
  console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
  await getAuthToken(); // Primeiro token
  await registerWebhook(); // Registra webhook ao iniciar
});
