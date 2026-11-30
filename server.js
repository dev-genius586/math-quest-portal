const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, 'data');
const REVIEWS_FILE = path.join(DATA_DIR, 'reviews.json');
const APK_PATH = path.join(__dirname, 'downloads', 'MathQuest.apk');

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DEFAULT_REVIEWS = [
  {
    id: 'seed-1',
    name: 'Aarav S.',
    rating: 5,
    title: 'Makes calculus feel like an RPG',
    comment: 'The 8 Adventure Worlds and TUTOR AI explanations helped me finally understand derivatives. Super smooth UI!',
    createdAt: '2026-11-28T10:15:00.000Z'
  },
  {
    id: 'seed-2',
    name: 'Maya K.',
    rating: 5,
    title: 'Graph Explorer is a lifesaver',
    comment: 'Love having the scientific calculator and graph explorer built right in. Best math app I have used on Android.',
    createdAt: '2026-11-29T14:40:00.000Z'
  },
  {
    id: 'seed-3',
    name: 'Liam R.',
    rating: 4,
    title: 'Great adaptive analytics',
    comment: 'Tracks my weak spots accurately and gives targeted quests. Looking forward to more worlds!',
    createdAt: '2026-11-30T08:20:00.000Z'
  }
];

function ensureReviewsFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(REVIEWS_FILE)) {
    fs.writeFileSync(REVIEWS_FILE, JSON.stringify(DEFAULT_REVIEWS, null, 2), 'utf8');
  }
}

function readReviews() {
  ensureReviewsFile();
  try {
    const raw = fs.readFileSync(REVIEWS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_REVIEWS;
  } catch {
    return DEFAULT_REVIEWS;
  }
}

function writeReviews(reviews) {
  ensureReviewsFile();
  fs.writeFileSync(REVIEWS_FILE, JSON.stringify(reviews, null, 2), 'utf8');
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

app.get('/api/reviews', (_req, res) => {
  const reviews = readReviews();
  const sorted = [...reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({
    stats: computeStats(sorted),
    reviews: sorted
  });
});

app.post('/api/reviews', (req, res) => {
  const { name, rating, title, comment } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 50);
  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanComment = String(comment || '').trim().slice(0, 600);
  const numRating = Number(rating);

  if (!cleanName || !cleanComment || !Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'Please provide your name, a rating (1-5), and a review.' });
  }

  const reviews = readReviews();
  const newReview = {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    rating: numRating,
    title: cleanTitle || `${numRating}-Star Review`,
    comment: cleanComment,
    createdAt: new Date().toISOString()
  };

  reviews.unshift(newReview);
  writeReviews(reviews);

  res.status(201).json({
    review: newReview,
    stats: computeStats(reviews)
  });
});

app.listen(PORT, () => {
  ensureReviewsFile();
  console.log(`MATH QUEST portal running on port ${PORT}`);
});
