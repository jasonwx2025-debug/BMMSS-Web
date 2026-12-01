import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { cosineSimilarity } from '../utils/vector.js';
import { SemanticQueryCache } from './semanticCacheService.js';

let cachedKnowledgeBase: any[] | null = null;

const KNOWLEDGE_FILES = ['faq-database.json', 'competitions-database.json'];
const SIMILARITY_THRESHOLD = 0.70;
const CACHE_SIMILARITY_THRESHOLD = 0.86;
const TOP_K = 3;

const similarQueryCache = new SemanticQueryCache({
    maxEntries: 200,
    ttlMs: 20 * 60 * 1000,
    similarityThreshold: CACHE_SIMILARITY_THRESHOLD,
    minKnowledgeScoreToCache: SIMILARITY_THRESHOLD,
});

function getKnowledgeBase() {
    if (!cachedKnowledgeBase) {
        cachedKnowledgeBase = KNOWLEDGE_FILES.flatMap((fileName) => {
            const filePath = path.join(process.cwd(), fileName);
            if (!fs.existsSync(filePath)) {
                return [];
            }
            const fileContent = fs.readFileSync(filePath, 'utf8');
            return JSON.parse(fileContent);
        });
    }
    return cachedKnowledgeBase;
}

export async function processRAGQuery(message: string): Promise<string> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not defined in environment variables.");
    }
    const ai = new GoogleGenAI({ apiKey });
    const knowledgeBase = getKnowledgeBase();

    const embedResult = await ai.models.embedContent({
        model: 'gemini-embedding-001',
        contents: message,
    });
    const userVector = embedResult.embeddings?.[0]?.values;

    if (!userVector) {
        throw new Error("Failed to generate embedding vector.");
    }

    // 1. 先检查是否存在高相似度的历史问题缓存
    const cacheHit = similarQueryCache.get(message, userVector);
    if (cacheHit) {
        console.log(
            `相似缓存命中 | 提问: "${message}" | 匹配问题: "${cacheHit.matchedQuery}" | 相似度: ${cacheHit.similarity.toFixed(4)} | 精确匹配: ${cacheHit.exactMatch}`
        );
        return cacheHit.answer;
    }

    // 2. 未命中相似缓存，走跨库向量检索
    const scoredChunks = knowledgeBase.map((item: any) => {
        const score = cosineSimilarity(userVector, item.vector);
        return { ...item, score };
    });

    scoredChunks.sort((a: any, b: any) => b.score - a.score);
    const relevantChunks = scoredChunks.slice(0, TOP_K);
    const topScore = relevantChunks[0]?.score || 0;

    console.log(`用户提问: "${message}", 最高匹配得分: ${topScore}`);

    let systemInstruction = "";
    const isKnowledgeHit = topScore >= SIMILARITY_THRESHOLD;

    if (isKnowledgeHit) {
        const contextText = relevantChunks.map((c: any) => c.chunk).join("\n\n");
        systemInstruction = `You are the BMMSS assistant right now. Please strictly follow the official BMMSS knowledge base below to answer the question:\n${contextText}`;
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

    // 3. 仅在正常命中知识库时写入相似问题缓存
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