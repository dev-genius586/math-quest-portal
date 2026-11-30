const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createStorage } = require('./storage');

const app = express();
const PORT = process.env.PORT || 3000;
const APK_PATH = path.join(__dirname, 'downloads', 'MathQuest.apk');

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

let storage = null;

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

app.get('/api/reviews', async (req, res) => {
  try {
    const reviewerId = getOrSetReviewerId(req, res);
    const reviews = await storage.getReviews();
    const sorted = [...reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const hasReviewed = sorted.some(r => r.reviewerId === reviewerId);

    res.json({
      hasReviewed,
      stats: computeStats(sorted),
      reviews: sorted.map(r => sanitizeReviewForClient(r, reviewerId))
    });
  } catch (err) {
    console.error('Error in GET /api/reviews:', err);
    res.status(500).json({ error: 'Failed to fetch reviews.' });
  }
});

app.post('/api/reviews', async (req, res) => {
  try {
    const reviewerId = getOrSetReviewerId(req, res);
    const reviews = await storage.getReviews();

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

    await storage.addReview(newReview);
    const updatedReviews = await storage.getReviews();

    res.status(201).json({
      review: sanitizeReviewForClient(newReview, reviewerId),
      stats: computeStats(updatedReviews)
    });
  } catch (err) {
    console.error('Error in POST /api/reviews:', err);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

app.post('/api/reviews/:id/helpful', async (req, res) => {
  try {
    const reviewerId = getOrSetReviewerId(req, res);
    const result = await storage.toggleHelpful(req.params.id, reviewerId);

    if (!result) {
      return res.status(404).json({ error: 'Review not found.' });
    }

    res.json(result);
  } catch (err) {
    console.error('Error in POST /api/reviews/:id/helpful:', err);
    res.status(500).json({ error: 'Failed to update helpful count.' });
  }
});

async function startServer() {
  storage = await createStorage();
  app.listen(PORT, () => {
    console.log(`MATH QUEST portal running on port ${PORT}`);
  });
}

startServer();
