const { json } = require('./_lib');
// WHATSAPP_NUMBER (solo cifre con prefisso, es. 393331234567): se impostato compare il pulsante WhatsApp nel sito.
module.exports = (req, res) => json(res, 200, { googleClientId: process.env.GOOGLE_CLIENT_ID || '', whatsapp: (process.env.WHATSAPP_NUMBER || '').replace(/\D/g, '') });
