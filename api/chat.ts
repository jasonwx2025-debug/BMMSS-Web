import { processRAGQuery } from '../src/services/ragservices.js';

interface ChatRequestBody {
  message: string;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body as ChatRequestBody;
    const { message } = body;

    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const reply = await processRAGQuery(message);

    return res.status(200).json({ reply });
  } catch (error: any) {
    console.error("Gemini API Error:", error);
    return res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
}