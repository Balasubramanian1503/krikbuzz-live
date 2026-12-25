
import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import cors from 'cors';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import { Server } from 'socket.io';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { PredictionBucket } from '@prisma/client';

import { db } from './db.js';
import { requireAuth, requireAdmin, signToken } from './auth.js';
import type { AuthedRequest } from './types.js';
import { makeCommentary, moderate } from './ai.js';

const app = express();
const server = http.createServer(app);

app.disable('x-powered-by');
app.use(helmet());

app.use(cors({
  origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(','),
  credentials: true
}));

app.use(express.json({ limit: '20kb' }));

// General API rate limiting
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: true,
  legacyHeaders: false
}));

// Dedicated login protection: 10 attempts per 15 minutes per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many login attempts. Please try again after 15 minutes.'
  }
});

const io = new Server(server, {
  path: '/ws',
  cors: {
    origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(','),
    methods: ['GET', 'POST']
  },
  transports: ['websocket', 'polling']
});

const safeUser = (u: any) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role
});

// Safely normalize Express route parameters.
function getMatchId(id: string | string[] | undefined): string {
  return Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
}

const bucketFor = (n: number) =>
  n <= 5
    ? PredictionBucket.ZERO_TO_FIVE
    : n <= 10
      ? PredictionBucket.SIX_TO_TEN
      : PredictionBucket.ELEVEN_PLUS;

const bucketValue = (b: PredictionBucket) =>
  b === PredictionBucket.ZERO_TO_FIVE
    ? 0
    : b === PredictionBucket.SIX_TO_TEN
      ? 1
      : 2;

// HEALTH CHECK
app.get('/api/health', (_q, r) => {
  r.json({ status: 'ok' });
});

// SIGNUP
app.post('/api/auth/signup', async (q, r) => {
  const s = z.object({
    email: z.string().email().max(254),
    password: z.string().min(10).max(72),
    name: z.string().trim().min(2).max(60)
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Invalid signup details'
    });
  }

  try {
    const { password, ...userData } = s.data;
    const passwordHash = await bcrypt.hash(password, 12);

    const u = await db.user.create({
      data: {
        ...userData,
        email: userData.email.toLowerCase(),
        passwordHash
      }
    });

    const user = safeUser(u);

    return r.status(201).json({
      token: signToken(user),
      user
    });

  } catch (e) {
    console.error('SIGNUP ERROR:', e);

    if ((e as any).code === 'P2002') {
      return r.status(409).json({
        error: 'Email already registered'
      });
    }

    return r.status(500).json({
      error: 'Could not create account'
    });
  }
});

// LOGIN
app.post('/api/auth/login', loginLimiter, async (q, r) => {
  const s = z.object({
    email: z.string().email(),
    password: z.string().min(1)
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Invalid credentials'
    });
  }

  const u = await db.user.findUnique({
    where: {
      email: s.data.email.toLowerCase()
    }
  });

  if (!u || !(await bcrypt.compare(s.data.password, u.passwordHash))) {
    return r.status(401).json({
      error: 'Email or password is incorrect'
    });
  }

  const user = safeUser(u);

  r.json({
    token: signToken(user),
    user
  });
});

// MATCH LIST
app.get('/api/matches', async (_q, r) => {
  r.json(await db.match.findMany({
    select: {
      id: true,
      title: true,
      teamA: true,
      teamB: true,
      status: true
    }
  }));
});

// BALL HISTORY
app.get('/api/matches/:id/balls', async (q, r) => {
  const matchId = getMatchId(q.params.id);
  const since = Math.max(0, Number(q.query.since) || 0);

  const balls = await db.ball.findMany({
    where: {
      matchId,
      seq: { gt: since }
    },
    orderBy: { seq: 'asc' },
    take: 500
  });

  r.json({ balls });
});

// SCORE
app.get('/api/matches/:id/score', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const balls = await db.ball.findMany({
    where: { matchId },
    orderBy: { seq: 'asc' }
  });

  const runs = balls.reduce((a, b) => a + b.runs + b.extras, 0);
  const wickets = balls.reduce((a, b) => a + b.wickets, 0);
  const legal = balls.filter(b => b.legal).length;

  r.json({
    runs,
    wickets,
    legalBalls: legal,
    overs: `${Math.floor(legal / 6)}.${legal % 6}`,
    runRate: legal ? Number((runs / (legal / 6)).toFixed(2)) : 0,
    balls
  });
});

