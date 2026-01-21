// index-qdrant.ts
import dotenv from 'dotenv';
dotenv.config();

import OpenAI from 'openai';
import { qdrant } from './qdrant-client.js';
import { getPool } from './db.js';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const COLLECTION_NAME = process.env.QDRANT_COLLECTION;

async function getAllGarments() {
  const pool = await getPool();
  const result = await pool.request().query(query);
  return result.recordset;
}

function buildEmbeddingText(p) {
  const parts = [p.Gender ?? '', p.Category ?? '', p.Const ?? '']
    .map((x) => (x ?? '').toString().trim())
    .filter((x) => x.length > 0);

  // 최소한 "빈 문자열"은 아니게
  if (parts.length === 0) {
    return 'no description';
  }

  return parts.join(' / ');
}

async function embedBatch(texts) {
  // 1) 전부 문자열로 강제 변환
  const inputs = texts
    .filter((t) => t !== null && t !== undefined)
    .map((t) => String(t))
    .map((t) => t.trim());

  // 2) 빈 문자열 제거
  const validInputs = inputs.filter((t) => t.length > 0);

  if (validInputs.length === 0) {
    return [];
  }

  const res = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: validInputs,
  });

  return res.data.map((d) => d.embedding);
}

async function ensureCollection() {
  try {
    await qdrant.getCollection(COLLECTION_NAME);
    console.log('✅ Collection exists:', COLLECTION_NAME);
  } catch (e) {
    console.log('⚠️ Collection not found. Creating:', COLLECTION_NAME);
    await qdrant.createCollection(COLLECTION_NAME, {
      vectors: { size: 1536, distance: 'Cosine' },
    });
  }
}

async function main() {
  await ensureCollection();
  const garments = await getAllGarments();
  const batchSize = 100;
  for (let i = 0; i < garments.length; i += batchSize) {
    const batch = garments.slice(i, i + batchSize);
    const texts = batch.map(buildEmbeddingText);
    const nonEmpty = texts.filter((t) => t && t.trim().length > 0);
    if (nonEmpty.length === 0) {
      continue;
    }
    const embeddings = await embedBatch(texts);
    const weighted = embeddings.map((vec, idx) => {
      const g = batch[idx];
      const genderWeight = g.Gender ? 1.4 : 1; // 성별 강조
      const categoryWeight = g.Category ? 1.2 : 1; // 중량 강조
      const constWeight = g.Const ? 1.1 : 1; // 구성 강조
      // 3개 weight를 조합해서 하나의 최종 weight 생성
      const finalWeight = genderWeight * categoryWeight * constWeight;
      return vec.map((v) => v * finalWeight);
    });
    const points = batch.map((g, idx) => ({
      id: g.Seq,
      vector: weighted[idx],
      payload: {
        Seq: g.Seq,
        Gender: g.Gender,
        Category: g.Category,
        Const: g.Const,
      },
    }));
    await qdrant.upsert(COLLECTION_NAME, {
      wait: true,
      points,
    });
    console.log(`✅ upsert 완료: ${points.length}개`);
  }
  console.log('\n🌟 Cloud Qdrant 업서트 전체 완료!');
}

main().catch((err) => {
  console.error('❌ 에러:', err);
  process.exit(1);
});
