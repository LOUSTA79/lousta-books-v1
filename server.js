require('dotenv').config();
const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize Anthropic
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// In-memory storage (will upgrade to SQLite later)
let profits = {
  total: 0,
  books_generated: 0,
  sales_count: 0,
  last_scaling_threshold: 0
};

// Genre templates
const GENRES = {
  'self-help': { price: 999, title_template: 'Transform Your Life: {topic}' },
  'business': { price: 1299, title_template: 'Master {topic}: A Strategic Guide' },
  'fiction': { price: 799, title_template: '{topic}: A Story of Discovery' },
  'romance': { price: 899, title_template: 'Hearts {topic}: A Love Story' },
  'mystery': { price: 999, title_template: 'The {topic} Mystery' },
  'scifi': { price: 1099, title_template: '{topic}: Beyond Tomorrow' },
  'fantasy': { price: 1199, title_template: 'Chronicles of {topic}' },
  'thriller': { price: 1299, title_template: 'The {topic} Protocol' },
  'horror': { price: 899, title_template: 'Shadows of {topic}' },
  'biography': { price: 1499, title_template: '{topic}: An Inspiring Journey' }
};

// Routes
app.get('/', (req, res) => {
  res.send(`
    <h1>🚀 LOUSTA BOOKS EMPIRE - LIVE! 🚀</h1>
    <p>Total Profit: $${(profits.total / 100).toFixed(2)}</p>
    <p>Books Generated: ${profits.books_generated}</p>
    <p>Sales: ${profits.sales_count}</p>
    <p><a href="/health">Health Check</a></p>
    <p><a href="/stats">Full Stats</a></p>
  `);
});

app.get('/health', (req, res) => {
  res.json({
    status: 'operational',
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'development',
    anthropic_configured: !!process.env.ANTHROPIC_API_KEY,
    stripe_configured: !!process.env.STRIPE_SECRET_KEY
  });
});

app.get('/stats', (req, res) => {
  res.json({
    profits: profits,
    scaling_info: getScalingInfo(),
    genres: Object.keys(GENRES)
  });
});

// AI Book Generation Endpoint
app.post('/generate-book', async (req, res) => {
  try {
    const { genre, topic, chapters = 10 } = req.body;
    
    if (!GENRES[genre]) {
      return res.status(400).json({ error: 'Invalid genre' });
    }

    const book = await generateBook(genre, topic, chapters);
    profits.books_generated++;
    
    res.json({
      success: true,
      book: book,
      stats: profits
    });
  } catch (error) {
    console.error('Book generation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Stripe Webhook
app.post('/webhook/stripe', express.raw({type: 'application/json'}), async (req, res) => {
  try {
    const event = req.body;
    
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const amount = session.amount_total;
      
      profits.total += amount;
      profits.sales_count++;
      
      console.log(`💰 Sale! +$${amount/100} | Total: $${profits.total/100}`);
      
      // Check scaling
      await checkAndScale();
    }
    
    res.json({ received: true });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(400).send(`Webhook Error: ${error.message}`);
  }
});

// Helper Functions
async function generateBook(genre, topic, chapters) {
  const template = GENRES[genre];
  const title = template.title_template.replace('{topic}', topic);
  
  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content: `Write a ${chapters}-chapter ${genre} book titled "${title}". 
      Each chapter should be 500-1000 words. Format as JSON with structure:
      {
        "title": "...",
        "chapters": [
          {"number": 1, "title": "...", "content": "..."},
          ...
        ]
      }`
    }]
  });
  
  const bookData = JSON.parse(message.content[0].text);
  
  return {
    ...bookData,
    genre: genre,
    price: template.price,
    cost: 200, // ~$2 per book
    margin: template.price - 200,
    generated_at: new Date().toISOString()
  };
}

function getScalingInfo() {
  const thresholds = [
    { at: 10000, books: 1 },   // $100
    { at: 50000, books: 3 },   // $500
    { at: 100000, books: 5 },  // $1K
    { at: 500000, books: 10 }, // $5K
    { at: 1000000, books: 20 } // $10K
  ];
  
  const current = thresholds.find(t => profits.total >= t.at) || thresholds[0];
  const next = thresholds.find(t => profits.total < t.at);
  
  return {
    current_threshold: current.at / 100,
    current_books_per_day: current.books,
    next_threshold: next ? next.at / 100 : 'MAX',
    next_books_per_day: next ? next.books : 20,
    progress_to_next: next ? ((profits.total / next.at) * 100).toFixed(1) + '%' : '100%'
  };
}

async function checkAndScale() {
  const thresholds = [10000, 50000, 100000, 500000, 1000000];
  const newThreshold = thresholds.find(t => 
    profits.total >= t && profits.last_scaling_threshold < t
  );
  
  if (newThreshold) {
    profits.last_scaling_threshold = newThreshold;
    console.log(`🚀 SCALED UP! New threshold: $${newThreshold/100}`);
    
    // Auto-generate books at new rate
    const info = getScalingInfo();
    console.log(`📚 Now generating ${info.current_books_per_day} books/day`);
  }
}

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ LOUSTA BOOKS EMPIRE running on port ${PORT}`);
  console.log(`📊 Current profits: $${(profits.total / 100).toFixed(2)}`);
  console.log(`📚 Books generated: ${profits.books_generated}`);
});
