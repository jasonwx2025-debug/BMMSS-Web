// src/services/semanticCacheService.ts
import { CachedQueryItem, QueryCacheHit } from '../types/index.js';
import { cosineSimilarity } from '../utils/vector.js';

export interface SemanticCacheConfig {
  maxEntries?: number;
  ttlMs?: number;
  similarityThreshold?: number;
  minKnowledgeScoreToCache?: number;
}

export class SemanticQueryCache {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly similarityThreshold: number;
  private readonly minKnowledgeScoreToCache: number;
  private items: CachedQueryItem[] = [];

  constructor(config: SemanticCacheConfig = {}) {
    this.maxEntries = config.maxEntries ?? 200;
    this.ttlMs = config.ttlMs ?? 20 * 60 * 1000;
    this.similarityThreshold = config.similarityThreshold ?? 0.85;
    this.minKnowledgeScoreToCache = config.minKnowledgeScoreToCache ?? 0.5;
  }

  public static normalize(query: string): string {
    return query.trim().replace(/\s+/g, ' ').toLowerCase();
  }

  public evictExpired(now: number = Date.now()): void {
    this.items = this.items.filter((item) => now - item.cachedAt <= this.ttlMs);
  }

  public get(
    query: string,
    queryEmbedding: number[],
    now: number = Date.now()
  ): QueryCacheHit | null {
    this.evictExpired(now);
    const normalized = SemanticQueryCache.normalize(query);

    for (let i = 0; i < this.items.length; i++) {
      const current = this.items[i];
      if (current.normalizedQuery === normalized) {
        this.promoteToFront(i);
        return {
          answer: current.answer,
          similarity: 1,
          matchedQuery: current.query,
          exactMatch: true,
        };
      }
    }

    let bestIndex = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < this.items.length; i++) {
      const score = cosineSimilarity(queryEmbedding, this.items[i].embedding);
      if (score >= this.similarityThreshold && score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    if (bestIndex !== -1) {
      const matched = this.items[bestIndex];
      this.promoteToFront(bestIndex);
      return {
        answer: matched.answer,
        similarity: bestScore,
        matchedQuery: matched.query,
        exactMatch: false,
      };
    }

    return null;
  }

  public setIfEligible(params: {
    query: string;
    embedding: number[];
    answer: string;
    knowledgeScore: number;
    now?: number;
  }): boolean {
    if (params.knowledgeScore < this.minKnowledgeScoreToCache) {
      return false;
    }

    const now = params.now ?? Date.now();
    this.evictExpired(now);

    const normalized = SemanticQueryCache.normalize(params.query);
    this.items = this.items.filter((item) => item.normalizedQuery !== normalized);

    this.items.unshift({
      query: params.query,
      normalizedQuery: normalized,
      embedding: params.embedding,
      answer: params.answer,
      knowledgeScore: params.knowledgeScore,
      cachedAt: now,
    });

    if (this.items.length > this.maxEntries) {
      this.items.length = this.maxEntries;
    }

    return true;
  }

  public size(): number {
    return this.items.length;
  }

  private promoteToFront(index: number): void {
    if (index <= 0 || index >= this.items.length) return;
    const [target] = this.items.splice(index, 1);
    this.items.unshift(target);
  }
}