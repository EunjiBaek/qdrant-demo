// qdrant-client.ts (Node 스크립트에서 사용)
import { QdrantClient } from '@qdrant/js-client-rest';
import dotenv from 'dotenv';
dotenv.config();

if (!process.env.QDRANT_URL) {
  throw new Error('QDRANT_URL is not set');
}

export const qdrant = new QdrantClient({
  url: process.env.QDRANT_URL,
  apiKey: process.env.QDRANT_API_KEY, // Cloud에서는 필수
});