// PREDICTIONS
app.post('/api/matches/:id/predictions', requireAuth, async (q, r) => {
  const req = q as AuthedRequest;
  const matchId = getMatchId(q.params.id);

  const s = z.object({
    innings: z.number().int().min(1).max(2),
    over: z.number().int().min(0),
    bucket: z.enum(['0-5', '6-10', '11+'])
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Invalid prediction'
    });
  }

  try {
    const current = await db.ball.findFirst({
      where: {
        matchId,
        innings: s.data.innings
      },
      orderBy: { seq: 'desc' }
    });

    const expectedOver = (current?.over ?? -1) + 1;

    if (s.data.over !== expectedOver) {
      return r.status(409).json({
        error: current
          ? 'Predictions are locked for the current over. Select the next over.'
          : 'Invalid prediction over.'
      });
    }

    const p = await db.prediction.create({
      data: {
        userId: req.user!.id,
        matchId,
        innings: s.data.innings,
        over: s.data.over,
        bucket:
          s.data.bucket === '0-5'
            ? PredictionBucket.ZERO_TO_FIVE
            : s.data.bucket === '6-10'
              ? PredictionBucket.SIX_TO_TEN
              : PredictionBucket.ELEVEN_PLUS
      }
    });

    r.status(201).json({ prediction: p });

  } catch (e) {
    if ((e as any).code === 'P2002') {
      return r.status(409).json({
        error: 'You have already predicted this over'
      });
    }

    console.error('PREDICTION ERROR:', e);

    r.status(500).json({
      error: 'Could not save prediction'
    });
  }
});

// LEADERBOARD
app.get('/api/matches/:id/leaderboard', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const rows = await db.prediction.groupBy({
    by: ['userId'],
    where: { matchId },
    _sum: { points: true },
    orderBy: { _sum: { points: 'desc' } },
    take: 20
  });

  const users = await db.user.findMany({
    where: {
      id: { in: rows.map(x => x.userId) }
    },
    select: {
      id: true,
      name: true
    }
  });

  r.json({
    leaderboard: rows.map(x => ({
      user: users.find(u => u.id === x.userId)?.name || 'Fan',
      points: x._sum.points || 0
    })).sort((a, b) => b.points - a.points)
  });
});

