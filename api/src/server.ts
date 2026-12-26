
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

// GENERAL API RATE LIMITING
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: true,
  legacyHeaders: false
}));

// LOGIN RATE LIMITING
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

// SCORE PREDICTIONS FOR A COMPLETED OVER
async function scorePredictionsForOver(
  matchId: string,
  cycle: number,
  innings: number,
  over: number
) {
  const overBalls = await db.ball.findMany({
    where: {
      matchId,
      cycle,
      innings,
      over
    },
    orderBy: { seq: 'asc' }
  });

  const total = overBalls.reduce(
    (n, ball) => n + ball.runs + ball.extras,
    0
  );

  const actual = bucketFor(total);

  const predictions = await db.prediction.findMany({
    where: {
      matchId,
      cycle,
      innings,
      over,
      scored: false
    }
  });

  for (const prediction of predictions) {
    const difference = Math.abs(
      bucketValue(prediction.bucket) - bucketValue(actual)
    );

    await db.prediction.update({
      where: { id: prediction.id },
      data: {
        points: difference === 0 ? 10 : difference === 1 ? 3 : 0,
        scored: true
      }
    });
  }
}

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
      status: true,
      currentCycle: true
    }
  }));
});

// BALL HISTORY
// Retains all historical cycles and globally increasing sequence numbers.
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
// Scoreboard only uses the currently active cycle.
app.get('/api/matches/:id/score', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const match = await db.match.findUnique({
    where: { id: matchId }
  });

  if (!match) {
    return r.status(404).json({
      error: 'Match not found'
    });
  }

  const balls = await db.ball.findMany({
    where: {
      matchId,
      cycle: match.currentCycle
    },
    orderBy: { seq: 'asc' }
  });

  const inningsScores = [1, 2].map(innings => {
    const inningsBalls = balls.filter(
      ball => ball.innings === innings
    );

    const runs = inningsBalls.reduce(
      (total, ball) => total + ball.runs + ball.extras,
      0
    );

    const wickets = inningsBalls.reduce(
      (total, ball) => total + ball.wickets,
      0
    );

    const legalBalls = inningsBalls.filter(
      ball => ball.legal
    ).length;

    return {
      innings,
      runs,
      wickets,
      legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls
        ? Number((runs / (legalBalls / 6)).toFixed(2))
        : 0
    };
  });

  const firstInnings = inningsScores[0];
  const secondInnings = inningsScores[1];

  const firstInningsFinished =
    firstInnings.legalBalls >= 120 ||
    firstInnings.wickets >= 10;

  const currentInnings =
    secondInnings.legalBalls > 0 ||
    firstInningsFinished
      ? 2
      : 1;

  const currentScore = inningsScores[currentInnings - 1];

  r.json({
    ...currentScore,
    currentInnings,
    matchStatus: match.status,
    currentCycle: match.currentCycle,
    innings: inningsScores,
    target: firstInnings.runs + 1,
    balls
  });
});

