export interface Faqitem {
  id?: string | number;
  chunk: string;
  vector: number[];
}

export interface ScoredFaqItem extends Faqitem {
  score: number;
}

export interface CachedQueryItem {
  query: string;
  normalizedQuery: string;
  embedding: number[];
  answer: string;
  knowledgeScore: number;
  cachedAt: number;
}

export interface QueryCacheHit {
  answer: string;
  similarity: number;
  matchedQuery: string;
  exactMatch: boolean;
}


export interface KnowledgeItem {
  id?: string | number;
  category?: 'club' | 'competition';
  chunk: string;
  metadata?: {
    question?: string;
    source?: string;
  };
  vector: number[];
}