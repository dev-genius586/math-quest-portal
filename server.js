const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, 'data');
const REVIEWS_FILE = path.join(DATA_DIR, 'reviews.json');
const APK_PATH = path.join(__dirname, 'downloads', 'MathQuest.apk');

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function ensureReviewsFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(REVIEWS_FILE)) {
    fs.writeFileSync(REVIEWS_FILE, '[]', 'utf8');
  }
}

function readReviews() {
  ensureReviewsFile();
  try {
    const raw = fs.readFileSync(REVIEWS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeReviews(reviews) {
  ensureReviewsFile();
  fs.writeFileSync(REVIEWS_FILE, JSON.stringify(reviews, null, 2), 'utf8');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      cookies[k] = v;
    }
  }
  return cookies;
}

function getOrSetReviewerId(req, res) {
  const cookies = parseCookies(req);
  let id = cookies.mq_reviewer_id;
  if (!id || !/^[a-f0-9]{24}$/.test(id)) {
    id = crypto.randomBytes(12).toString('hex');
    res.setHeader('Set-Cookie', `mq_reviewer_id=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`);
  }
  return id;
}

function computeStats(reviews) {
  const total = reviews.length;
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const r of reviews) {
    const rating = Math.min(5, Math.max(1, Number(r.rating) || 5));
    distribution[rating] += 1;
    sum += rating;
  }
  const average = total > 0 ? Number((sum / total).toFixed(1)) : 0;
  return { total, average, distribution };
}

function sanitizeReviewForClient(r, reviewerId) {
  const helpfulBy = Array.isArray(r.helpfulBy) ? r.helpfulBy : [];
  return {
    id: r.id,
    name: r.name,
    rating: r.rating,
    title: r.title,
    comment: r.comment,
    createdAt: r.createdAt,
    helpfulCount: helpfulBy.length,
    markedHelpful: helpfulBy.includes(reviewerId),
    isOwn: r.reviewerId === reviewerId
  };
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', app: 'MATH QUEST' });
});

app.get('/download/math-quest.apk', (_req, res) => {
  if (!fs.existsSync(APK_PATH)) {
    return res.status(404).json({ error: 'APK file not found on server.' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(APK_PATH, 'MathQuest.apk');
});

app.get('/api/reviews', (req, res) => {
  const reviewerId = getOrSetReviewerId(req, res);
  const reviews = readReviews();
  const sorted = [...reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const hasReviewed = sorted.some(r => r.reviewerId === reviewerId);

  res.json({
    hasReviewed,
    stats: computeStats(sorted),
    reviews: sorted.map(r => sanitizeReviewForClient(r, reviewerId))
  });
});

app.post('/api/reviews', (req, res) => {
  const reviewerId = getOrSetReviewerId(req, res);
  const reviews = readReviews();

  if (reviews.some(r => r.reviewerId === reviewerId)) {
    return res.status(409).json({ error: 'You have already submitted a review for MATH QUEST.' });
  }

  const { name, rating, title, comment } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 50);
  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanComment = String(comment || '').trim().slice(0, 600);
  const numRating = Number(rating);

  if (!cleanName || !cleanComment || !Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'Please provide your name, a rating (1-5), and a review.' });
  }

  const newReview = {
    id: `rev-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    reviewerId,
    name: cleanName,
    rating: numRating,
    title: cleanTitle || `${numRating}-Star Review`,
    comment: cleanComment,
    helpfulBy: [],
    createdAt: new Date().toISOString()
  };

  reviews.unshift(newReview);
  writeReviews(reviews);

  res.status(201).json({
    review: sanitizeReviewForClient(newReview, reviewerId),
    stats: computeStats(reviews)
  });
});

app.post('/api/reviews/:id/helpful', (req, res) => {
  const reviewerId = getOrSetReviewerId(req, res);
  const reviews = readReviews();
  const target = reviews.find(r => r.id === req.params.id);

  if (!target) {
    return res.status(404).json({ error: 'Review not found.' });
  }

  if (!Array.isArray(target.helpfulBy)) {
    target.helpfulBy = [];
  }

  const idx = target.helpfulBy.indexOf(reviewerId);
  if (idx === -1) {
    target.helpfulBy.push(reviewerId);
  } else {
    target.helpfulBy.splice(idx, 1);
  }

  writeReviews(reviews);
  res.json({
    id: target.id,
    helpfulCount: target.helpfulBy.length,
    markedHelpful: idx === -1
  });
});

app.listen(PORT, () => {
  ensureReviewsFile();
  console.log(`MATH QUEST portal running on port ${PORT}`);
});