// PREDICTIONS
app.post('/api/matches/:id/predictions', requireAuth, async (q, r) => {
  const req = q as AuthedRequest;
  const matchId = getMatchId(q.params.id);

  const s = z.object({
    innings: z.number().int().min(1).max(2),
    over: z.number().int().min(0).max(19),
    bucket: z.enum(['0-5', '6-10', '11+'])
  }).safeParse(q.body);

  if (!s.success) {
    return r.status(400).json({
      error: 'Invalid prediction'
    });
  }

  try {
    const match = await db.match.findUnique({
      where: { id: matchId }
    });

    if (!match) {
      return r.status(404).json({
        error: 'Match not found'
      });
    }

    if (match.status === 'COMPLETED') {
      return r.status(409).json({
        error: 'Predictions are closed because the match has finished.'
      });
    }

    const firstInningsBalls = await db.ball.findMany({
      where: {
        matchId,
        cycle: match.currentCycle,
        innings: 1
      },
      select: {
        legal: true,
        wickets: true
      }
    });

    const firstLegal = firstInningsBalls.filter(
      ball => ball.legal
    ).length;

    const firstWickets = firstInningsBalls.reduce(
      (total, ball) => total + ball.wickets,
      0
    );

    const activeInnings =
      firstLegal >= 120 || firstWickets >= 10 ? 2 : 1;

    if (s.data.innings !== activeInnings) {
      return r.status(409).json({
        error: `Predictions are currently open for innings ${activeInnings}.`
      });
    }

    const current = await db.ball.findFirst({
      where: {
        matchId,
        cycle: match.currentCycle,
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

    const prediction = await db.prediction.create({
      data: {
        userId: req.user!.id,
        matchId,
        cycle: match.currentCycle,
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

    return r.status(201).json({
      prediction
    });

  } catch (e) {
    if ((e as any).code === 'P2002') {
      return r.status(409).json({
        error: 'You have already predicted this over'
      });
    }

    console.error('PREDICTION ERROR:', e);

    return r.status(500).json({
      error: 'Could not save prediction'
    });
  }
});

// LEADERBOARD
app.get('/api/matches/:id/leaderboard', async (q, r) => {
  const matchId = getMatchId(q.params.id);

  const match = await db.match.findUnique({
    where: { id: matchId },
    select: { currentCycle: true }
  });

  if (!match) {
    return r.status(404).json({
      error: 'Match not found'
    });
  }

  const rows = await db.prediction.groupBy({
    by: ['userId'],
    where: {
      matchId,
      cycle: match.currentCycle
    },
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

  const message = await db.chatMessage.create({
    data: {
      matchId,
      userId: req.user!.id,
      text: s.data.text
    },
    include: {
      user: { select: { name: true } }
    }
  });

  io.to(`chat:${matchId}`).emit('chat', message);

  r.status(201).json({ message });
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

  const match = await db.match.findUnique({
    where: { id: matchId }
  });

  if (!match) {
    return r.status(404).json({
      error: 'Match not found'
    });
  }

  const balls = await db.ball.findMany({
    where: {
      matchId,
      cycle: match.currentCycle
    },
    orderBy: { seq: 'asc' }
  });

  if (!balls.length) {
    return r.json({
      answer: 'There is not enough match data yet to answer that.',
      matchStatus: match.status
    });
  }

  let answer =
    'I can answer questions about the current score, total runs, wickets, overs and top scorer from recorded deliveries. I cannot reliably answer that question from the available data.';

  if (/top scorer|most runs|highest run/.test(question)) {
    const totals = new Map<string, number>();

    balls.forEach(ball => {
      totals.set(
        ball.batter,
        (totals.get(ball.batter) || 0) + ball.runs
      );
    });

    const top = [...totals].sort((a, b) => b[1] - a[1])[0];

    answer = top
      ? `${top[0]} is the top scorer with ${top[1]} runs in the recorded deliveries.`
      : 'No batter runs have been recorded yet.';

  } else if (/score|how many runs|total runs/.test(question)) {
    const inningsOne = balls
      .filter(ball => ball.innings === 1)
      .reduce((total, ball) => total + ball.runs + ball.extras, 0);

    const inningsTwo = balls
      .filter(ball => ball.innings === 2)
      .reduce((total, ball) => total + ball.runs + ball.extras, 0);

    answer = `First innings: ${inningsOne} runs. Second innings: ${inningsTwo} runs.`;

  } else if (/wicket/.test(question)) {
    const inningsOne = balls
      .filter(ball => ball.innings === 1)
      .reduce((total, ball) => total + ball.wickets, 0);

    const inningsTwo = balls
      .filter(ball => ball.innings === 2)
      .reduce((total, ball) => total + ball.wickets, 0);

    answer = `First innings: ${inningsOne} wickets. Second innings: ${inningsTwo} wickets.`;

  } else if (/over|overs/.test(question)) {
    const inningsOne = balls.filter(
      ball => ball.innings === 1 && ball.legal
    ).length;

    const inningsTwo = balls.filter(
      ball => ball.innings === 2 && ball.legal
    ).length;

    answer =
      `First innings: ${Math.floor(inningsOne / 6)}.${inningsOne % 6} overs. ` +
      `Second innings: ${Math.floor(inningsTwo / 6)}.${inningsTwo % 6} overs.`;
  }

  r.json({
    answer,
    matchStatus: match.status
  });
});

// ADMIN SIMULATE
app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, async (q, r) => {
  const matchId = getMatchId(q.params.id);
  const ball = await addBall(matchId);

  if (!ball) {
    return r.status(409).json({
      error: 'The match does not exist.'
    });
  }

  r.json({ ball });
});

// WEBSOCKET RECONNECT HANDLING
type LiveClient = {
  socket: any;
  matchId: string;
  since: number;
  replaying: boolean;
  pending: any[];
};

function emitBallsWithCycleTransitions(
  socket: any,
  balls: Array<{ cycle: number; seq: number }>,
  initialCycle: number
) {
  let activeCycle = initialCycle;

  for (const ball of balls) {
    if (ball.cycle !== activeCycle) {
      socket.emit('cycleStarted', { cycle: ball.cycle });
      activeCycle = ball.cycle;
    }

    socket.emit('ball', { type: 'ball', ...ball });
  }
}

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
    const [previousBall, missed] = await Promise.all([
      db.ball.findFirst({
        where: { matchId, seq: { lte: since } },
        orderBy: { seq: 'desc' },
        select: { cycle: true }
      }),
      db.ball.findMany({
        where: {
          matchId,
          seq: { gt: since }
        },
        orderBy: { seq: 'asc' }
      })
    ]);

    emitBallsWithCycleTransitions(
      socket,
      missed,
      previousBall?.cycle ?? 0
    );

    const last = missed.length > 0
      ? missed[missed.length - 1].seq
      : since;

    client.pending.sort((a, b) => a.seq - b.seq);

    const pendingToSend = client.pending.filter(
      ball => ball.seq > last
    );

    if (pendingToSend.length > 0) {
      const previousPendingBall = await db.ball.findFirst({
        where: { matchId, seq: { lte: last } },
        orderBy: { seq: 'desc' },
        select: { cycle: true }
      });

      emitBallsWithCycleTransitions(
        socket,
        pendingToSend,
        previousPendingBall?.cycle ??
          (missed.length > 0 ? missed[missed.length - 1].cycle : 0)
      );
    }

    client.since = Math.max(
      last,
      ...client.pending.map(ball => ball.seq)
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

  // PROTECT REPLAY REQUESTS AGAINST ABUSE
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
      const [previousBall, missed] = await Promise.all([
        db.ball.findFirst({
          where: { matchId, seq: { lte: lastSeq } },
          orderBy: { seq: 'desc' },
          select: { cycle: true }
        }),
        db.ball.findMany({
          where: {
            matchId,
            seq: { gt: lastSeq }
          },
          orderBy: { seq: 'asc' },
          take: 500
        })
      ]);

      emitBallsWithCycleTransitions(
        socket,
        missed,
        previousBall?.cycle ?? 0
      );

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
  // Serialize delivery creation across API instances.
  const result = await db.$transaction(async tx => {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${matchId}, 0)
      )
    `;

    const match = await tx.match.findUnique({
      where: { id: matchId }
    });

    if (!match) {
      return null;
    }

    // A completed demo match starts a new cycle without deleting history.
    let cycle = match.currentCycle;
    let cycleStarted = false;

    if (match.status === 'COMPLETED') {
      cycle += 1;
      cycleStarted = true;

      await tx.match.update({
        where: { id: matchId },
        data: {
          currentCycle: cycle,
          status: 'LIVE'
        }
      });
    }

    // Sequence numbers remain globally increasing across all cycles.
    const latest = await tx.ball.findFirst({
      where: { matchId },
      orderBy: { seq: 'desc' }
    });

    // Only deliveries from the active cycle determine its innings state.
    const latestCycleBall = await tx.ball.findFirst({
      where: { matchId, cycle },
      orderBy: { seq: 'desc' }
    });

    let innings = latestCycleBall?.innings ?? 1;

    let inningsBalls = await tx.ball.findMany({
      where: {
        matchId,
        cycle,
        innings
      },
      select: {
        legal: true,
        runs: true,
        extras: true,
        wickets: true
      }
    });

    let legalBefore = inningsBalls.filter(
      ball => ball.legal
    ).length;

    let wicketsBefore = inningsBalls.reduce(
      (total, ball) => total + ball.wickets,
      0
    );

    let inningsRunsBefore = inningsBalls.reduce(
      (total, ball) => total + ball.runs + ball.extras,
      0
    );

    // FIRST INNINGS COMPLETED: SWITCH TO SECOND INNINGS.
    if (
      innings === 1 &&
      (legalBefore >= 120 || wicketsBefore >= 10)
    ) {
      innings = 2;
      inningsBalls = [];
      legalBefore = 0;
      wicketsBefore = 0;
      inningsRunsBefore = 0;
    }

    const seq = (latest?.seq || 0) + 1;

    const legal = Math.random() > 0.12;

    const possibleRuns = [0, 0, 1, 1, 1, 2, 3, 4, 6];

    const runs = possibleRuns[
      Math.floor(Math.random() * possibleRuns.length)
    ];

    const wicket =
      legal &&
      wicketsBefore < 9 &&
      Math.random() < 0.035;

    const over = Math.floor(legalBefore / 6);
    const ball = (legalBefore % 6) + 1;

    const indiaBatters = [
      'R Sharma',
      'V Kohli',
      'S Gill',
      'S Iyer'
    ];

    const australiaBatters = [
      'T Head',
      'M Marsh',
      'G Maxwell',
      'T David'
    ];

    const indiaBowlers = [
      'J Bumrah',
      'A Singh',
      'K Yadav'
    ];

    const australiaBowlers = [
      'P Cummins',
      'M Starc',
      'J Hazlewood'
    ];

    const batters =
      innings === 1 ? indiaBatters : australiaBatters;

    const bowlers =
      innings === 1 ? australiaBowlers : indiaBowlers;

    const batter =
      batters[Math.floor(Math.random() * batters.length)];

    const bowler =
      bowlers[Math.floor(Math.random() * bowlers.length)];

    const deliveryRuns = wicket || !legal ? 0 : runs;
    const extras = legal ? 0 : 1;

    const saved = await tx.ball.create({
      data: {
        matchId,
        seq,
        cycle,
        innings,
        over,
        ball,
        legal,
        batter,
        bowler,
        runs: deliveryRuns,
        extras,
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
      }
    });

    const legalAfter = legalBefore + (legal ? 1 : 0);
    const wicketsAfter = wicketsBefore + (wicket ? 1 : 0);

    const runsAfter =
      inningsRunsBefore + deliveryRuns + extras;

    let targetReached = false;

    if (innings === 2) {
      const firstInningsBalls = await tx.ball.findMany({
        where: {
          matchId,
          cycle,
          innings: 1
        },
        select: {
          runs: true,
          extras: true
        }
      });

      const firstInningsRuns = firstInningsBalls.reduce(
        (total, item) => total + item.runs + item.extras,
        0
      );

      targetReached = runsAfter >= firstInningsRuns + 1;
    }

    const inningsFinished =
      legalAfter >= 120 ||
      wicketsAfter >= 10 ||
      targetReached;

    const matchStatus =
      innings === 2 && inningsFinished
        ? 'COMPLETED'
        : 'LIVE';

    if (matchStatus === 'COMPLETED') {
      await tx.match.update({
        where: { id: matchId },
        data: { status: 'COMPLETED' }
      });
    }

    return {
      ball: saved,
      cycle,
      cycleStarted,
      inningsFinished,
      matchStatus
    };
  });

  if (!result) {
    return null;
  }

  const {
    ball: saved,
    cycle,
    cycleStarted,
    inningsFinished,
    matchStatus
  } = result;

  // Notify connected clients before broadcasting the first ball of a new cycle.
  if (cycleStarted) {
    for (const client of liveClients.values()) {
      if (client.matchId !== matchId) continue;

      if (!client.replaying) {
        client.socket.emit('cycleStarted', { cycle });
      }
    }
  }

  const payload = {
    type: 'ball',
    ...saved,
    inningsFinished,
    matchStatus
  };

  // BROADCAST TO LIVE CLIENTS
  for (const client of liveClients.values()) {
    if (client.matchId !== matchId) continue;

    if (client.replaying) {
      client.pending.push(payload);
    } else if (payload.seq > client.since) {
      client.socket.emit('ball', payload);
      client.since = payload.seq;
    }
  }

  // GENERATE AI COMMENTARY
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

  // SCORE PREDICTIONS WHEN THE OVER OR INNINGS FINISHES.
  if ((saved.ball === 6 && saved.legal) || inningsFinished) {
    await scorePredictionsForOver(
      matchId,
      cycle,
      saved.innings,
      saved.over
    );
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