// CHAT HISTORY
app.get('/api/matches/:id/chat', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const messages = await db.chatMessage.findMany({
    where: { matchId },
    include: {
      user: { select: { name: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  r.json({ messages: messages.reverse() });
});

// CHAT RATE LIMITING
const chatHits = new Map<string, number[]>();

// SEND CHAT MESSAGE
app.post('/api/matches/:id/chat', requireAuth, async (q, r) => {
  const req = q as AuthedRequest;
  const matchId = getMatchId(q.params.id);

  const s = z.object({
    text: z.string().trim().min(1).max(500)
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Message must be 1–500 characters'
    });
  }

  const now = Date.now();

  const hits = (chatHits.get(req.user!.id) || [])
    .filter(t => now - t < 10_000);

  if (hits.length >= 5) {
    return r.status(429).json({
      error: 'Chat limit: 5 messages per 10 seconds'
    });
  }

  chatHits.set(req.user!.id, [...hits, now]);

  if (!(await moderate(s.data.text))) {
    return r.status(422).json({
      error: 'Message blocked by community moderation'
    });
  }

  const m = await db.chatMessage.create({
    data: {
      matchId,
      userId: req.user!.id,
      text: s.data.text
    },
    include: {
      user: { select: { name: true } }
    }
  });

  io.to(`chat:${matchId}`).emit('chat', m);

  r.status(201).json({ message: m });
});

// AI MATCH ASSISTANT
app.post('/api/matches/:id/ask', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const s = z.object({
    question: z.string().trim().min(3).max(300)
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Enter a valid question'
    });
  }

  const question = s.data.question.toLowerCase();

  // Reject unsupported future-result questions before checking score keywords.
  const unsupportedPatterns = [
    /\b(who will win|which team will win|winner|winning team)\b/i,
    /\b(predict|prediction|predicting|forecast)\b/i,
    /\b(tomorrow|future|upcoming result|next match result)\b/i,
    /\b(exact final score|final score|winning score)\b/i,
    /\bwill\s+\w+\s+win\b/i,
    /\bwho is going to win\b/i
  ];

  if (unsupportedPatterns.some(pattern => pattern.test(question))) {
    return r.json({
      answer: 'I cannot predict future match results, winners or exact final scores. I can only answer questions using recorded match data.'
    });
  }

  const balls = await db.ball.findMany({
    where: { matchId },
    orderBy: { seq: 'asc' }
  });

  if (!balls.length) {
    return r.json({
      answer: 'There is not enough match data yet to answer that.'
    });
  }

  let answer =
    'I can answer questions about the current score, total runs, wickets, overs and top scorer from recorded deliveries. I cannot reliably answer that question from the available data.';

  // TOP SCORER
  if (/top scorer|most runs|highest run/.test(question)) {
    const totals = new Map<string, number>();

    balls.forEach(b => {
      totals.set(
        b.batter,
        (totals.get(b.batter) || 0) + b.runs
      );
    });

    const top = [...totals].sort((a, b) => b[1] - a[1])[0];

    answer = top
      ? `${top[0]} is the top scorer with ${top[1]} runs in the recorded deliveries.`
      : 'No batter runs have been recorded yet.';

  // TOTAL SCORE
  } else if (/score|how many runs|total runs/.test(question)) {
    const n = balls.reduce((a, b) => a + b.runs + b.extras, 0);
    answer = `The recorded team total is ${n} runs.`;

  // WICKETS
  } else if (/wicket/.test(question)) {
    const n = balls.reduce((a, b) => a + b.wickets, 0);
    answer = `${n} wicket(s) have fallen in the recorded deliveries.`;

  // OVERS
  } else if (/over|overs/.test(question)) {
    const n = balls.filter(b => b.legal).length;
    answer = `${Math.floor(n / 6)}.${n % 6} overs have been completed (legal balls only).`;
  }

  r.json({ answer });
});

// ADMIN SIMULATE
app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, async (q, r) => {
  const matchId = getMatchId(q.params.id);
  const b = await addBall(matchId);
  r.json({ ball: b });
});

// WEBSOCKET RECONNECT HANDLING
type LiveClient = {
  socket: any;
  matchId: string;
  since: number;
  replaying: boolean;
  pending: any[];
};

const liveClients = new Map<string, LiveClient>();

io.on('connection', async (socket) => {
  const matchId = String(socket.handshake.query.matchId || 'demo');

  const since = Math.max(
    0,
    Number(socket.handshake.query.since) || 0
  );

  const client: LiveClient = {
    socket,
    matchId,
    since,
    replaying: true,
    pending: []
  };

  liveClients.set(socket.id, client);
  socket.join(`chat:${matchId}`);

  try {
    const missed = await db.ball.findMany({
      where: {
        matchId,
        seq: { gt: since }
      },
      orderBy: { seq: 'asc' }
    });

    for (const b of missed) {
      socket.emit('ball', { type: 'ball', ...b });
    }

    const last = missed.length > 0
      ? missed[missed.length - 1].seq
      : since;

    client.pending.sort((a, b) => a.seq - b.seq);

    for (const b of client.pending) {
      if (b.seq > last) socket.emit('ball', b);
    }

    client.since = Math.max(
      last,
      ...client.pending.map(b => b.seq)
    );

    client.replaying = false;
    client.pending = [];

  } catch (e) {
    console.error('REPLAY ERROR:', e);

    socket.emit('socket_error', {
      message: 'Could not replay match history'
    });

    client.replaying = false;
  }

  // Protect replay requests against abuse.
  let syncWindowStartedAt = Date.now();
  let syncRequestsInWindow = 0;

  socket.on('request_sync', async (lastSeq: unknown) => {
    const now = Date.now();

    if (now - syncWindowStartedAt >= 10_000) {
      syncWindowStartedAt = now;
      syncRequestsInWindow = 0;
    }

    syncRequestsInWindow += 1;

    if (syncRequestsInWindow > 10) {
      socket.emit('socket_error', {
        message: 'Too many sync requests. Please wait before trying again.'
      });
      return;
    }

    if (
      typeof lastSeq !== 'number' ||
      !Number.isSafeInteger(lastSeq) ||
      lastSeq < 0
    ) {
      socket.emit('socket_error', {
        message: 'Invalid sync sequence number.'
      });
      return;
    }

    try {
      const missed = await db.ball.findMany({
        where: {
          matchId,
          seq: { gt: lastSeq }
        },
        orderBy: { seq: 'asc' },
        take: 500
      });

      missed.forEach(b => {
        socket.emit('ball', { type: 'ball', ...b });
      });
    } catch (e) {
      console.error('SYNC ERROR:', e);
      socket.emit('socket_error', {
        message: 'Could not synchronize match history.'
      });
    }
  });

  socket.on('disconnect', () => {
    liveClients.delete(socket.id);
  });
});

