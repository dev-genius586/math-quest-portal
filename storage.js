const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const REVIEWS_FILE = path.join(DATA_DIR, 'reviews.json');

class FileStorage {
  async init() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(REVIEWS_FILE)) {
      fs.writeFileSync(REVIEWS_FILE, '[]', 'utf8');
    }
    console.log('[Storage] Using local JSON file storage (data/reviews.json)');
  }

  async getReviews() {
    try {
      if (!fs.existsSync(REVIEWS_FILE)) return [];
      const raw = fs.readFileSync(REVIEWS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[Storage] Error reading file:', e.message);
      return [];
    }
  }

  async addReview(review) {
    const list = await this.getReviews();
    list.unshift(review);
    fs.writeFileSync(REVIEWS_FILE, JSON.stringify(list, null, 2), 'utf8');
    return review;
  }

  async toggleHelpful(reviewId, reviewerId) {
    const list = await this.getReviews();
    const target = list.find(r => r.id === reviewId);
    if (!target) return null;
    if (!Array.isArray(target.helpfulBy)) target.helpfulBy = [];
    const idx = target.helpfulBy.indexOf(reviewerId);
    let markedHelpful = false;
    if (idx === -1) {
      target.helpfulBy.push(reviewerId);
      markedHelpful = true;
    } else {
      target.helpfulBy.splice(idx, 1);
    }
    fs.writeFileSync(REVIEWS_FILE, JSON.stringify(list, null, 2), 'utf8');
    return { id: target.id, helpfulCount: target.helpfulBy.length, markedHelpful };
  }
}

class PostgresStorage {
  constructor(connectionString) {
    const { Pool } = require('pg');
    this.pool = new Pool({
      connectionString,
      ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false }
    });
  }

  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS reviews (
        id VARCHAR(64) PRIMARY KEY,
        reviewer_id VARCHAR(64) NOT NULL,
        name VARCHAR(100) NOT NULL,
        rating INT NOT NULL,
        title VARCHAR(120),
        comment TEXT NOT NULL,
        helpful_by JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    console.log('[Storage] Connected to PostgreSQL. Reviews table ready.');
  }

  async getReviews() {
    const res = await this.pool.query(`SELECT * FROM reviews ORDER BY created_at DESC;`);
    return res.rows.map(r => ({
      id: r.id,
      reviewerId: r.reviewer_id,
      name: r.name,
      rating: Number(r.rating),
      title: r.title,
      comment: r.comment,
      helpfulBy: Array.isArray(r.helpful_by) ? r.helpful_by : [],
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString()
    }));
  }

  async addReview(review) {
    await this.pool.query(
      `INSERT INTO reviews (id, reviewer_id, name, rating, title, comment, helpful_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
      [
        review.id,
        review.reviewerId,
        review.name,
        review.rating,
        review.title,
        review.comment,
        JSON.stringify(review.helpfulBy || []),
        review.createdAt || new Date().toISOString()
      ]
    );
    return review;
  }

  async toggleHelpful(reviewId, reviewerId) {
    const res = await this.pool.query(`SELECT id, helpful_by FROM reviews WHERE id = $1;`, [reviewId]);
    if (res.rows.length === 0) return null;
    let helpfulBy = Array.isArray(res.rows[0].helpful_by) ? res.rows[0].helpful_by : [];
    const idx = helpfulBy.indexOf(reviewerId);
    let markedHelpful = false;
    if (idx === -1) {
      helpfulBy.push(reviewerId);
      markedHelpful = true;
    } else {
      helpfulBy.splice(idx, 1);
    }
    await this.pool.query(`UPDATE reviews SET helpful_by = $1 WHERE id = $2;`, [JSON.stringify(helpfulBy), reviewId]);
    return { id: reviewId, helpfulCount: helpfulBy.length, markedHelpful };
  }
}

class MongoStorage {
  constructor(uri) {
    const { MongoClient } = require('mongodb');
    this.client = new MongoClient(uri);
  }

  async init() {
    await this.client.connect();
    this.db = this.client.db();
    this.collection = this.db.collection('reviews');
    console.log('[Storage] Connected to MongoDB Atlas. Reviews collection ready.');
  }

  async getReviews() {
    const docs = await this.collection.find({}).sort({ createdAt: -1 }).toArray();
    return docs.map(d => ({
      id: d.id,
      reviewerId: d.reviewerId,
      name: d.name,
      rating: Number(d.rating),
      title: d.title,
      comment: d.comment,
      helpfulBy: Array.isArray(d.helpfulBy) ? d.helpfulBy : [],
      createdAt: d.createdAt
    }));
  }

  async addReview(review) {
    await this.collection.insertOne(review);
    return review;
  }

  async toggleHelpful(reviewId, reviewerId) {
    const doc = await this.collection.findOne({ id: reviewId });
    if (!doc) return null;
    let helpfulBy = Array.isArray(doc.helpfulBy) ? doc.helpfulBy : [];
    const idx = helpfulBy.indexOf(reviewerId);
    let markedHelpful = false;
    if (idx === -1) {
      helpfulBy.push(reviewerId);
      markedHelpful = true;
    } else {
      helpfulBy.splice(idx, 1);
    }
    await this.collection.updateOne({ id: reviewId }, { $set: { helpfulBy } });
    return { id: reviewId, helpfulCount: helpfulBy.length, markedHelpful };
  }
}

async function createStorage() {
  if (process.env.DATABASE_URL) {
    try {
      const storage = new PostgresStorage(process.env.DATABASE_URL);
      await storage.init();
      return storage;
    } catch (err) {
      console.error('[Storage] PostgreSQL connection failed, falling back to local file:', err.message);
    }
  }

  if (process.env.MONGODB_URI) {
    try {
      const storage = new MongoStorage(process.env.MONGODB_URI);
      await storage.init();
      return storage;
    } catch (err) {
      console.error('[Storage] MongoDB connection failed, falling back to local file:', err.message);
    }
  }

  const fileStorage = new FileStorage();
  await fileStorage.init();
  return fileStorage;
}

module.exports = { createStorage };
