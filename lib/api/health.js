// Serverless Health Check Handler
const knowledge = require('../knowledge.json');
const { applyCors } = require('../security');
const { verifySmtpConnection } = require('../mailer');

module.exports = async function handler(req, res) {
  applyCors(req, res, 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const basePayload = {
    status: 'ok',
    service: 'portfolio-api',
    brand: knowledge.brand.name,
    availability: process.env.AVAILABILITY_STATUS || knowledge.brand.availability || 'Available for Projects',
    timestamp: new Date().toISOString()
  };

  if (req.query?.smtp === '1' || String(req.url || '').includes('smtp=1')) {
    const smtpStatus = await verifySmtpConnection();
    return res.status(200).json({
      ...basePayload,
      smtp: {
        configured: Boolean(smtpStatus.configured),
        verified: Boolean(smtpStatus.verified),
        port: smtpStatus.port || null,
        ...(smtpStatus.verified ? {} : { error: smtpStatus.error || 'SMTP verification failed' })
      }
    });
  }

  return res.status(200).json(basePayload);
};