// ADD BALL AND BROADCAST
async function addBall(matchId: string) {
  // Serialize delivery creation for this match across API instances.
  const saved = await db.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${matchId}, 0)
      )
    `;

    const latest = await tx.ball.findFirst({
      where: { matchId },
      orderBy: { seq: 'desc' }
    });

    const seq = (latest?.seq || 0) + 1;
    const legal = Math.random() > 0.12;

    const runs = [0, 0, 1, 1, 1, 2, 3, 4, 6][
      Math.floor(Math.random() * 9)
    ];

    const wicket = Math.random() < 0.035;

    const legalBefore = await tx.ball.count({
      where: { matchId, legal: true }
    });

    const over = Math.floor(legalBefore / 6);
    const ball = legalBefore % 6 + 1;

    const data = {
      matchId,
      seq,
      innings: 1,
      over,
      ball,
      legal,
      batter: ['R Sharma', 'V Kohli', 'S Gill', 'S Iyer'][
        Math.floor(Math.random() * 4)
      ],
      bowler: ['P Cummins', 'M Starc', 'J Hazlewood'][
        Math.floor(Math.random() * 3)
      ],
      runs: wicket ? 0 : runs,
      extras: legal ? 0 : 1,
      wickets: wicket ? 1 : 0,
      kind: wicket
        ? 'WICKET'
        : !legal
          ? 'WIDE'
          : runs === 6
            ? 'SIX'
            : runs === 4
              ? 'FOUR'
              : 'RUN'
    };

    return tx.ball.create({ data });
  });

  const payload = {
    type: 'ball',
    ...saved
  };

  for (const client of liveClients.values()) {
    if (client.matchId !== matchId) continue;

    if (client.replaying) {
      client.pending.push(payload);
    } else if (payload.seq > client.since) {
      client.socket.emit('ball', payload);
      client.since = payload.seq;
    }
  }

  // Generate commentary after saving the ball.
  void makeCommentary(saved)
    .then(async commentary => {
      await db.ball.update({
        where: { id: saved.id },
        data: { commentary }
      });

      const update = {
        seq: saved.seq,
        commentary
      };

      for (const client of liveClients.values()) {
        if (client.matchId === matchId) {
          client.socket.emit('commentary', update);
        }
      }
    })
    .catch(e => {
      console.error('Commentary generation failed:', e);
    });

  // Calculate prediction points after the over finishes.
  // Use the delivery's actual innings instead of hardcoding innings 1.
  if (saved.legal && saved.ball === 6) {
    const overBalls = await db.ball.findMany({
      where: {
        matchId,
        innings: saved.innings,
        over: saved.over
      },
      orderBy: { seq: 'asc' }
    });

    const total = overBalls.reduce(
      (n, x) => n + x.runs + x.extras,
      0
    );

    const actual = bucketFor(total);

    const preds = await db.prediction.findMany({
      where: {
        matchId,
        innings: saved.innings,
        over: saved.over,
        scored: false
      }
    });

    for (const p of preds) {
      const d = Math.abs(
        bucketValue(p.bucket) - bucketValue(actual)
      );

      await db.prediction.update({
        where: { id: p.id },
        data: {
          points: d === 0 ? 10 : d === 1 ? 3 : 0,
          scored: true
        }
      });
    }
  }

  return payload;
}

// AUTOMATIC DEMO SIMULATOR
let ticking = false;

setInterval(async () => {
  if (ticking) return;

  ticking = true;

  try {
    await addBall('demo');
  } catch (e) {
    console.error('Simulator error:', e);
  } finally {
    ticking = false;
  }
}, 2500);

// START SERVER
const port = Number(process.env.PORT) || 4000;

server.listen(port, () => {
  console.log(`Krikbuzz API listening on port ${port}`);
});

process.on('SIGTERM', async () => {
  server.close();
  await db.$disconnect();
});
