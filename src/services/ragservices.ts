import { createRequire } from 'node:module';
import { GoogleGenAI } from '@google/genai';
import { cosineSimilarity } from '../utils/vector.js';
import { SemanticQueryCache } from './semanticCacheService.js';

const require = createRequire(import.meta.url);
const faqData = require('../../faq-database.json');
const compData = require('../../competitions-database.json');

const knowledgeBase: any[] = [...faqData, ...compData];

const SIMILARITY_THRESHOLD = 0.62;
const CACHE_SIMILARITY_THRESHOLD = 0.82;
const TOP_K = 3;

const similarQueryCache = new SemanticQueryCache({
    maxEntries: 200,
    ttlMs: 20 * 60 * 1000,
    similarityThreshold: CACHE_SIMILARITY_THRESHOLD,
    minKnowledgeScoreToCache: SIMILARITY_THRESHOLD,
});

export async function processRAGQuery(message: string): Promise<string> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not defined in environment variables.");
    }
    const ai = new GoogleGenAI({ apiKey });

    const embedResult = await ai.models.embedContent({
        model: 'gemini-embedding-001',
        contents: message,
    });
    const userVector = embedResult.embeddings?.[0]?.values;

    if (!userVector) {
        throw new Error("Failed to generate embedding vector.");
    }

    const cacheHit = similarQueryCache.get(message, userVector);
    if (cacheHit) {
        console.log(
            `相似缓存命中 | 提问: "${message}" | 匹配问题: "${cacheHit.matchedQuery}" | 相似度: ${cacheHit.similarity.toFixed(4)} | 精确匹配: ${cacheHit.exactMatch}`
        );
        return cacheHit.answer;
    }

    const scoredChunks = knowledgeBase.map((item: any) => {
        const score = cosineSimilarity(userVector, item.vector);
        return { ...item, score };
    });

    scoredChunks.sort((a: any, b: any) => b.score - a.score);
    const relevantChunks = scoredChunks.slice(0, TOP_K);
    const topScore = relevantChunks[0]?.score || 0;

    console.log(`KB数量: ${knowledgeBase.length} | 用户提问: "${message}" | 最高匹配得分: ${topScore}`);

    let systemInstruction = "";
    const isKnowledgeHit = topScore >= SIMILARITY_THRESHOLD;

    if (isKnowledgeHit) {
        const contextText = relevantChunks.map((c: any) => c.chunk).join("\n\n");
        systemInstruction = `You are the official AI assistant of BMMSS. Strictly follow the retrieved knowledge base excerpts below to answer the user's question. If the excerpts cover multiple topics (such as both club membership and competition rules), synthesize all relevant points clearly:\n\n${contextText}`;
    } else {
        systemInstruction = `You are now the official AI assistant of BMMSS. The user's question is not directly recorded in the official club knowledge base. Please provide a friendly and professional response using general knowledge, and suggest that they confirm further by reaching out via GroupMe or attending official club meetings.`;
    }

    const chatResponse = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: message,
        config: {
            systemInstruction: systemInstruction,
        }
    });

    if (!chatResponse.text) {
        throw new Error("Failed to generate content from Gemini.");
    }

    const cached = similarQueryCache.setIfEligible({
        query: message,
        embedding: userVector,
        answer: chatResponse.text,
        knowledgeScore: topScore,
    });

    if (cached) {
        console.log(`已写入相似问题缓存 | 提问: "${message}" | 知识库得分: ${topScore.toFixed(4)}`);
    }

    return chatResponse.text;
}